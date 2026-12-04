/**
 * RUM（腾讯云前端性能监控 aegis-web-sdk）客户端协调器。
 *
 * 职责：在 aegis 实例未就绪时暂存业务态（如登录用户），实例挂载后立即
 * 应用——解决「登录早于 SDK 异步初始化」的时序竞争（issue #91 G1）。
 */

/** aegis 实例最小消费接口（仅声明本项目用到的方法，运行时由 SDK 提供） */
export interface AegisLike {
  /** 动态更新实例配置（官方实例方法 setConfig，见文档 87190） */
  setConfig: (config: { uin?: string }) => void;
}

let instance: AegisLike | null = null;
let pendingUin: string | null = null;

/**
 * 挂载 aegis 实例（AegisProvider 初始化成功后调用）。
 *
 * 若挂载前已有暂存的业务态（如先登录后初始化），立即应用。
 *
 * @param next - aegis 实例（最小接口视图）
 */
export function attachAegis(next: AegisLike): void {
  instance = next;
  if (pendingUin !== null) {
    next.setConfig({ uin: pendingUin });
  }
}

/**
 * 绑定/解绑业务用户（RUM uid）。
 *
 * 传入用户 ID 后上报的日志可按 uid 检索（issue #91：按用户定位故障）；
 * 登出传 null 清空。仅上报用户 ID，不上报邮箱/用户名（PII 最小化）。
 *
 * @param userId - better-auth 用户 ID；登出传 null
 */
export function setRumUser(userId: string | null): void {
  pendingUin = userId;
  if (instance) {
    instance.setConfig({ uin: userId ?? "" });
  }
}

/**
 * 测试专用：重置模块单例状态（仅测试可调用）。
 */
export function __resetRumForTests(): void {
  instance = null;
  pendingUin = null;
}

/**
 * 解析 RUM 上报环境（issue #91 G2）。
 *
 * 白名单（官方 Aegis.environment 枚举）：production/development/gray/pre/daily。
 * 显式 `NEXT_PUBLIC_TENCENT_RUM_ENV` 优先；未配置时按 NODE_ENV 映射；
 * 非法值回退 production 并在开发环境告警。
 *
 * @param raw - NEXT_PUBLIC_TENCENT_RUM_ENV 原始值（可空）
 * @param nodeEnv - NODE_ENV（production/development/test）
 * @param warn - 告警函数（默认 console.warn，测试注入）
 * @returns 合法环境枚举值
 */
export function resolveRumEnv(
  raw: string | undefined,
  nodeEnv: string,
  warn: (message: string) => void = (message) => console.warn(message),
): string {
  const validEnvs = ["production", "development", "gray", "pre", "daily"];
  if (raw && validEnvs.includes(raw)) return raw;
  if (raw) {
    warn(`[rum] NEXT_PUBLIC_TENCENT_RUM_ENV 非法值「${raw}」，回退 production`);
    return "production";
  }
  const mapped = nodeEnv === "development" ? "development" : "production";
  if (mapped === "development") {
    warn("[rum] 未配置 NEXT_PUBLIC_TENCENT_RUM_ENV，NODE_ENV=development 映射为 development");
  }
  return mapped;
}
