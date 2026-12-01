import { kafka, TOPICS } from "../src/config/kafka.js";

const producer = kafka.producer();

export const connectProducer = () => producer.connect();

export const publishVideoViewed = ({ userId, videoId }) =>
  producer.send({
    topic: TOPICS.VIDEO_VIEWED,
    acks: -1,
    messages: [{ key: videoId, value: JSON.stringify({ userId, videoId, at: Date.now() }) }],
  });