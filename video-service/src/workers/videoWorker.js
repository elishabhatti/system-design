// =============================================================================
// videoWorker.js  (COMMENTED VERSION - sirf comments add huay, code same hai)
//
// Ye file = WORKER (consumer). Ye ek ALAG process hai, API server se alag.
// Ye Redis ki "videoQueue" se jobs uthata hai aur 2 kaam karta hai:
//   1) transcode   -> video ko 240p..1080p HLS mein convert karna
//   2) deleteVideoAssets -> video ka saara kachra (Cloudinary, files, DB row) saaf karna
// Producer = wo API code jahan `videoQueue.add(...)` hota hai (is file mein nahi).
// =============================================================================

// Worker = consumer (jobs uthata hai), Queue = queue se baat karne ke liye
import { Worker, Queue } from "bullmq";
// Cloudinary SDK: original video delete karne ke liye
import { v2 as cloudinary } from "cloudinary";
// Prisma = database (MySQL) se baat karne ka tool
import prisma from "../config/db.js";
// Normal Redis client: cache delete karne ke liye
import redis from "../config/redis.js";
// fluent-ffmpeg = FFmpeg ko Node se chalane ka wrapper
import ffmpeg from "fluent-ffmpeg";
import path from "path";
import fs from "fs";
import util from "util";
// Helper: URL se file download karke disk par rakhta hai
import { downloadToFile } from "../lib/downloadToFile.js";
// Cache keys ke naam ek jagah rakhe hain (typo se bachne ke liye)
import { CACHE_KEYS } from "../constants/cache.keys.js";
// ioredis = Redis ka client (emitter ke liye alag connection chahiye)
import Redis from "ioredis";
// Emitter = Socket.IO ka event Redis ke through bhejne wala (worker ke paas socket server nahi)
import { Emitter } from "@socket.io/redis-emitter";

// Import karte hi cloudinary.config({...}) chal jata hai (side effect).
// Worker alag process hai, isliye isko apna config chahiye.
import "../config/cloudinary.js";

// Redis ka address. BullMQ jobs yahin store karta hai.
const connection = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
};

// Sirf sweeper ke liye: "is video ki job abhi queue mein zinda hai?" check karne ko
const videoQueue = new Queue("videoQueue", { connection });

// Worker ke paas Socket.IO server nahi hai, isliye:
// Emitter event Redis mein publish karta hai -> API servers ka redis-adapter
// usko utha kar sahi user tak pohancha deta hai (chahe user kisi bhi server par ho).
const emitterClient = new Redis({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
});
// Redis error aaye to crash na ho, bas log ho
emitterClient.on("error", (e) =>
  console.error("[Worker] Emitter redis error:", e.message)
);
// `io` ko aise use karenge: io.to(room).emit(...)
const io = new Emitter(emitterClient);

// HLS output yahan banega: public/hls/<videoId>/master.m3u8
// Express ko BILKUL yehi folder serve karna hai (app.use("/hls", ...)).
const HLS_ROOT = path.join(process.cwd(), "public", "hls");
// Temporary kaam ki jagah (source download yahan hota hai, baad mein delete)
const TMP_ROOT = path.join(process.cwd(), "tmp", "transcode");

// Sweeper rule: video tab "stuck" hai jab wo PROCESSING ho, 1 ghante se purani ho,
// AND queue mein uski koi zinda job na ho.
const STUCK_AFTER_MS = 60 * 60 * 1000; // 1 ghanta
const SWEEP_EVERY_MS = 10 * 60 * 1000; // har 10 minute mein check

// Hamara apna error code (Prisma ka nahi): "video delete/FAILED/DELETING ho gayi, kaam band karo"
const VIDEO_NOT_PROCESSING = "VIDEO_NOT_PROCESSING";

// Quality ladder: SABSE CHHOTI PEHLE (jaan boojh kar):
//  1. 240p seconds mein ban jata hai -> video lagbhag turant playable (hum pehli rendition
//     ke baad publish kar dete hain, paanchon ka wait nahi)
//  2. master.m3u8 mein sabse chhoti pehle aati hai, to player usi se start karke
//     upar jata hai (1080p se shuru karke atakta nahi)
const LADDER = [
  { label: "240p", height: 240, bitrate: 400 },
  { label: "360p", height: 360, bitrate: 800 },
  { label: "480p", height: 480, bitrate: 1400 },
  { label: "720p", height: 720, bitrate: 2800 },
  { label: "1080p", height: 1080, bitrate: 5000 },
];

const AUDIO_BITRATE_KBPS = 128; // audio quality
const SEGMENT_SECONDS = 4; // HLS video 4-4 second ke tukron (segments) mein banti hai

// ffprobe callback wala hai; promisify se await ke saath use kar sakte hain
const ffprobeAsync = util.promisify(ffmpeg.ffprobe);

// Source video ka width/height nikalta hai (ffprobe se)
async function getSourceInfo(filepath) {
  const metadata = await ffprobeAsync(filepath);
  // File mein audio/video streams hoti hain; humein video wali chahiye
  const videoStream = metadata.streams.find((s) => s.codec_type === "video");
  return {
    width: videoStream?.width || 0,
    height: videoStream?.height || 0,
  };
}

// EK rendition (jaise 360p) banata hai: video ko chhote .ts tukron + index.m3u8 mein todta hai
function transcodeToHls(inputPath, outDir, { height, bitrate }) {
  // Output folder banao (recursive = beech ke folders bhi)
  fs.mkdirSync(outDir, { recursive: true });

  // FFmpeg callback/event based hai, isliye Promise mein wrap kiya taake await ho sake
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .videoCodec("libx264") // video compression format
      .audioCodec("aac") // audio compression format
      .videoFilters(`scale=-2:${height}`) // height set karo, width auto (-2 = even number)
      .outputOptions([
        "-preset veryfast", // tez encode (quality thori kam, speed zyada)
        "-profile:v main",
        "-pix_fmt yuv420p", // Safari / purane devices ke liye zaroori
        "-crf 23", // quality level (kam number = behtar quality)
        `-maxrate ${bitrate}k`, // bitrate ki upar limit
        `-bufsize ${bitrate * 2}k`,
        `-b:a ${AUDIO_BITRATE_KBPS}k`,
        "-ac 2", // stereo audio
        // Har rendition mein keyframes ek hi time par -> quality switching saaf hoti hai
        `-force_key_frames expr:gte(t,n_forced*${SEGMENT_SECONDS})`,
        "-sc_threshold 0",
        `-hls_time ${SEGMENT_SECONDS}`, // har segment 4 sec ka
        "-hls_playlist_type vod", // VOD = recorded video (live nahi)
        "-hls_flags independent_segments",
        // Segment files ke naam: seg_000.ts, seg_001.ts ...
        `-hls_segment_filename ${path.join(outDir, "seg_%03d.ts")}`,
      ])
      .output(path.join(outDir, "index.m3u8")) // is rendition ki playlist
      .on("end", resolve) // FFmpeg khatam -> Promise resolve
      .on("error", reject) // FFmpeg fail -> Promise reject (await mein throw)
      .run();
  });
}

// master.m3u8 banata hai = "menu" jisme saari available qualities listed hain.
// Atomically likhte hain (tmp file + rename) kyunke video play ho rahi ho sakti hai
// jab hum ise dobara likh rahe hain (aadhi likhi file player na padh le).
function writeMasterPlaylist(videoDir, renditions, aspect) {
  const lines = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-INDEPENDENT-SEGMENTS"];

  for (const r of renditions) {
    // width = height x aspect ratio, even number mein round
    const width = Math.round((r.height * aspect) / 2) * 2;
    // Player ko batao is quality ko kitni speed chahiye (bits per second)
    const bandwidth = (r.bitrate + AUDIO_BITRATE_KBPS) * 1000;
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${width}x${r.height}`,
      `${r.label}/index.m3u8`
    );
  }

  const finalPath = path.join(videoDir, "master.m3u8");
  const tmpPath = `${finalPath}.tmp`;
  fs.writeFileSync(tmpPath, lines.join("\n") + "\n"); // pehle tmp mein likho
  fs.renameSync(tmpPath, finalPath); // phir ek jhatke mein asli naam par (atomic)
}

// Folder delete karta hai, error aaye to sirf log (crash nahi)
function safeRmDir(dirPath) {
  fs.rm(dirPath, { recursive: true, force: true }, (err) => {
    if (err) console.error(`[Worker] Failed to clean up ${dirPath}:`, err.message);
  });
}

// ---------------------------------------------------------------------------
// Publish aur notify ALAG ALAG steps hain (jaan boojh kar). Agar notify fail ho
// to usko dobara try kar sakein, aur use "rendition fail" na samjha jaye.
// ---------------------------------------------------------------------------

// Video ko PROCESSING -> READY karta hai.
// Return: "published" (abhi flip kiya) ya "already_ready" (job retry thi, pehle ho chuka tha).
// Throw: VIDEO_NOT_PROCESSING agar video delete/DELETING/FAILED hai.
async function publishVideo(videoId) {
  // SIRF PROCESSING wali row update hogi. DELETING/FAILED/gayab video kabhi zinda nahi hogi.
  // (Ye IDEMPOTENCY ka hissa hai: dobara chalaya to kuch nahi badlega)
  const { count } = await prisma.video.updateMany({
    where: { id: videoId, status: "PROCESSING" },
    data: {
      status: "READY",
      isProcessed: true,
      hlsPath: `/hls/${videoId}/master.m3u8`,
    },
  });

  // count 0 = kuch update nahi hua. Wajah dhoondo:
  if (count === 0) {
    const current = await prisma.video.findUnique({
      where: { id: videoId },
      select: { status: true },
    });

    // Pehle se READY hai -> ye retry/duplicate job hai, koi masla nahi
    if (current?.status === "READY") return "already_ready";

    // Warna video delete/fail ho chuki hai -> kaam band karne ka signal
    const err = new Error("Video is no longer processing");
    err.code = VIDEO_NOT_PROCESSING;
    throw err;
  }

  // Cache purana ho gaya (naya video aa gaya), isliye delete. Fail ho to publish na rukey.
  try {
    await redis.del(CACHE_KEYS.ALL_VIDEOS);
  } catch (err) {
    console.error("[Worker] Redis invalidate failed:", err.message);
  }

  return "published";
}

// Subscribers ko notification deta hai (DB mein save + real-time push).
// DB insert fail ho to THROW karta hai taake caller dobara try kare.
// createMany ek hi statement hai: fail = kuch insert nahi hua, retry se duplicate nahi banega.
// Socket emit best-effort hai (fail ho to chalega).
async function notifySubscribers({ videoTitle, userId, senderInfo }) {
  // Is channel ke saare subscribers nikalo
  const subscriptions = await prisma.subscription.findMany({
    where: { channelId: userId },
    select: { subscriberId: true },
  });
  // Koi subscriber nahi to kuch karna nahi
  if (subscriptions.length === 0) return;

  const message = `uploaded a new video: "${videoTitle}"`;
  // Har subscriber ke liye ek notification row, ek hi query mein
  await prisma.notification.createMany({
    data: subscriptions.map((sub) => ({
      userId: sub.subscriberId,
      senderId: userId,
      type: "UPLOAD",
      message,
    })),
    skipDuplicates: true, // duplicate row ho to skip (IDEMPOTENCY)
  });

  // Real-time push Redis emitter se. Room ka naam String(userId) hona chahiye,
  // bilkul waise jaise app.js mein socket.join(socket.data.userId) hai.
  // Emit fail hone se video publish fail NAHI honi chahiye.
  try {
    const createdAt = new Date();
    subscriptions.forEach((sub) => {
      io.to(String(sub.subscriberId)).emit("newNotification", {
        type: "UPLOAD",
        message,
        sender: senderInfo,
        createdAt,
      });
    });
  } catch (err) {
    console.error("[Worker] Realtime emit failed:", err.message);
  }
}

// ---------------------------------------------------------------------------
// JOB 1: transcode (asli kaam)
// ---------------------------------------------------------------------------
async function handleTranscode(job) {
  // job.data = wo data jo producer (API) ne queue.add mein bheja tha
  const { videoId, videoTitle, userId, senderInfo, filepath } = job.data;
  console.log(`[Worker] Transcoding job ${job.id}, video ${videoId}`);

  // Is video ka temporary kaam ka folder
  const workDir = path.join(TMP_ROOT, videoId);
  fs.mkdirSync(workDir, { recursive: true });
  // Cloudinary se download hone wali source file yahan rakhi jayegi
  const localSourcePath = path.join(workDir, `source-${videoId}.mp4`);
  // Final HLS output folder
  const videoDir = path.join(HLS_ROOT, videoId);

  try {
    // Step 1: source video download karo
    await downloadToFile(filepath, localSourcePath);

    // Step 2: source ki asli size pata karo
    const { width: srcW, height: srcH } = await getSourceInfo(localSourcePath);
    if (!srcH) throw new Error("Could not read source video height.");
    const aspect = srcW && srcH ? srcW / srcH : 16 / 9;

    // Step 3: sirf wo qualities banao jo source se chhoti ya barabar hon
    // (480p video se 1080p banana bekar hai)
    const targets = LADDER.filter((r) => r.height <= srcH);
    // Agar source 240p se bhi chhota hai to uski apni height ek hi rendition
    if (targets.length === 0) {
      targets.push({ label: `${srcH}p`, height: srcH, bitrate: 400 });
    }

    const successful = []; // jo renditions ban gayin
    let published = false; // kya video READY ho chuki
    let notifyPending = false; // true = video READY hai par subscribers ko abhi bataya nahi

    // Notify try karta hai; fail ho to pending hi rehta hai (baad mein dobara try)
    const tryNotify = async () => {
      try {
        await notifySubscribers({ videoTitle, userId, senderInfo });
        notifyPending = false;
      } catch (err) {
        // Pending rahega; agli rendition ke baad aur end mein phir try karenge
        console.error(`[Worker] Notify failed for ${videoId}, will retry:`, err.message);
      }
    };

    // Step 4: har quality ek ek karke (240p se 1080p tak)
    for (const target of targets) {
      try {
        // Ye rendition banao
        await transcodeToHls(localSourcePath, path.join(videoDir, target.label), target);
        successful.push(target);

        // Master playlist hamesha wohi dikhaye jo disk par sach mein bani hai
        writeMasterPlaylist(videoDir, successful, aspect);

        // Pehli rendition ban gayi => video ABHI dekhi ja sakti hai, publish kar do
        if (!published) {
          const result = await publishVideo(videoId);
          published = true;
          // Notify sirf tab jab hum ne abhi flip kiya (retry mein dobara notify nahi)
          notifyPending = result === "published";
        }

        // Job ka progress % update (BullMQ mein dikhta hai)
        await job.updateProgress(Math.round((successful.length / targets.length) * 100));
        console.log(`[Worker] ${target.label} ready for video ${videoId}`);
      } catch (err) {
        // Transcode ke dauran video delete ho gayi: ruk jao, kachra mat chhodo.
        // (delete job baaki safai kar dega)
        if (err.code === VIDEO_NOT_PROCESSING) {
          console.warn(`[Worker] Video ${videoId} is no longer processing. Aborting.`);
          safeRmDir(videoDir);
          return { status: "aborted_video_not_processing" };
        }
        // Koi aur error: sirf ye rendition skip, baaki chalti rahengi
        console.error(`[Worker Error] ${target.label} failed for ${videoId}:`, err.message);
      }

      // Upar wale try/catch ke BAHAR: notify ka masla "rendition fail" nahi hai
      if (notifyPending) await tryNotify();
    }

    // Ek bhi rendition nahi bani = poori job fail (throw => BullMQ retry karega)
    if (successful.length === 0) {
      throw new Error("All resolution transcodes failed.");
    }

    // Aakhri koshish: jo notifications baar baar fail ho rahi thin
    if (notifyPending) await tryNotify();
    if (notifyPending) {
      console.error(`[Worker] Giving up: subscribers of video ${videoId} were NOT notified.`);
    }

    // Ye return value = job SUCCESS (BullMQ ise "ack" ki tarah leta hai)
    return { status: "success", renditions: successful.map((r) => r.label) };
  } catch (error) {
    console.error(`[Worker Error] Job ${job.id} failed:`, error.message);
    // Dobara throw: BullMQ ko pata chale job fail hui (retry/failed handler ke liye)
    throw error;
  } finally {
    // Chahe success ho ya fail, temp folder hamesha saaf
    safeRmDir(workDir);
  }
}

// ---------------------------------------------------------------------------
// JOB 2: delete assets (Cloudinary original + local HLS + DB row)
// API sirf video ko DELETING mark karti hai aur ye job queue mein daalti hai.
// DB row SABSE AAKHIR mein delete hoti hai: agar beech mein kuch fail hua to
// BullMQ retry karega aur kuch orphan nahi rahega (row proof hai ke safai pending hai).
// ---------------------------------------------------------------------------
async function handleDeleteAssets(job) {
  const { videoId, publicId } = job.data;

  // Cloudinary se original video delete
  if (publicId) {
    const res = await cloudinary.uploader.destroy(publicId, {
      resource_type: "video",
      invalidate: true, // CDN cache bhi purge
    });
    // destroy() fail par THROW NAHI karta, { result } return karta hai. Isliye manual check.
    // "not found" bhi theek hai (pehle hi delete ho chuki = idempotent)
    if (res.result !== "ok" && res.result !== "not found") {
      throw new Error(`Cloudinary destroy returned "${res.result}" for ${publicId}`);
    }
  }

  // Local HLS aur temp folders delete (force: true = na ho to bhi error nahi)
  await fs.promises.rm(path.join(HLS_ROOT, videoId), { recursive: true, force: true });
  await fs.promises.rm(path.join(TMP_ROOT, videoId), { recursive: true, force: true });

  // Aakhri step. deleteMany isliye ke retry mein row pehle hi gayab ho to crash na ho.
  await prisma.video.deleteMany({ where: { id: videoId } });

  // Cache saaf
  try {
    await redis.del(CACHE_KEYS.ALL_VIDEOS);
  } catch (err) {
    console.error("[Worker] Redis invalidate failed:", err.message);
  }

  console.log(`[Worker] Assets + row deleted for video ${videoId}`);
  return { status: "deleted" };
}

// ---------------------------------------------------------------------------
// WORKER: BullMQ ka consumer. "videoQueue" se jobs PULL karta hai.
// ---------------------------------------------------------------------------
const videoWorker = new Worker(
  "videoQueue", // queue ka naam (producer ke naam se SAME hona chahiye)
  async (job) => {
    // Job ke naam ke hisab se sahi function chalao (router ki tarah)
    switch (job.name) {
      case "deleteVideoAssets":
        return handleDeleteAssets(job);
      case "processVideoUpload":
      default:
        return handleTranscode(job);
    }
  },
  // concurrency: 1 = ek waqt mein sirf ek job (FFmpeg heavy hai)
  { connection, concurrency: 1 }
);

// Job success par log
videoWorker.on("completed", (job) => console.log(`Job ${job.id} (${job.name}) completed`));

// Job fail par chalta hai
videoWorker.on("failed", async (job, err) => {
  console.log(`Job ${job?.id} (${job?.name}) failed: ${err.message}`);
  // Delete job ke liye kuch nahi (BullMQ khud retry karta hai)
  if (!job || job.name === "deleteVideoAssets") return;

  // BullMQ retry mein "failed" HAR attempt par fire hota hai.
  // Video ko FAILED sirf AAKHRI attempt par mark karo.
  const isFinal = job.attemptsMade >= (job.opts.attempts ?? 1);
  if (!isFinal) return;

  try {
    // Sirf PROCESSING -> FAILED. READY/DELETING/deleted ko haath nahi lagata.
    const { count } = await prisma.video.updateMany({
      where: { id: job.data.videoId, status: "PROCESSING" },
      data: { status: "FAILED" },
    });
    if (count) {
      try {
        await redis.del(CACHE_KEYS.ALL_VIDEOS);
      } catch (_) {}
    }
  } catch (e) {
    console.error("[Worker] Could not mark FAILED:", e.message);
  }
});

// ---------------------------------------------------------------------------
// SWEEPER: PROCESSING mein atki videos pakadta hai (worker crash, job gum).
//
// Sirf uploadedAt kaafi nahi: concurrency 1 mein video bohot der queue mein
// baithi reh sakti hai bina start huay. To video tab sweep hogi jab queue mein
// uski koi zinda job na ho:
//   - waiting/delayed/prioritized job   -> zinda (bas abhi start nahi hui)
//   - active job jo 1 ghante se kam se chal rahi -> zinda
//   - active job jo 1 ghante se zyada   -> stuck
//   - koi job hi nahi                   -> gum ho gayi, stuck
// ---------------------------------------------------------------------------
async function sweepStuckVideos() {
  // 1 ghante se purani cutoff time
  const cutoff = new Date(Date.now() - STUCK_AFTER_MS);

  // Candidates: PROCESSING + purani videos
  const candidates = await prisma.video.findMany({
    where: { status: "PROCESSING", uploadedAt: { lt: cutoff } },
    select: { id: true },
  });
  if (candidates.length === 0) return;

  // "alive" = wo videoIds jinki job queue mein zinda hai
  const alive = new Set();

  // Queue mein wait kar rahi jobs
  const queuedJobs = await videoQueue.getJobs(
    ["waiting", "delayed", "prioritized"],
    0,
    -1
  );
  for (const j of queuedJobs) {
    if (j.name !== "deleteVideoAssets" && j.data?.videoId) alive.add(j.data.videoId);
  }

  // Abhi chal rahi jobs
  const activeJobs = await videoQueue.getJobs(["active"], 0, -1);
  for (const j of activeJobs) {
    if (j.name === "deleteVideoAssets" || !j.data?.videoId) continue;
    // processedOn = job kab start hui; kitni der se chal rahi hai
    const runningFor = Date.now() - (j.processedOn || Date.now());
    if (runningFor < STUCK_AFTER_MS) alive.add(j.data.videoId);
  }

  // Stuck = candidates minus alive
  const stuckIds = candidates.map((v) => v.id).filter((id) => !alive.has(id));
  if (stuckIds.length === 0) return;

  // Stuck videos ko FAILED mark karo (sirf agar ab bhi PROCESSING hon)
  const { count } = await prisma.video.updateMany({
    where: { id: { in: stuckIds }, status: "PROCESSING" },
    data: { status: "FAILED" },
  });
  if (count) console.log(`[Sweeper] ${count} stuck video(s) marked FAILED`);
}

// Har 10 minute mein sweeper chalao; error aaye to sirf log
const sweeper = setInterval(async () => {
  try {
    await sweepStuckVideos();
  } catch (e) {
    console.error("[Sweeper] failed:", e.message);
  }
}, SWEEP_EVERY_MS);
// unref = sirf sweeper ki wajah se process zinda na rahe
sweeper.unref();

// Export taake doosri file isko import kar sake
export default videoWorker;