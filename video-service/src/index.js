import worker from "./workers/videoWorker.js";

console.log("[video-service] started, waiting for jobs...");

process.on("SIGTERM", async () => {
  await worker.close(); // current job khatam hone do
  process.exit(0);
});