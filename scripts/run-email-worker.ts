import { processNextAuthEmailEvent } from "@/lib/email/worker";

const IDLE_DELAY_MS = 1_000;
const ERROR_DELAY_MS = 5_000;
let stopping = false;

process.once("SIGINT", () => {
  stopping = true;
});
process.once("SIGTERM", () => {
  stopping = true;
});

async function sleep(delayMs: number): Promise<void> {
  await Bun.sleep(delayMs);
}

async function run(): Promise<void> {
  for (;;) {
    if (stopping) return;
    try {
      const result = await processNextAuthEmailEvent();
      if (result === "idle") await sleep(IDLE_DELAY_MS);
    } catch {
      console.error("Email worker iteration failed");
      await sleep(ERROR_DELAY_MS);
    }
  }
}

await run();
