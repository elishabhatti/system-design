import { kafka, TOPICS } from "../config/kafka.js";
import redis from "../config/redis.js";

const consumer = kafka.consumer({ groupId: "trending" });
await consumer.connect();
await consumer.subscribe({ topic: TOPICS.VIDEO_VIEWED });

await consumer.run({
  eachMessage: async ({ message }) => {
    const { videoId } = JSON.parse(message.value.toString());
    await redis.zincrby("trending:videos", 1, videoId);
  },
});