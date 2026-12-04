import { describe, it, expect, beforeAll } from "bun:test";

/**
 * E2E Flow 2: OIDC Casdoor 登录端点验证
 *
 * W8 · A-45 修复（04-qa Q-08 软通过清单）：
 * - 2b 不再「失败分支只 console.log 即通过」——全链两种环境形态都是**可失败
 *   硬断言**：casdoor 已配置 → 授权 URL 必须含 IdP host + OAuth 必备参数；
 *   未配置（CI integration 不播种 oauth_providers）→ 端点必须 404
 *   PROVIDER_NOT_FOUND（500/半成品 UI 即红）。
 * - 2c 外部 IdP 可达性为环境属性：不可达 → `it.skip`（可见 skip，非静默 log）。
 * - 全链回调/角色规则/state 篡改（E-36/E-37/E-68）需真实 Casdoor 测试租户
 *   （docker）——A-45 后续阶段，见最终汇报未尽事项。
 */
import { withTimeout } from "../shared/e2e-env";
import { BASE_URL, e2eFetch, e2eGate, readJsonObject } from "./helpers";

const CASDOOR_ENDPOINT = process.env.CASDOOR_ENDPOINT ?? "https://auth-cn-dev.api.18bit.cn";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** casdoor 提供方配置态（模块级探测一次：区分「未配置」与「配置坏」） */
let casdoorConfigured = false;
if (E.ready) {
  const probe = await e2eFetch("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: BASE_URL },
    body: JSON.stringify({ provider: "casdoor" }),
    redirect: "manual",
  });
  casdoorConfigured = probe.status !== 404;
}

/** 外部 discovery 可达性（网络属性；不可达时 2c 注册为可见 skip） */
let discovery: Response | null = null;
if (E.ready) {
  // 不用 AbortSignal.timeout：bun test preload 的 happy-dom 会替换全局 AbortSignal
  discovery = await withTimeout(Bun.fetch(`${CASDOOR_ENDPOINT}/.well-known/openid-configuration`), 5_000).catch(
    () => null,
  );
}
const itDiscovery = discovery !== null && discovery.ok ? it : it.skip;

/** 发起 sign-in/social 并返回（状态码, 授权 URL——JSON body.url 或 Location 头二选一形态） */
async function socialAuthorizeUrl(): Promise<{ status: number; url: string; raw: string }> {
  const res = await e2eFetch("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: BASE_URL },
    body: JSON.stringify({ provider: "casdoor" }),
    redirect: "manual",
  });
  const raw = await res.text();
  if (res.status === 200) {
    const json = recordUrl(raw);
    return { status: res.status, url: json, raw };
  }
  return { status: res.status, url: res.headers.get("location") ?? "", raw };
}

/** 从 200 JSON 文本取 url 字段（边界收窄在 helpers.readJsonObject 同口径） */
function recordUrl(raw: string): string {
  try {
    const value: unknown = JSON.parse(raw);
    if (value !== null && typeof value === "object" && "url" in value) {
      const url = value.url;
      return typeof url === "string" ? url : "";
    }
  } catch {
    /* 非 JSON → 空串走断言失败路径 */
  }
  return "";
}

describeE2E("E2E Flow 2: OIDC 快捷登录", () => {
  beforeAll(async () => {
    const res = await e2eFetch("/api/auth/ok");
    if (res.status !== 200) throw new Error(`Server not healthy: ${res.status}`);
  });

  it("2a. 登录页渲染正常", async () => {
    const res = await e2eFetch("/zh-CN/auth/sign-in", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Open Template Base");
  });

  it("2b. OAuth sign-in 端点行为按配置态硬断言（旧软通过分支删除）", async () => {
    const { status, url, raw } = await socialAuthorizeUrl();
    // 任何形态禁 5xx（端点内部错误即红——旧版 else-log 放过 500）
    expect(status, `sign-in/social 5xx/异常: ${status}`).toBeLessThan(500);
    if (casdoorConfigured) {
      expect([200, 302, 303], `配置在而状态 ${status}`).toContain(status);
      expect(url).toContain(CASDOOR_ENDPOINT);
      const parsed = new URL(url);
      expect(parsed.searchParams.get("client_id")).toBeTruthy();
      expect(parsed.searchParams.get("redirect_uri")).toBeTruthy();
      expect(parsed.searchParams.get("state") ?? parsed.searchParams.get("code_challenge")).toBeTruthy();
    } else {
      // 未播种环境：契约=404 PROVIDER_NOT_FOUND（模糊文案，不泄露堆栈）
      expect(status, `未配置 casdoor 应 404，实际 ${status}: ${raw.slice(0, 120)}`).toBe(404);
    }
  });

  itDiscovery("2c. Casdoor discovery issuer 与端点授权 URL 同源", async () => {
    const config = await readJsonObject(discovery as Response);
    const issuer = typeof config.issuer === "string" ? config.issuer : "";
    expect(issuer).toBeTruthy();
    if (casdoorConfigured) {
      const { url } = await socialAuthorizeUrl();
      expect(url.startsWith(issuer)).toBe(true);
    }
  });
});
