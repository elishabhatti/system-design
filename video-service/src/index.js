import "./workers/videoWorker.js";
console.log("[video-service] started, waiting for jobs...");

process.on("SIGTERM", async () => {
  const { default: worker } = await import("./workers/videoWorker.js");
  await worker.close(); // current job khatam hone do
  process.exit(0);
});