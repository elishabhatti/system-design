import { kafka, TOPICS } from "../config/kafka.js";
import redis from "../config/redis.js";

const consumer = kafka.consumer({ groupId: "trending" });
await consumer.connect();
await consumer.subscribe({ topic: TOPICS.VIDEO_VIEWED });

await consumer.run({
  eachMessage: async ({ topic, partition, message }) => {
    const { videoId } = JSON.parse(message.value.toString());

    // har Kafka message ka unique ID = topic + partition + offset
    const seenKey = `trending:seen:${topic}:${partition}:${message.offset}`;
    const firstTime = await redis.set(seenKey, "1", "EX", 86400, "NX");
    if (!firstTime) return; // redelivery, pehle count ho chuka

    try {
      await redis.zincrby("trending:videos", 1, videoId);
    } catch (e) {
      await redis.del(seenKey).catch(() => {}); 
      throw e;
    }
  },
});