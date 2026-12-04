/**
 * username 登录名 UI 插件（官方 `@better-auth-ui` username 模块的项目包装）
 *
 * @remarks
 * 官方 username 模块（`@better-auth-ui/core/plugins/username`）负责：
 * 注册页的 `username` / `displayUsername` 附加字段、`isUsernameAvailable`
 * 查重与 `signIn.username` 登录通道。本包装件在官方基础上做四件事：
 *
 * 1. **长度/字符集与服务端同源**——`USERNAME_MIN_LENGTH` / `USERNAME_MAX_LENGTH`
 *    取自 `@/lib/auth/username-policy`，与 `username(buildUsernameServerOptions())`
 *    使用同一组常量，杜绝「前端放宽、后端拒绝」；
 * 2. **`username` 字段渲染器**——挂上 `UsernameField`（含可用性校验、长度提示）；
 * 3. **登录视图**——`views.auth.signIn` 换成 `SignInUsername`（支持「用户名或邮箱」
 *    单输入框），这是官方 username 模块的设计契约（否则用户名用户无法登录）；
 * 4. **三语文案**——`zh-CN` / `zh-HK` 覆盖本模块 7 个键，`en` 回退官方英文。
 *
 * 服务端对应插件为 better-auth 原生 `username()`（装配片段见报告，
 * `src/lib/auth/plugins.ts` 由主代理统一接线；客户端需同时注册
 * `usernameClient()`，否则查重/登录端点无类型且 404）。
 */
import { createAuthPlugin } from "@better-auth-ui/core";
import type { AdditionalField, AuthPluginLocalizationResolver } from "@better-auth-ui/core";
import {
  usernamePlugin as coreUsernamePlugin,
  type UsernameLocalization,
  type UsernamePluginOptions,
} from "@better-auth-ui/core/plugins/username";

import { SignInUsername } from "@/components/auth/username/sign-in-username";
import { UsernameField } from "@/components/auth/username/username-field";
import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "@/lib/auth/username-policy";
import { contractInput } from "@/lib/contract/input";

/** 简体中文文案（官方 7 键全覆盖） */
const zhCNUsernameLocalization = {
  username: "用户名",
  usernamePlaceholder: "用户名",
  usernameOrEmailPlaceholder: "用户名或邮箱",
  usernameAvailable: "用户名可用",
  usernameTaken: "用户名已被占用，请换一个",
  displayUsername: "显示用户名",
  displayUsernamePlaceholder: "显示用户名",
} satisfies UsernameLocalization;

/** 繁体中文文案（仅在字形/用词与简体不同处覆盖） */
const zhHKUsernameLocalization: UsernameLocalization = {
  ...zhCNUsernameLocalization,
  username: "用戶名",
  usernamePlaceholder: "用戶名",
  usernameOrEmailPlaceholder: "用戶名或郵箱",
  usernameAvailable: "用戶名可用",
  usernameTaken: "用戶名已被佔用，請換一個",
  displayUsername: "顯示用戶名",
  displayUsernamePlaceholder: "顯示用戶名",
};

/**
 * 按 locale 返回 username 模块文案（`en` 返回 undefined ⇒ 官方英文默认）。
 *
 * @param locale - 应用 locale（zh-CN / zh-HK / en）
 * @returns 官方 `UsernameLocalization` 的局部覆盖
 */
export function getUsernamePluginLocalization(
  locale: string,
): Partial<UsernameLocalization> | undefined {
  switch (locale) {
    case "zh-CN":
      return zhCNUsernameLocalization;
    case "zh-HK":
      return zhHKUsernameLocalization;
    default:
      return undefined;
  }
}

/** 包装件入参（官方选项 + 当前 locale + 是否强制填写） */
export interface UsernameUiPluginOptions extends Omit<
  UsernamePluginOptions,
  "localization" | "minUsernameLength" | "maxUsernameLength"
> {
  /** 当前应用 locale（决定注入的中文文案；en 使用官方默认） */
  locale: string;
  /**
   * 注册时用户名是否必填。
   *
   * @remarks 默认 `false`（可选）：注册方式由服务端 `registration_identifier`
   * 设置决定，客户端当前读不到该设置；在拿到服务端事实前，用户名按「可选」
   * 呈现——邮箱仍必填（`sign-up/email` 通道不变），用户名留空则不写入，
   * 用户可在个人资料补填。产品确认「用户名即注册标识」后改为 `true` 即可
   * 恢复官方默认（必填）。
   */
  requireUsername?: boolean;
}

/**
 * 本插件对 `additionalFields` 的统一改写（首轮构造与文案重算共用）。
 *
 * @remarks 入参一律收窄为 `AdditionalField[]`：官方工厂的推导类型把
 * `displayUsername` 的 `required` 标成 `required?: undefined`，
 * `exactOptionalPropertyTypes` 下与 `AdditionalField` 不兼容（运行时对象只是
 * 省略该键），故在边界处统一转型一次。
 */
function applyUsernameFields(
  fields: readonly AdditionalField[],
  requireUsername: boolean,
): AdditionalField[] {
  return fields.map((field) =>
    field.name === "username"
      ? { ...field, required: requireUsername, render: UsernameField }
      : field,
  );
}

/**
 * 构建 username UI 插件实例。
 *
 * @param options - locale / 是否必填 / 可用性校验开关 / 显示名字段开关
 * @returns `auth-data-provider` 的 `plugins` 数组项
 */
export const usernamePlugin = createAuthPlugin("username", (options: UsernameUiPluginOptions) => {
  const localization = getUsernamePluginLocalization(options.locale);
  const requireUsername = options.requireUsername ?? false;

  const core = coreUsernamePlugin({
    // 官方默认 false：注册页/资料页不做即时查重。本项目开启（服务端端点随
    // username() 插件注册，缺失时 UI 会在请求 404 处降级为不显示指示器）。
    isUsernameAvailable: options.isUsernameAvailable ?? true,
    minUsernameLength: USERNAME_MIN_LENGTH,
    maxUsernameLength: USERNAME_MAX_LENGTH,
    ...(options.displayUsername ? { displayUsername: true } : {}),
    ...(options.usernamePrefix ? { usernamePrefix: options.usernamePrefix } : {}),
    ...(localization ? { localization } : {}),
  });

  return {
    ...core,
    additionalFields: applyUsernameFields(
      contractInput<readonly AdditionalField[]>(core.additionalFields ?? []),
      requireUsername,
    ),
    // 官方解析器会重算 additionalFields（含本地化 label），必须同步保留 render/required，
    // 否则文案解析后用户名输入框会退回默认渲染。
    _localizationResolver: ((plugin, context) => {
      const resolved = core._localizationResolver?.(plugin, context) ?? plugin;
      return {
        ...resolved,
        additionalFields: applyUsernameFields(
          contractInput<readonly AdditionalField[]>(resolved.additionalFields ?? []),
          requireUsername,
        ),
      };
    }) satisfies AuthPluginLocalizationResolver,
    views: { auth: { signIn: SignInUsername } },
  };
});
