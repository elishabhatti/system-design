import { startConsumer, stopConsumer } from "./consumer.js";

startConsumer().catch((e) => {
  console.error("Failed to start:", e);
  process.exit(1);
});

process.on("SIGINT", async () => {
  await stopConsumer();
  process.exit(0);
});
