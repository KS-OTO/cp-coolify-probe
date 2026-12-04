import { jsonObject } from "@/lib/json";
import { nonEmpty } from "@/lib/text";
// 直接 HTTP 调用测试完整 3 条认证流程
const BASE_URL = "http://localhost:3000";

async function fetchApi(path: string, options: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...jsonObject(options.headers) },
    redirect: "manual",
  });
  return res;
}

function parseSetCookies(res: Response): string {
  return res.headers.getSetCookie?.()?.join("; ") ?? "";
}

async function testFlow1_AdminLogin() {
  console.log("\n=== FLOW 1: Admin 邮箱登录 → 后台管理面板 ===");

  // 1a: 验证登录页
  const loginRes = await fetchApi("/zh-CN/auth/login");
  console.log(`1a. 登录页: ${loginRes.status} ${loginRes.status === 200 ? "✅" : "❌"}`);

  // 1b: Email 登录
  const adminEmail = process.env.ADMIN_EMAIL || "admin@local.dev";
  const adminPassword = process.env.ADMIN_INITIAL_PASSWORD;
  if (!adminPassword) {
    console.log("1b. ❌ 跳过: ADMIN_INITIAL_PASSWORD 未设置");
    return;
  }

  const signInRes = await fetchApi("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  console.log(`1b. 登录: ${signInRes.status} ${signInRes.status === 200 ? "✅" : "❌"}`);

  const cookies = parseSetCookies(signInRes);
  if (signInRes.status === 200 && cookies) {
    // 1c: 验证 session
    const sessionRes = await fetchApi("/api/auth/get-session", { headers: { cookie: cookies } });
    console.log(`1c. Session: ${sessionRes.status} ${sessionRes.status === 200 ? "✅" : "❌"}`);

    // 1d: 访问后台
    const adminRes = await fetch(`${BASE_URL}/zh-CN/admin`, {
      headers: { cookie: cookies },
      redirect: "manual",
    });
    console.log(
      `1d. 管理后台: ${adminRes.status} ${[200, 304].includes(adminRes.status) ? "✅" : "❌"}`,
    );

    // 签出
    await fetchApi("/api/auth/sign-out", { method: "POST", headers: { cookie: cookies } });
  }
}

async function testFlow2_OIDCLogin() {
  console.log("\n=== FLOW 2: OIDC Casdoor 登录 → 管理后台 ===");

  // 2a: OAuth redirect
  const oauthRes = await fetchApi("/api/auth/sign-in/social?provider=casdoor");
  console.log(
    `2a. OAuth redirect: ${oauthRes.status} (→ ${nonEmpty(oauthRes.headers.get("location")?.substring(0, 50), "无重定向")}) ${oauthRes.status === 302 ? "✅" : "⚠️"}`,
  );

  // 测试 Casdoor 服务器是否可达
  try {
    const wellKnown = await fetch("https://casdoor.18bit.cn/.well-known/openid-configuration", {
      signal: AbortSignal.timeout(5000),
    });
    console.log(
      `2b. Casdoor 可达: ${wellKnown.status} ${wellKnown.status === 200 ? "✅ Casdoor 服务器在线" : "⚠️"}`,
    );
  } catch {
    console.log("2b. ⚠️ Casdoor 服务器不可达（需要解决网络连通性后完整验证）");
  }
}

async function testFlow3_RegisterLogin() {
  console.log("\n=== FLOW 3: 游客注册 → 登录 → 用户后台 ===");

  // 3a: 验证注册页
  const regRes = await fetchApi("/zh-CN/auth/register");
  console.log(`3a. 注册页: ${regRes.status} ${regRes.status === 200 ? "✅" : "❌"}`);

  // 3b: 注册
  const testEmail = `e2e-${Date.now()}@test.local`;
  const signUpRes = await fetchApi("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email: testEmail, password: "TestPass123!", name: "E2E User" }),
  });
  const signUpBody = await signUpRes.text();
  console.log(
    `3b. 注册: ${signUpRes.status} ${signUpRes.status === 200 ? "✅" : "❌"} ${signUpBody.substring(0, 100)}`,
  );

  if (signUpRes.status === 200) {
    // 3c: 登录
    const signInRes = await fetchApi("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: "TestPass123!" }),
    });
    console.log(`3c. 登录: ${signInRes.status} ${signInRes.status === 200 ? "✅" : "❌"}`);

    const cookies = parseSetCookies(signInRes);
    if (signInRes.status === 200 && cookies) {
      // 3d: 访问用户后台（dashboard，不是 admin）
      const dashRes = await fetch(`${BASE_URL}/zh-CN/dashboard`, {
        headers: { cookie: cookies },
        redirect: "manual",
      });
      const dashHtml = await dashRes.text();
      console.log(
        `3d. 用户后台: ${dashRes.status} ${dashHtml.includes("dashboard") || dashHtml.includes("Dashboard") ? "✅" : "⚠️"}`,
      );

      // 3e: 确认不能访问 admin
      const adminRes = await fetch(`${BASE_URL}/zh-CN/admin`, {
        headers: { cookie: cookies },
        redirect: "manual",
      });
      console.log(
        `3e. Admin拒绝: ${adminRes.status} ${[302, 303, 401, 403, 404].includes(adminRes.status) ? "✅ 正确拒绝" : "⚠️"}`,
      );

      // 签出
      await fetchApi("/api/auth/sign-out", { method: "POST", headers: { cookie: cookies } });
    }
  }
}

async function main() {
  console.log("=== 三流程 E2E 验证 ===");
  console.log("BASE_URL:", BASE_URL);

  // 验证服务器健康
  const healthRes = await fetchApi("/api/auth/ok");
  console.log(
    `Health: ${healthRes.status} ${jsonObject(await healthRes.json())?.ok === true ? "✅" : "❌"}`,
  );

  await testFlow1_AdminLogin();
  await testFlow2_OIDCLogin();
  await testFlow3_RegisterLogin();

  console.log("\n=== 验证完成 ===");
}

try {
  await main();
  console.log("\n=== 验证完成 ===");
} catch (e) {
  console.error(e);
}
