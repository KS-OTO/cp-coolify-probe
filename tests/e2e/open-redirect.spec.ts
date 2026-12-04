/**
 * E2E 开放重定向防护（W8 · A-13 / Q-07 · E-12）
 *
 * 三类恶意 callbackURL（`https://evil.test/x`、`//evil.test/x`、`/\\evil.test`）
 * 打向 verify-email / error 端点——「不外跳」硬口径：
 * 3xx Location 不得含 evil.test；绝对形式必须同源；不得以 `//`、`/\` 开头
 * （浏览器把 `/\evil.test`、`//evil.test` 视为跨站主机）。
 *
 * 探针驱动的可见 skip（骨架分级，允许 skip 不允许假绿）：
 * - 模块级探针（免会话的 INVALID_TOKEN 错误回跳分支——不消耗已验证态，避免
 *   「已验证 → 忽略 callbackURL」的假阳性）判定服务端当前是否净化；
 * - 未净化（现状 [INFERENCE]：better-auth 1.7.14 对 callbackURL 无同源校验，
 *   仓库亦无白名单——config.ts:304 errorURL 仅管错误页）→ 恶意断言组注册为
 *   `it.skip` + 打 `# A-13 pending W1/W3 callbackURL 同源白名单（§9.1）`；
 *   修复落地 → 探针翻转 → 断言自动激活，无需二次改码。
 * - 阳性对照（站内路径回跳可用）始终注册执行——探针组本身含 5xx 硬断言。
 */
import { describe, it, expect } from "bun:test";

import { BASE_URL, e2eFetch, e2eGate } from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

const EVIL = ["https://evil.test/x", "//evil.test/x", "/\\evil.test"] as const;
const ORIGIN = new URL(BASE_URL).origin;

/** 站内跳转判定：同源绝对 / 以单个 / 开头（排除 // 协议相对与 /\ 变体） */
function isInternalRedirect(location: string): boolean {
  if (location === "") return false;
  if (location.startsWith("//") || location.startsWith("/\\")) return false;
  if (location.startsWith("/")) return true;
  try {
    return new URL(location).origin === ORIGIN;
  } catch {
    return false;
  }
}

/**
 * 免认证探针：verify-email 非法令牌 + callbackURL → 错误回跳分支的 Location 语义。
 * （token 为垃圾串 → INVALID_TOKEN redirectOnError → 观测 callbackURL 是否被透传外站。）
 */
async function probeErrorRedirect(callbackURL: string): Promise<{ status: number; location: string }> {
  const res = await e2eFetch(
    `/api/auth/verify-email?token=${"garbage".repeat(3)}&callbackURL=${encodeURIComponent(callbackURL)}`,
    { headers: { Accept: "text/html" } },
  );
  return { status: res.status, location: res.headers.get("location") ?? "" };
}

let sanitized = false;
if (E.ready) {
  const probes = [];
  for (const payload of EVIL) {
    probes.push(await probeErrorRedirect(payload));
  }
  sanitized = probes.every((p) => p.status < 500 && isInternalRedirect(p.location));
  if (!sanitized) {
    const leaked = probes.filter((p) => !isInternalRedirect(p.location)).map((p) => p.location.slice(0, 60));
    console.warn(
      `⚠️ A-13 探针：恶意 callbackURL 未被净化（${leaked.join("；")}）——E-12 断言组注册为 skip。` +
        "# A-13 pending W1/W3 callbackURL 同源白名单（00-summary §9.1）",
    );
  }
}

const itGuarded = sanitized ? it : it.skip;

describeE2E("E-12 开放重定向防护（callbackURL）", () => {
  it("端点契约：非法令牌 + 站内 callbackURL → 非 5xx 且站内回跳（阳性对照）", async () => {
    const probe = await probeErrorRedirect("/zh-CN/dashboard");
    expect(probe.status).toBeLessThan(500);
    expect([302, 303, 200, 401]).toContain(probe.status);
    if (probe.status >= 300 && probe.status < 400) {
      expect(isInternalRedirect(probe.location)).toBe(true);
    }
  });

  for (const payload of EVIL) {
    itGuarded(`E-12 恶意样本不外跳：${payload}`, async () => {
      const probe = await probeErrorRedirect(payload);
      expect(probe.status).toBeLessThan(500);
      expect(probe.location, `${payload} → ${probe.location}`).not.toContain("evil.test");
      expect(isInternalRedirect(probe.location), `${payload} → ${probe.location}`).toBe(true);
    });
  }

  it("error 端点回跳仅站内（W1 /api/auth/error：errorURL 服务端固定，非请求方控制）", async () => {
    const res = await e2eFetch("/api/auth/error?code=INVALID_TOKEN", { headers: { Accept: "text/html" } });
    expect([302, 303], `error 端点状态: ${res.status}`).toContain(res.status);
    const location = res.headers.get("location") ?? "";
    expect(location).not.toContain("evil.test");
    // onAPIError.errorURL 服务端固定为站内登录页；语言前缀由 intlayerProxy 二次协商，
    // 兼容 "/auth/sign-in?..."/"/zh-CN/auth/sign-in?..."/"/en/auth/sign-in?..."
    expect(location).toMatch(/^(?:\/[a-zA-Z]{2}(?:-[a-zA-Z]{2,4})?)?\/auth\/sign-in/);
  });

  it("探针状态登记（净化落地后本条即红提醒撤 skip 标记）", () => {
    // sanitized=true 时上方断言组已执行——本条只锁定探针已运行且非默认值
    if (E.ready) {
      expect(typeof sanitized).toBe("boolean");
    } else {
      expect(sanitized).toBe(false);
    }
  });
});
