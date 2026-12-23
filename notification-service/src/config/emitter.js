import Redis from "ioredis";
import { Emitter } from "@socket.io/redis-emitter";

const client = new Redis({
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
});
client.on("error", (e) => console.error("[Notif] redis error:", e.message));

export const io = new Emitter(client);