/**
 * 设备域运行时（进程级单例：设备令牌服务 + drizzle 会话存储）。
 *
 * `DeviceTokenService` 内含 60s LRU，跨请求复用才有意义；DB 连接惰性获取
 * （与 rule-data runtime 同口径，测试可 mock `@/data/device-sessions`）。
 */
import { asRecord } from "@/lib/json";
import { DeviceTokenService } from "@/server/auth/device-token";

/** 设备域运行时视图 */
export interface DevicesRuntime {
  /** 设备令牌签发/校验/吊销 */
  tokenService: DeviceTokenService;
}

const globalForDevices = asRecord<{ __devicesRuntime?: DevicesRuntime }>(globalThis);

/**
 * 取（惰性构建）设备域运行时。
 *
 * @returns 进程级单例
 */
export async function getDevicesRuntime(): Promise<DevicesRuntime> {
  const existing = globalForDevices.__devicesRuntime;
  if (existing !== undefined) return existing;

  // 动态导入是必要的：`@/data/device-sessions` 静态引入 `@/db`，而 `@/db`
  // 在模块顶层校验 DATABASE_URL——OpenAPI 规格生成与不触库的单测都不该为此失败。
  const { createDrizzleDeviceSessionStore } = await import("@/data/device-sessions");
  const runtime: DevicesRuntime = {
    tokenService: new DeviceTokenService(createDrizzleDeviceSessionStore()),
  };
  globalForDevices.__devicesRuntime = runtime;
  return runtime;
}
