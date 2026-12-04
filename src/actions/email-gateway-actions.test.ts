import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

mock.module("@/lib/auth/guards", () => ({
  requireAdminWithSession: async () => ({
    ok: true as const,
    session: { user: { id: "admin", name: "Admin", email: "admin@example.com" } },
  }),
}));
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: async () => false,
  isUserTwoFactorEnabled: async () => true,
}));
mock.module("@/server/middlewares/rate-limit", () => ({
  checkSensitiveRateLimit: async () => undefined,
}));
mock.module("@/lib/auth/instance-invalidate", () => ({ invalidateAuthInstanceCache: () => {} }));
mock.module("@/lib/auth/capabilities", () => ({ invalidateEmailDeliveryReadyCache: () => {} }));

const recordAudit = mock(async () => {});
mock.module("@/lib/audit", () => ({ recordAudit }));

const getEmailGatewaySettings = mock(async () => ({ timezone: "UTC" }));
const listEmailGatewayRoutes = mock(async () => [{ providerId: "p1", priority: 1 }]);
const saveEmailGateway = mock(async () => undefined);
mock.module("@/data/email-gateway", () => ({
  getEmailGatewaySettings,
  listEmailGatewayRoutes,
  saveEmailGateway,
}));

const { adminGetEmailGateway, adminSaveEmailGateway } = await import("./email-gateway-actions");

const gatewayInput = {
  timezone: "UTC",
  routes: [
    {
      providerId: "p1",
      priority: 1,
      dailyLimit: 1000,
      maxRetries: 2,
    },
  ],
};

beforeEach(() => {
  recordAudit.mockClear();
  saveEmailGateway.mockClear();
});

describe("email-gateway-actions", () => {
  it("读取：合并设置与路由", async () => {
    expect(await adminGetEmailGateway()).toEqual({
      ok: true,
      data: { timezone: "UTC", routes: [{ providerId: "p1", priority: 1 }] },
    });
  });

  it("保存：写审计并返回 saved", async () => {
    expect(await adminSaveEmailGateway(gatewayInput)).toEqual({ ok: true, data: { saved: true } });
    expect(saveEmailGateway).toHaveBeenCalledWith(expect.objectContaining({ timezone: "UTC" }));
  });

  it("保存：优先级重复返回 PRIORITY_CONFLICT", async () => {
    const result = await adminSaveEmailGateway({
      ...gatewayInput,
      routes: [
        { ...gatewayInput.routes[0], providerId: "p1" },
        { ...gatewayInput.routes[0], providerId: "p2" },
      ],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "PRIORITY_CONFLICT" } });
  });

  it("保存：唯一约束冲突映射为 PRIORITY_CONFLICT", async () => {
    saveEmailGateway.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "23505" }));
    expect(await adminSaveEmailGateway(gatewayInput)).toMatchObject({
      ok: false,
      error: { code: "PRIORITY_CONFLICT" },
    });
  });

  it("保存：空路由被 schema 拒绝", async () => {
    expect(await adminSaveEmailGateway({ timezone: "UTC", routes: [] })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
  });
});
