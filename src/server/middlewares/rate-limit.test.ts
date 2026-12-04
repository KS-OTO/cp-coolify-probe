/** oRPC 限流检查：Retry-After 与 429 语义。 */
import { describe, expect, it } from "bun:test";

import { checkRateLimit, checkSensitiveRateLimit } from "./rate-limit";

describe("oRPC rate limit", () => {
  it("敏感凭证限流：超限 429 且写 Retry-After", async () => {
    for (let i = 0; i < 3; i += 1) {
      await checkSensitiveRateLimit("203.0.113.90", new Headers());
    }
    const headers = new Headers();
    await expect(checkSensitiveRateLimit("203.0.113.90", headers)).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    expect(Number(headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("常规限流使用独立桶", async () => {
    const headers = new Headers();
    await expect(checkRateLimit("user-rl", "203.0.113.91", headers)).resolves.toBeUndefined();
    expect(headers.get("retry-after")).toBeNull();
  });
});
