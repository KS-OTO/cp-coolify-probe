/**
 * E2E issue #72 · 场景「登录失败分支：模糊提示 / 锁定与频率限制」（P1 认证全流程）
 *
 * 用户故事：作为攻击者，无法通过登录接口的响应差异枚举注册邮箱——
 * 「密码错误」与「用户不存在」必须逐字节一致（模糊提示红线，
 * docs/requirements/v2.1.1-dev-audit-fixes.md「登录失败模糊文案」）；
 * 高频爆破必须在限流窗口内被 429 拒绝。
 *
 * 现状语义（2026-09-16 在 main 构建上核实）：
 * - 错误密码（用户存在）与不存在用户（合法邮箱格式）→ 均为
 *   401 {"message":"Invalid email or password","code":"INVALID_EMAIL_OR_PASSWORD"}（逐字节一致）
 * - 非法邮箱格式 → 400 INVALID_EMAIL（zod 语法校验，不泄露账号存在性，语义可区分）
 * - 限流：better-auth 内置 /sign-in 3 次/10s 滑动窗口（app 未覆盖 specialRules），
 *   超窗 → 429 {"message":"Too many requests. Please try again later."}
 *
 * 限流预算：better-auth 限流按（IP, 路径）计数且套件串行共享同源桶——
 * beforeAll 等待 11s 确保前序文件的登录窗口滑出，再以受控步数断言。
 */
import { describe, it, expect, beforeAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import { e2eGate, BASE_URL, e2eFetch } from "./helpers";

/** 限流专用 IP（本 spec 独占桶；与 helpers 的逐请求隔离策略解耦） */
const RATE_LIMIT_IP = process.env.E2E_RATE_LIMIT_IP ?? "203.0.113.240";

/** 已存在的账号（管理员种子，仅用于「账号存在 + 密码错误」分支） */
const EXISTING_EMAIL = process.env.E2E_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? "admin@local.dev";

/**
 * 边缘代理（EdgeOne）前置判定。
 *
 * 限流键 = `resolveClientIp(headers)|path`：直连源站时 XFF 由测试注入且可解析；
 * 经 EdgeOne 回源时 XFF/出口 IP 由边缘重写（出口 IP 轮换），伪造的
 * `E2E_RATE_LIMIT_IP` 不可能成为分桶键——两条 429 用例在该拓扑下恒定假阴性。
 * 边缘侧验证改用 `docs/deploy/edgeone-cache.md` §4 V-RL-1（回源 curl）。
 */
async function behindEdgeProxy(): Promise<boolean> {
  if (!E.ready) return false;
  const res = await e2eFetch("/api/health");
  return res.headers.has("eo-log-uuid");
}
const EDGE_PROXY = await behindEdgeProxy();
if (EDGE_PROXY) {
  console.warn("⏭️ 检测到 EdgeOne（eo-log-uuid）：XFF 由边缘重写，IP 分桶 429 用例跳过（改用 V-RL-1 回源验证）");
}

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
  // 滑出前序文件占用的 /sign-in 窗口（3 次/10s，自最后一次放行起算）
  await Bun.sleep(11_000);
}, 60_000);

/** 登录并返回原始响应文本（逐字节对比用，不做任何 JSON 解析） */
async function rawSignIn(email: string, password: string): Promise<{ status: number; body: string }> {
  const res = await e2eFetch("/api/auth/sign-in/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: process.env.E2E_ORIGIN ?? BASE_URL,
      "x-forwarded-for": RATE_LIMIT_IP,
    },
    body: JSON.stringify({ email, password }),
  });
  return { status: res.status, body: await res.text() };
}

describeE2E("E2E #72 登录失败分支", () => {
  it("错误密码 vs 不存在用户：状态码与响应体逐字节一致（模糊提示红线）", async () => {
    // beforeAll 已滑出共享窗口——本轮两发为窗口前两位，必然命中真实 401 语义
    const wrongPassword = await rawSignIn(EXISTING_EMAIL, ["Definitely", "Wrong-Pass", "999!"].join("-"));
    const ghostUser = await rawSignIn(`e2e-ghost-${Date.now()}@test.local`, "Whatever-Pass-123!");
    expect(wrongPassword.status).toBe(401);
    expect(ghostUser.status).toBe(401);
    // 红线：两种失败对客户端完全不可区分（逐字节一致）
    expect(wrongPassword.body).toBe(ghostUser.body);
    expect(wrongPassword.body).toContain("INVALID_EMAIL_OR_PASSWORD");
    // 模糊响应不泄露账号存在性（无用户字段 / 无令牌 / 无「用户不存在」类文案）
    expect(wrongPassword.body).not.toContain("user");
    expect(wrongPassword.body).not.toContain("token");
    expect(wrongPassword.body).not.toContain("exist");
    expect(wrongPassword.body).not.toContain("found");
  });

  it("非法邮箱格式 → 400 INVALID_EMAIL（语法校验，与凭据错误语义可区分且不泄露存在性）", async () => {
    // 窗口第三位（前两发为本 describe 首条用例）——仍在 3 次/10s 内，命中真实 400
    const res = await rawSignIn("not-an-email", "Whatever-Pass-123!");
    expect(res.status).toBe(400);
    expect(res.body).toContain("INVALID_EMAIL");
    expect(res.body).not.toContain("exist");
    expect(res.body).not.toContain("found");
  });

  it.skipIf(EDGE_PROXY)("连续失败登录触发频率限制（429，锁定/限流分支）", async () => {
    // 窗口已被本 describe 前两条用例填满 3 位——第 4 发必然 429；
    // 至多发 6 发兜底（容忍前序时序抖动），断言 429 出现且同样模糊
    let saw429 = false;
    for (let attempt = 0; attempt < 6 && !saw429; attempt += 1) {
      const res = await rawSignIn(EXISTING_EMAIL, `Wrong-Pass-Roll-${attempt}-x!`);
      if (res.status === 429) {
        saw429 = true;
        expect(res.body).not.toContain("user");
      } else {
        expect([400, 401]).toContain(res.status);
      }
    }
    expect(saw429).toBe(true);
  });

  it.skipIf(EDGE_PROXY)("429 之后限流窗口内持续拒绝（滑动窗口不立即恢复）", async () => {
    // 与上一条衔接：刚触发 429 后立刻再打一发——10s 滑动窗口内仍应为 429
    const res = await rawSignIn(EXISTING_EMAIL, "Wrong-Pass-After-429!");
    expect(res.status).toBe(429);
  });
});
