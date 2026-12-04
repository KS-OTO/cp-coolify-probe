/**
 * 设备域 runtime 单测（P1-04）：进程级单例复用 + 令牌服务接线。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const fakeStore = {
  findByTokenHash: async () => null,
  insert: async () => {},
  touch: async () => {},
  revoke: async () => {},
};
const mockCreateStore = mock(() => fakeStore);

mock.module("@/data/device-sessions", () => ({
  createDrizzleDeviceSessionStore: mockCreateStore,
}));

const { getDevicesRuntime } = await import("./runtime");
const { DeviceTokenService } = await import("@/server/auth/device-token");

const runtimeRegistry = globalThis as unknown as { __devicesRuntime?: unknown };

beforeEach(() => {
  delete runtimeRegistry.__devicesRuntime;
  mockCreateStore.mockClear();
});

describe("getDevicesRuntime", () => {
  it("首次构建 tokenService 并绑定 drizzle 会话存储", async () => {
    const runtime = await getDevicesRuntime();
    expect(runtime.tokenService).toBeInstanceOf(DeviceTokenService);
    expect(mockCreateStore).toHaveBeenCalledTimes(1);
  });

  it("同进程重复调用返回同一实例（60s LRU 才有效）", async () => {
    const first = await getDevicesRuntime();
    const second = await getDevicesRuntime();
    expect(second).toBe(first);
    expect(mockCreateStore).toHaveBeenCalledTimes(1);
  });
});
