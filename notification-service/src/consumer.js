import { kafka, TOPICS } from "./kafka.js";
import prisma from "./config/db.js";
import { io } from "./config/emitter.js";

const consumer = kafka.consumer({ groupId: "notification-service" });

const senderSelect = { id: true, channelName: true, avatarUrl: true };

async function handleVideoLiked({ likerId, ownerId, videoTitle }) {
  if (likerId === ownerId) return;

  const notification = await prisma.notification.create({
    data: {
      userId: ownerId,
      senderId: likerId,
      type: "LIKE",
      message: `liked your video: "${videoTitle}"`,
    },
    include: { sender: { select: senderSelect } },
  });

  // realtime push best-effort: fail ho to DB wali notification kharab na ho
  try {
    io.to(String(ownerId)).emit("newNotification", notification);
  } catch (err) {
    console.error("[Notif] emit failed:", err.message);
  }
}

export async function startConsumer() {
  await consumer.connect();
  await consumer.subscribe({ topic: TOPICS.VIDEO_LIKED, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ topic, message }) => {
      const event = JSON.parse(message.value.toString());
      if (topic === TOPICS.VIDEO_LIKED) await handleVideoLiked(event);
    },
  });

  console.log("[notification-service] listening on", TOPICS.VIDEO_LIKED);
}

export const stopConsumer = () => consumer.disconnect();