import { kafka } from "../src/config/kafka.js";

const consumer = kafka.consumer({ groupId: "peek-" + Date.now() });
await consumer.connect();
await consumer.subscribe({ topic: TOPICS.VIDEO_VIEWED, fromBeginning: true });
await consumer.run({
  eachMessage: async ({ partition, message }) => {
    console.log("partition", partition, "key", message.key.toString(), message.value.toString());
  },
});