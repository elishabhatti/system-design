import { Kafka, logLevel } from "kafkajs";

export const kafka = new Kafka({
  clientId: "orbit",
  brokers: (process.env.KAFKA_BROKERS || "localhost:9092").split(","),
  logLevel: logLevel.WARN,
});

export const TOPICS = { 
  VIDEO_VIEWED: "video.viewed", 
  VIDEO_LIKED: "video.liked" 
};