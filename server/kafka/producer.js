// server/kafka/producer.js

import { kafka, TOPICS } from "../src/config/kafka.js";

const producer = kafka.producer();
let connecting = null;

export const connectProducer = () => {
  if (!connecting) {
    connecting = producer.connect().catch((err) => {
      connecting = null; // fail hua to agli baar dobara try
      throw err;
    });
  }
  return connecting;
};

// connection toot jaye to agli send par dobara connect ho
producer.on(producer.events.DISCONNECT, () => {
  connecting = null;
});

// ---------- video.viewed ----------
export const publishVideoViewed = async ({ userId, videoId }) => {
  await connectProducer(); // lazy connect, pehle se connected ho to turant return
  await producer.send({
    topic: TOPICS.VIDEO_VIEWED,
    acks: -1,
    messages: [
      { key: videoId, value: JSON.stringify({ userId, videoId, at: Date.now() }) },
    ],
  });
};

// ---------- video.liked ----------
export const publishVideoLiked = async ({ likerId, ownerId, videoId, videoTitle }) => {
  await connectProducer();
  await producer.send({
    topic: TOPICS.VIDEO_LIKED,
    acks: -1,
    messages: [
      {
        key: videoId,
        value: JSON.stringify({ likerId, ownerId, videoId, videoTitle, at: Date.now() }),
      },
    ],
  });
};