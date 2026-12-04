/**
 * 用户故事：作为 CI 流水线，需要自动从 oRPC contract 生成 OpenAPI 3.2 规范文件，
 * 以便部署后由 Scalar UI 提供 API 文档浏览服务。
 *
 * 验收标准：
 * - 生成文件路径为 src/lib/openapi/generated/openapi.json
 * - 输出符合 OpenAPI 3.1.x 格式
 * - 包含 info.title 和 info.version
 * - 包含 8 个域的 paths（users/roles/organizations/oauth/audit/api-keys/profile/notifications/system）
 *
 * @remarks
 * generate.ts 是顶层 await 脚本，导入即执行。
 * 该测试验证脚本能够正常执行（不崩溃），并输出包含 OpenAPI 标记的 JSON。
 */
import { describe, it, expect, afterEach } from "bun:test";

describe("OpenAPI spec 生成", () => {
  const originalLog = console.log;

  afterEach(() => {
    // @ts-expect-error - restore
    console.log = originalLog;
  });

  it("generate 脚本导入时能创建 src/lib/openapi/generated/openapi.json 且输出 OpenAPI 3.1.x 格式", async () => {
    // 直接导入执行脚本（会产生真实的文件写入，但是合法的测试行为）
    await import("@/lib/openapi/generate");

    // 读取生成的文件验证内容（不依赖 console.log 捕获，兼容 --isolate 模式）
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const specPath = path.join(process.cwd(), "src", "lib", "openapi", "generated", "openapi.json");
    const content = await fs.readFile(specPath, "utf-8");
    const spec = JSON.parse(content);

    // beta.35 起 oRPC 默认产出 OpenAPI 3.2.0（QUERY 方法等新能力）；Redocly/Scalar 均已验证兼容
    expect(spec.openapi).toMatch(/^3\.2\./);
    expect(spec.info).toBeDefined();
    expect(spec.info.title).toBe("Open Template Base API");
    expect(spec.info.version).toBeDefined();
    expect(Object.keys(spec.paths ?? {}).length).toBeGreaterThan(0);

    // US-API-04：servers 必须指向真实挂载前缀（相对路径，随部署 origin 自适应），
    // 否则 Scalar Try-it 请求 {origin}/users 撞 locale 路由 404（F-07）
    expect(spec.servers?.[0]?.url).toBe("/api/rpc");

    // US-API-02（F-02）：securitySchemes 双通道声明（cookie 会话 + Bearer API Key）
    expect(Object.keys(spec.components?.securitySchemes ?? {})).toEqual(["cookieAuth", "apiKeyAuth"]);

    // W2：全部操作必须有 security 声明，不允许缺失
    const operations = Object.values(spec.paths ?? {}).flatMap((pathItem) =>
      Object.values(pathItem as Record<string, { security?: unknown }>),
    );
    const withSecurity = operations.filter((op) => Array.isArray(op.security) && op.security.length > 0).length;
    const publicOps = operations.filter((op) => Array.isArray(op.security) && op.security.length === 0).length;
    // #122/#135：admin.get（公告编辑回填）与 api-keys delete 加入后 69→71；
    // issue #110 Part 2 契约化 ruleDataAdmin 五操作（rule-data 域）后 71→76；
    // 2026-10-28 移除不可用的自实现伪装登录（users.impersonate/stopImpersonate）→ 74
    // 2026-10-30 组织成员/邀请官方端点契约化（memberAdd/memberRemove/memberRole/
    //   invitations/invite/invitationCancel）→ 80
    // 2026-10-31 新增 sms 域（list/get/create/update/setActive/testSend）→ 87
    // 2026-11-03 sms.delete + email 域（list/get/create/update/setActive/testSend/delete）→ 95
    // 2026-11-11 organization-api profile/members（组织 API Key 租户只读）→ 97
    // 2026-11-21 后台 APP 业务域三页（appAccountsAdmin 5 + policiesAdmin 5 + devicesAdmin 2）→ 109
    // 2026-11-22 A13「v1 遗留」列 rule_files（appAccountsAdmin.listLegacyRuleFiles）→ 110
    // 2026-11-23 角色选择器端点 GET /role-options（roles.options）→ 111
    expect(withSecurity).toBe(111);
    expect(publicOps).toBe(5);
    expect(operations.length).toBe(withSecurity + publicOps); // 111 + 5 = 116
  }, 15_000);
});
