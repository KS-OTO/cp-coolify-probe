/**
 * API Key 创建通道测试（Phase 7：configId 透传 / 默认 90 天 / 显式永不过期）。
 *
 * 仅覆盖 `./api-keys-create`（读/吊销见 `api-keys.test.ts`）：官方端点参数、
 * 组织 Key 归属校验、失败分类与明文一次性约束。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockCreateEndpoint = mock(async (): Promise<unknown> => null);
mock.module("@/lib/auth", () => ({ auth: { api: { createApiKey: mockCreateEndpoint } } }));

const updateMock = mock();
mock.module("@/db", () => ({
  db: { update: updateMock },
}));

import { ApiKeyCreateError, createApiKey } from "./api-keys-create";

/** 插件响应行（含一次性明文） */
function pluginRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    configId: "default",
    name: "CI Key",
    start: "cp_liv",
    prefix: "cp_live_",
    referenceId: "user-1",
    key: "hashed-key-should-not-leak",
    enabled: true,
    rateLimitEnabled: true,
    rateLimitTimeWindow: 60_000,
    rateLimitMax: 100,
    requestCount: 0,
    remaining: null,
    refillAmount: null,
    refillInterval: null,
    lastRefillAt: null,
    lastRequest: null,
    expiresAt: null,
    createdAt: new Date("2026-09-01"),
    updatedAt: new Date("2026-09-02"),
    permissions: null,
    metadata: JSON.stringify({ createdBy: "user-1", createdVia: "manual" }),
    ...overrides,
  };
}

beforeEach(() => {
  mockCreateEndpoint.mockReset();
  updateMock.mockReset();
  updateMock.mockImplementation(() => ({
    set: () => ({ where: () => ({ returning: () => [{ id: "p1" }] }) }),
  }));
});

describe("createApiKey（官方插件唯一签发入口）", () => {
  it("服务端调用插件端点：userId/configId/name/expiresIn + metadata 签发人与来源", async () => {
    const expiresAt = new Date(Date.now() + 180 * 86_400_000);
    mockCreateEndpoint.mockResolvedValue({
      ...pluginRow({ metadata: { createdBy: "user-1", createdVia: "api" } }),
      key: "cp_live_secretplaintext",
    });

    const result = await createApiKey({
      userId: "user-1",
      name: "CI Key",
      expiresAt,
      createdVia: "api",
    });

    const body = mockCreateEndpoint.mock.calls[0]?.[0] as { body: Record<string, unknown> };
    expect(body.body).toMatchObject({
      userId: "user-1",
      configId: "default",
      name: "CI Key",
      metadata: { createdBy: "user-1", createdVia: "api" },
    });
    expect(Number(body.body.expiresIn)).toBeGreaterThan(179 * 86_400);

    expect(result.plaintext).toBe("cp_live_secretplaintext");
    expect(result.key.id).toBe("p1");
    expect(result.key.createdVia).toBe("api");
    expect(result.key.status).toBe("active");
    expect(result.key).not.toHaveProperty("key");
    expect(JSON.stringify(result.key)).not.toContain("should-not-leak");
  });

  it("不传 expiresAt → 不下发 expiresIn（命中插件 defaultExpiresIn = 90 天档）", async () => {
    mockCreateEndpoint.mockResolvedValue({ ...pluginRow(), key: "cp_live_x" });
    await createApiKey({ userId: "user-1", name: "CI", createdVia: "manual" });
    const body = mockCreateEndpoint.mock.calls[0]?.[0] as { body: Record<string, unknown> };
    expect("expiresIn" in body.body).toBe(false);
  });

  it("组织 Key 已冻结：configId=organization 直接 FORBIDDEN，不调用插件", async () => {
    await expect(
      createApiKey({
        userId: "user-1",
        name: "Org CI",
        createdVia: "api",
        configId: "organization",
        organizationId: "org-9",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCreateEndpoint).not.toHaveBeenCalled();
  });

  it("expiresAt=null（显式永不过期）→ 创建后清空 expires_at 并同步 DTO", async () => {
    mockCreateEndpoint.mockResolvedValue({
      ...pluginRow({ expiresAt: new Date("2027-01-01") }),
      key: "cp_live_never",
    });

    const result = await createApiKey({
      userId: "user-1",
      name: "永不",
      expiresAt: null,
      createdVia: "manual",
    });

    const body = mockCreateEndpoint.mock.calls[0]?.[0] as { body: Record<string, unknown> };
    expect("expiresIn" in body.body).toBe(false);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(result.key.expiresAt).toBeNull();
  });

  it("插件拒绝组织成员/权限校验 → FORBIDDEN 分类", async () => {
    mockCreateEndpoint.mockRejectedValueOnce(new Error("User is not a member of this organization"));
    await expect(
      createApiKey({
        userId: "user-1",
        name: "Org",
        createdVia: "manual",
        configId: "organization",
        organizationId: "org-9",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("未知插件异常 → FAILED 分类（消息模糊）", async () => {
    mockCreateEndpoint.mockRejectedValueOnce(new Error("db exploded"));
    await expect(createApiKey({ userId: "user-1", name: "CI", createdVia: "manual" })).rejects.toMatchObject({
      code: "FAILED",
      message: "API Key 创建失败",
    });
  });

  it("插件名称超长 → INVALID_INPUT（400 而非 500）", async () => {
    mockCreateEndpoint.mockRejectedValueOnce(
      new Error("INVALID_NAME_LENGTH: The name length is either too large or too small."),
    );
    await expect(createApiKey({ userId: "user-1", name: "x".repeat(33), createdVia: "manual" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
      message: "名称长度需在 1~32 个字符之间",
    });
  });

  it("插件未返回行 → 抛错（不静默返回半成品）", async () => {
    mockCreateEndpoint.mockResolvedValue(null);
    await expect(createApiKey({ userId: "user-1", name: "CI", createdVia: "manual" })).rejects.toBeInstanceOf(
      ApiKeyCreateError,
    );
    await expect(createApiKey({ userId: "user-1", name: "CI", createdVia: "manual" })).rejects.toThrow(
      "apikey 插入失败",
    );
  });

  it("插件端点缺失 → UNAVAILABLE", async () => {
    mock.module("@/lib/auth", () => ({ auth: { api: {} } }));
    await expect(createApiKey({ userId: "user-1", name: "CI", createdVia: "manual" })).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    mock.module("@/lib/auth", () => ({ auth: { api: { createApiKey: mockCreateEndpoint } } }));
  });
});
