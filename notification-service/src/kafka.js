import { Kafka, logLevel } from "kafkajs";

export const kafka = new Kafka({
  clientId: "notification-service",
  brokers: (process.env.KAFKA_BROKERS || "localhost:9092").split(","),
  logLevel: logLevel.WARN,
});

export const TOPICS = { VIDEO_LIKED: "video.liked" };
