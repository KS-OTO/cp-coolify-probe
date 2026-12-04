/**
 * 对象存储底层错误 → 可执行中文提示（issue #179 线上排障）。
 *
 * 只做模式识别，不发起网络请求；未命中返回 null，由调用方沿用既有模糊文案。
 * 真实错误仍进服务端日志，本函数输出不含密钥/请求头等敏感信息。
 */

/** 底层错误模式与对应提示（顺序即优先级） */
const HINTS: ReadonlyArray<{ pattern: RegExp; hint: string }> = [
  {
    // 阿里云 OSS：桶开启了「阻止公共访问」或 RAM 策略禁止对象 ACL
    pattern: /put public object acl is not allowed|public[- ]read.*not allowed/i,
    hint:
      "对象存储拒绝公开读 ACL：请在桶控制台关闭「阻止公共访问」并允许公共读，" +
      "或改用可公开访问的 CDN/支持公开读的对象存储",
  },
  {
    pattern: /signaturedoesnotmatch|invalidaccesskeyid|accessdenied|invalidaccesskey/i,
    hint: "对象存储鉴权失败：请检查 AccessKey ID / SecretKey 与桶读写权限",
  },
  {
    pattern: /nosuchbucket|bucket.*not found/i,
    hint: "存储桶不存在：请检查桶名与地域是否匹配",
  },
  {
    pattern: /requesttimetooskewed/i,
    hint: "服务器与对象存储时间偏差过大：请校准服务器时间",
  },
  {
    pattern: /enotfound|eai_again|econnrefused|econnreset|fetch failed|networkerror/i,
    hint: "无法连接对象存储：请检查 Endpoint、地域与服务器网络出口",
  },
];

/**
 * 将底层对象存储错误映射为可执行提示。
 *
 * @param message - 原始错误消息（服务端日志同款）
 * @returns 中文提示；未命中返回 null
 */
export function describeStorageFailure(message: string): string | null {
  return HINTS.find((entry) => entry.pattern.test(message))?.hint ?? null;
}
