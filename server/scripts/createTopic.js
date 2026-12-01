import { kafka, TOPICS } from "../config/kafka.js";

const admin = kafka.admin();
await admin.connect();
await admin.createTopics({
  topics: [{ topic: TOPICS.VIDEO_VIEWED, numPartitions: 3, replicationFactor: 1 }],
});

await admin.disconnect();