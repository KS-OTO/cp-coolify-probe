/**
 * 管理员测试邮件额度占位测试：未接入网关、正常预留、额度耗尽。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const getGatewayRouteForProvider = mock();
mock.module("@/data/email-gateway", () => ({ getGatewayRouteForProvider }));

const reserveGatewayQuota = mock();
const confirmGatewayQuota = mock();
const releaseGatewayQuota = mock();
mock.module("@/data/email-gateway-usage", () => ({
  reserveGatewayQuota,
  confirmGatewayQuota,
  releaseGatewayQuota,
}));

const formatGatewayUsageDate = mock(() => "2026-12-03");
mock.module("@/lib/email/gateway-time", () => ({ formatGatewayUsageDate }));

const { reserveTestQuota } = await import("./test-quota");

beforeEach(() => {
  getGatewayRouteForProvider.mockReset();
  reserveGatewayQuota.mockReset();
  confirmGatewayQuota.mockReset();
  releaseGatewayQuota.mockReset();
});

describe("reserveTestQuota", () => {
  it("账号未接入网关时返回 no-op 句柄", async () => {
    getGatewayRouteForProvider.mockResolvedValueOnce(null);
    const quota = await reserveTestQuota("p1");
    expect(quota).not.toBeNull();
    await quota?.confirm();
    await quota?.release();
    expect(reserveGatewayQuota).not.toHaveBeenCalled();
  });

  it("接入网关时预留并代理确认/释放", async () => {
    getGatewayRouteForProvider.mockResolvedValueOnce({
      gatewayId: "default",
      providerId: "p1",
      timezone: "Asia/Shanghai",
      dailyLimit: 300,
    });
    reserveGatewayQuota.mockResolvedValueOnce("r1");
    const quota = await reserveTestQuota("p1");
    expect(reserveGatewayQuota).toHaveBeenCalledWith({
      gatewayId: "default",
      providerId: "p1",
      usageDate: "2026-12-03",
      dailyLimit: 300,
    });
    await quota?.confirm();
    expect(confirmGatewayQuota).toHaveBeenCalledWith("r1");
    await quota?.release();
    expect(releaseGatewayQuota).toHaveBeenCalledWith("r1");
  });

  it("额度耗尽返回 null", async () => {
    getGatewayRouteForProvider.mockResolvedValueOnce({
      gatewayId: "default",
      providerId: "p1",
      timezone: "UTC",
      dailyLimit: 10,
    });
    reserveGatewayQuota.mockResolvedValueOnce(null);
    expect(await reserveTestQuota("p1")).toBeNull();
  });
});
