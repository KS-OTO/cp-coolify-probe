/**
 * 设备时钟偏差判定（契约 C-21；裁定见 APP `02_设备与邀请.md` §3.10/`:307`）。
 *
 * 心跳带 `X-Client-Timestamp`（RFC 3339 UTC）：**任何偏差都回 200**，只在响应里回传
 * `clockSkewSeconds` 供端侧校准——APP 明确「不返回 EC-36，避免静默丢弃」。
 * `EC-36 CLOCK-SKEW` 仍留在错误目录供 v1.2 语义与其它产品复用，App 面不使用。
 *
 * 端上「调快 6 分钟」是高频客服场景（见 `docs/audit/review-pm.md` §六 用户 10），
 * 因此判定必须可测且语义单一：正数 = 服务端时间比本机快（本机慢）。
 *
 * @remarks 零外部依赖，`bun test` 可直接运行。
 */

/** 允许的偏差上限（毫秒；超过只做观测打点，不拒绝请求） */
export const MAX_CLOCK_SKEW_MS = 300_000;

/** 偏差判定结果 */
export interface ClockSkewResult {
  /** 是否在容忍范围内（仅供观测/打点，**不用于拒绝请求**） */
  ok: boolean;
  /** 服务端时间减本机时间（秒；正数 = 本机偏慢，与 APP `clockSkewSeconds` 同向） */
  skewSeconds: number;
}

/**
 * 计算客户端时间戳偏差。
 *
 * @param clientTimestamp - 客户端时间戳（毫秒）
 * @param now - 服务端当前时间（毫秒，注入便于测试）
 * @returns 偏差结果（`skewSeconds` 按 APP 口径取「服务端 − 本机」）
 */
export function checkClockSkew(clientTimestamp: number, now: number = Date.now()): ClockSkewResult {
  const delta = now - clientTimestamp;
  return {
    ok: Math.abs(delta) <= MAX_CLOCK_SKEW_MS,
    // 四舍五入到秒：端侧只用它做「请校准时间」的提示
    skewSeconds: Math.round(delta / 1000),
  };
}

/**
 * 解析 `X-Client-Timestamp`（接受毫秒整数或 RFC 3339）。
 *
 * @param raw - 头值
 * @returns 毫秒时间戳；无法解析返回 null（调用方按 `400 EC-54` 处理）
 */
export function parseClientTimestamp(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^-?\d{1,15}$/.test(trimmed)) {
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}
