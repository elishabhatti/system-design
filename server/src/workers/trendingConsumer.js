import { kafka, TOPICS } from "../config/kafka.js";
import redis from "../config/redis.js";

const DEDUPE_TTL_SECONDS = 60 * 60 * 24; // 1 din
const DAILY_KEY_TTL_SECONDS = 60 * 60 * 24 * 8; // 8 din (7 din ka window + buffer)

const consumer = kafka.consumer({ groupId: "trending" });
await consumer.connect();
await consumer.subscribe({ topic: TOPICS.VIDEO_VIEWED });

await consumer.run({
  eachMessage: async ({ topic, partition, message }) => {
    const { videoId } = JSON.parse(message.value.toString());

    // Har Kafka message ki unique ID = topic + partition + offset
    const seenKey = `trending:seen:${topic}:${partition}:${message.offset}`;
    const firstTime = await redis.set(seenKey, "1", "EX", DEDUPE_TTL_SECONDS, "NX");
    if (!firstTime) return; // redelivery, pehle count ho chuka

    // Daily key: purani viral video hamesha upar nahi rahegi
    const day = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const dailyKey = `trending:videos:${day}`;

    try {
      await redis
        .multi()
        .zincrby(dailyKey, 1, videoId)
        .expire(dailyKey, DAILY_KEY_TTL_SECONDS)
        .exec();
    } catch (e) {
      await redis.del(seenKey).catch(() => {}); // fail hua to retry allow karo
      throw e;
    }
  },
});