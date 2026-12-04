/**
 * P1-03 验收矩阵（`tasks/plan.md:53`，C-11 / C-15 / AP-29）。
 *
 * 只走真实链路：`resolvePrincipal` 抛出的失败 → `principalAuthResponse` 生成
 * 最终 HTTP 响应（状态 / 机器码 / `data.hint` / 逐字节一致性），不 mock 契约层。
 */
import { describe, expect, it } from "bun:test";

import type { Envelope, EnvelopeContext } from "@/lib/contract/envelope";
import { PrincipalAuthError, resolvePrincipal, type AppDeviceResolution } from "@/server/auth/principal";
import { principalAuthResponse } from "@/server/interceptors/envelope";

const CONTEXT: EnvelopeContext = {
  requestId: "0192f0c4-6d1a-7c3e-9b2f-1a2b3c4d5e6f",
  traceId: "b".repeat(32),
  serverTime: new Date("2026-11-20T00:00:00.000Z"),
};

const HEADERS = new Headers({ authorization: "Bearer opaque", "x-device-id": "dev-1" });

/** 设备通道解析端口（`null` = 无凭证；抛 `device-not-found` = 令牌查无/已移除） */
type DevicePort = (headers: Headers) => Promise<AppDeviceResolution | null>;

/**
 * 跑一次真实链路：设备端口结果 → 统一信封响应。
 *
 * @param port - 设备解析端口
 * @returns 失败响应（成功解析视为验收失败）
 */
async function failWithPort(port: DevicePort): Promise<Response> {
  try {
    await resolvePrincipal(HEADERS, "app-device", { appDevice: port });
  } catch (error) {
    if (error instanceof PrincipalAuthError) return principalAuthResponse(error, CONTEXT);
    throw error;
  }
  throw new Error("预期认证失败，但解析成功");
}

/**
 * 同 {@link failWithPort}，端口固定返回给定台账形状（`null` = 无凭证）。
 *
 * @param resolution - 台账查表结果
 * @returns 失败响应
 */
function failWith(resolution: AppDeviceResolution | null): Promise<Response> {
  return failWithPort(async () => resolution);
}

/**
 * 读取错误信封的 `data.hint`（未给出时 `undefined`）。
 *
 * @param envelope - 统一信封
 * @returns `hint` 字符串或 `undefined`
 */
function errorHint(envelope: Envelope): string | undefined {
  const { data } = envelope;
  if (data === null || typeof data !== "object" || !("hint" in data)) return undefined;
  return typeof data.hint === "string" ? data.hint : undefined;
}

const ACTIVE: AppDeviceResolution = {
  deviceId: "dev-1",
  accountId: "acc-1",
  consentEpoch: 1,
  status: "active",
};

describe("P1-03 验收矩阵：设备通道失败语义", () => {
  it("无凭证 → 401 EC-04（data.hint 为空，客户端按「无 hint 则清令牌回登录」处理）", async () => {
    const response = await failWith(null);
    expect(response.status).toBe(401);
    const envelope = (await response.json()) as Envelope;
    expect(envelope.code).toBe("EC-04");
    expect(envelope.data).toBeNull();
  });

  it('suspended → 401 EC-04 且 data.hint === "deviceState"（AP-29 / 02 册 :291）', async () => {
    const response = await failWith({ ...ACTIVE, status: "suspended" });
    expect(response.status).toBe(401);
    const envelope = (await response.json()) as Envelope;
    expect(envelope.code).toBe("EC-04");
    expect(errorHint(envelope)).toBe("deviceState");
  });

  it("已移除与查无此令牌：均 404 EC-30 且响应体逐字节一致（C-15 不泄漏台账状态）", async () => {
    const unknownToken = (): Promise<AppDeviceResolution | null> =>
      Promise.reject(new PrincipalAuthError("device-not-found"));
    const removedToken = (): Promise<AppDeviceResolution | null> =>
      Promise.reject(new PrincipalAuthError("device-not-found"));
    const removed = await failWithPort(removedToken);
    const unknown = await failWithPort(unknownToken);
    expect(removed.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await removed.text()).toBe(await unknown.text());
  });

  it("查表超时 → 401 EC-04 + Retry-After（慢台账不挂起读路径）", async () => {
    const error = await resolvePrincipal(
      HEADERS,
      "app-device",
      { appDevice: () => new Promise<AppDeviceResolution | null>(() => {}) },
      5,
    ).catch((caught: unknown) => caught as PrincipalAuthError);
    const response = principalAuthResponse(error, CONTEXT);
    expect(response.status).toBe(401);
    expect(response.headers.get("retry-after")).toBe("1");
    expect(((await response.json()) as Envelope).code).toBe("EC-04");
  });

  it("active 设备放行并带出 consentEpoch（C-32 写路径即时校验的数据源）", async () => {
    const principal = await resolvePrincipal(HEADERS, "app-device", { appDevice: async () => ACTIVE });
    expect(principal).toMatchObject({ strategy: "app-device", deviceId: "dev-1", consentEpoch: 1 });
  });
});

describe("P1-03 验收矩阵：账号通道", () => {
  it("缺设备令牌（账号令牌有效）→ 401 EC-04 + hint=device_required（C-11 双凭证）", async () => {
    const error = await resolvePrincipal(HEADERS, "app-account", {
      appAccount: async () => {
        throw new PrincipalAuthError("unauthenticated", { hint: "device_required" });
      },
    }).catch((caught: unknown) => caught as PrincipalAuthError);
    const response = principalAuthResponse(error, CONTEXT);
    expect(response.status).toBe(401);
    const envelope = (await response.json()) as Envelope;
    expect(envelope.code).toBe("EC-04");
    expect(errorHint(envelope)).toBe("device_required");
  });
});
