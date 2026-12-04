/**
 * username 策略单一事实源（服务端插件选项 + 客户端字段约束）
 *
 * better-auth 官方 `username()` 插件本身已带默认值（3–30 字符、
 * `^[a-zA-Z0-9_.]+$`），但默认值只存在于服务端；UI（`@better-auth-ui`
 * username 模块）与自研校验若各自硬编码就会出现「前端允许、后端拒绝」的
 * 假能力。本模块把长度/字符集/归一化后的形态收敛到一处：
 *
 * - 服务端：`username(buildUsernameServerOptions())`（装配位置见
 *   `src/lib/auth/plugins.ts`，由主代理接线）
 * - 客户端：`UsernameField` 的 `minLength`/`maxLength` 直接读这里的常量
 *
 * @remarks
 * - 长度上限取 32（而非官方默认 30）：与 `users.username` 列口径一致，
 *   给国际用户名留余量；`username()` 与 UI 插件必须传同一组常量。
 * - 校验发生在**归一化前**（插件默认 `validationOrder: "pre-normalization"`），
 *   故字符集必须同时接受大小写；落库仍由插件默认小写归一。
 */
import type { UsernameOptions } from "better-auth/plugins/username";

/** 用户名最小长度（服务端插件与 UI 字段共用） */
export const USERNAME_MIN_LENGTH = 3;

/** 用户名最大长度（服务端插件与 UI 字段共用） */
export const USERNAME_MAX_LENGTH = 32;

/**
 * 归一化前允许的字符集：字母、数字、下划线、点号。
 *
 * @remarks 与 better-auth 默认 `defaultUsernameValidator` 同字符类，避免
 * 「服务端默认允许而本项目自定义校验拒绝」的兼容性倒退；连字符/空格一律拒绝
 * （username 可能出现在 URL/审计日志，保持 URL-safe）。
 */
export const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;

/**
 * 判定用户名是否满足本项目的长度与字符集要求。
 *
 * @param value - 归一化前的原始输入（大小写敏感无效，字符集内含大写）
 * @returns 合法返回 true
 */
export function isValidUsername(value: string): boolean {
  const length = value.length;
  return (
    length >= USERNAME_MIN_LENGTH && length <= USERNAME_MAX_LENGTH && USERNAME_PATTERN.test(value)
  );
}

/**
 * 构建 better-auth 服务端 `username()` 插件选项。
 *
 * @returns 与 UI 层同口径的 `UsernameOptions`（长度 + 校验器）
 */
export function buildUsernameServerOptions(): UsernameOptions {
  return {
    minUsernameLength: USERNAME_MIN_LENGTH,
    maxUsernameLength: USERNAME_MAX_LENGTH,
    usernameValidator: isValidUsername,
  };
}
