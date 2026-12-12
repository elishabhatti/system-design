import { kafka, TOPICS } from "../config/kafka.js";
import prisma from "../config/db.js";
import redis from "../config/redis.js";
import { Emitter } from "@socket.io/redis-emitter";

const io = new Emitter(redis);
const consumer = kafka.consumer({ groupId: "view-counter" });
await consumer.connect();
await consumer.subscribe({ topic: TOPICS.VIDEO_VIEWED });

await consumer.run({
  eachMessage: async ({ message }) => {
    const { userId, videoId } = JSON.parse(message.value.toString());

    let views;
    try {
      const [, v] = await prisma.$transaction([
        prisma.view.create({ data: { userId, videoId } }),
        prisma.video.update({
          where: { id: videoId },
          data: { views: { increment: 1 } },
          select: { views: true },
        }),
      ]);
      views = v.views;
    } catch (e) {
      if (["P2002", "P2003", "P2025"].includes(e.code)) return;
      throw e;
    }

    try {
      io.to(`video_${videoId}`).emit("view_updated", { views });
    } catch (e) {
      console.error("view_updated emit failed:", e.message);
    }
  },
});