/**
 * billing worker：消费订阅取消 outbox。
 *
 * 单活语义由 `FOR UPDATE SKIP LOCKED` 保证；崩溃后 processing 超过 10 分钟由
 * 下一轮回收。未配置 PSP 凭据的供应商转 manual_review，不无限重试。
 */
import {
  claimSubscriptionCancelJob,
  finishSubscriptionCancelJob,
  requeueStaleSubscriptionCancelJobs,
} from "@/data/billing-cancel";
import { cancelProviderSubscription } from "@/lib/billing/cancel-subscription";

const IDLE_DELAY_MS = 2_000;
const ERROR_DELAY_MS = 5_000;
const STALE_CLAIM_MS = 10 * 60_000;
const WORKER_ID = `billing-${process.pid}-${Date.now()}`;

let stopping = false;
process.once("SIGINT", () => {
  stopping = true;
});
process.once("SIGTERM", () => {
  stopping = true;
});

async function runOnce(): Promise<boolean> {
  const job = await claimSubscriptionCancelJob(WORKER_ID);
  if (!job) return false;
  const outcome = await cancelProviderSubscription({
    provider: job.provider,
    providerSubscriptionId: job.providerSubscriptionId,
  });
  await finishSubscriptionCancelJob(job, outcome);
  return true;
}

async function run(): Promise<void> {
  let lastRequeueAt = 0;
  for (;;) {
    if (stopping) return;
    try {
      if (Date.now() - lastRequeueAt > STALE_CLAIM_MS) {
        await requeueStaleSubscriptionCancelJobs(new Date(Date.now() - STALE_CLAIM_MS));
        lastRequeueAt = Date.now();
      }
      const worked = await runOnce();
      if (!worked) await Bun.sleep(IDLE_DELAY_MS);
    } catch {
      console.error("Billing worker iteration failed");
      await Bun.sleep(ERROR_DELAY_MS);
    }
  }
}

await run();
