/**
 * 单次消费 worker（W8 · A-09 helper 的子进程入口）。
 *
 * 复用生产通道 `src/lib/email/worker.processNextAuthEmailEvent`——不自造发送逻辑。
 * 循环领取直至队列空闲（或预算耗尽），stdout 末行输出 JSON 数组（各事件结果），
 * 由 `tests/shared/email-harness.consumeAuthEmailEvent` 解析并轮询目标行终态。
 *
 * 运行：`bun --conditions=react-server run tests/shared/email-worker-once.ts`
 * （env 由 harness 注入：DATABASE_URL=E2E 白名单库、EMAIL_CREDENTIALS_KEY、BETTER_AUTH_SECRET）
 */
import { processNextAuthEmailEvent } from "@/lib/email/worker";

const MAX_ROUNDS = 25;

const results: string[] = [];
for (let i = 0; i < MAX_ROUNDS; i += 1) {
  try {
    const result = await processNextAuthEmailEvent();
    results.push(result);
    if (result === "idle") break;
  } catch (error) {
    results.push(`error:${error instanceof Error ? error.message.slice(0, 120) : "unknown"}`);
    break;
  }
}
console.log(JSON.stringify(results));
