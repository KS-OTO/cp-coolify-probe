/**
 * Second-factor methods a user can complete the challenge with.
 *
 * `totp` and `otp` come from the server's `twoFactorMethods` list. Backup
 * codes are always available when the server has them enabled, so they are
 * never part of that list.
 *
 * @remarks `readTwoFactorMethods` 的**回退值**不再等于该全集：服务端未启用
 * email-otp 时回退全集会让挑战页渲染死通道（A-33），回退口径见
 * `SERVER_ENABLED_TWO_FACTOR_METHODS`。
 */
export type TwoFactorMethod = "totp" | "otp";

/** 本 UI 可渲染的挑战方式全集（仅用于把服务端响应收窄到已知方法名）。 */
const TWO_FACTOR_METHODS: TwoFactorMethod[] = ["totp", "otp"];

/**
 * 服务端本轮启用的第二因子（A-33 唯一回退值）。
 *
 * @remarks `otp`（邮件验证码）需要服务端 `twoFactor({ otpOptions })` 才能真正投递；
 * 本轮功能矩阵裁定不引入 email-otp（00-summary §9.1-5），因此「服务端未声明 /
 * sessionStorage 丢失 / 直连挑战页」都必须回退到本常量——否则挑战页会渲染
 * 「邮件验证码 + 发送」按钮而点击必失败（00-summary A-33 / 01-product P1-08）。
 * 备份码不属于该列表：它由服务端 `backupCodes` 独立控制，官方始终可用。
 */
export const SERVER_ENABLED_TWO_FACTOR_METHODS: readonly TwoFactorMethod[] = ["totp"];

/** Auth plugin id used by Better Auth UI's two-factor integration. */
export const TWO_FACTOR_PLUGIN_ID = "twoFactor";

/**
 * `sessionStorage` key holding the methods reported by the sign-in response.
 *
 * Only the non-sensitive method names are stored, never a code, token, or the
 * two-factor cookie, which stays HTTP-only.
 */
export const TWO_FACTOR_METHODS_STORAGE_KEY = "better-auth-ui.two-factor-methods";

type TwoFactorRedirect = {
  twoFactorRedirect: true;
  twoFactorMethods?: unknown;
};

/** Detect the redirect payload Better Auth returns before a second factor. */
export function isTwoFactorRedirect(data: unknown): data is TwoFactorRedirect {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
  );
}

/** Narrow arbitrary method names to the challenge views this UI supports. */
export function parseTwoFactorMethods(methods?: unknown): TwoFactorMethod[] {
  if (!Array.isArray(methods)) return [];

  return TWO_FACTOR_METHODS.filter((method) => methods.includes(method));
}

/** Persist the enabled method names without blocking sign-in on storage errors. */
export function storeTwoFactorMethods(methods?: unknown) {
  if (typeof sessionStorage === "undefined") return;

  try {
    sessionStorage.setItem(
      TWO_FACTOR_METHODS_STORAGE_KEY,
      JSON.stringify(parseTwoFactorMethods(methods)),
    );
  } catch {
    // The challenge falls back to every method when storage is unavailable.
  }
}

/**
 * 读取本次挑战可用方法，并按**服务端启用方法**收敛。
 *
 * 决策顺序（A-33）：
 * 1. `enabledMethods` 由 provider 注入（`AuthCapabilities.twoFactorMethods`，服务端唯一事实）；
 *    未注入时按 `SERVER_ENABLED_TWO_FACTOR_METHODS`（本轮 = 仅 TOTP）处理；
 * 2. sessionStorage 里的方法（登录响应 `twoFactorMethods`）与启用方法取交集；
 * 3. 无存储 / 存储不可用 → 回退启用方法本身；交集为空但登录响应已告知
 *    可完成方法 → 跟随已告知方法（OTP-only 用户不能被迫走无 TOTP secret 的通道）。
 *
 * @param enabledMethods - 服务端启用的第二因子（provider 注入；空数组按未注入处理）
 * @returns 挑战页可渲染的方法（至少一个）
 */
export function readTwoFactorMethods(
  enabledMethods?: readonly TwoFactorMethod[],
): TwoFactorMethod[] {
  const enabled = enabledMethods?.length
    ? [...enabledMethods]
    : [...SERVER_ENABLED_TWO_FACTOR_METHODS];

  if (typeof sessionStorage === "undefined") return enabled;

  try {
    const stored = sessionStorage.getItem(TWO_FACTOR_METHODS_STORAGE_KEY);
    if (!stored) return enabled;

    const storedMethods = parseTwoFactorMethods(JSON.parse(stored));
    const storedSet = new Set(storedMethods);
    const allowed = enabled.filter((method) => storedSet.has(method));
    if (allowed.length) return allowed;
    // 服务端已明确告知本次可用方法时，以「已告知方法 ∩ 可渲染集合」为准；
    // 不能回退 enabled（OTP-only 用户会被渲染成无 TOTP secret 的死通道）。
    return storedMethods.length ? storedMethods : enabled;
  } catch {
    return enabled;
  }
}

/** 登录响应记录的方法（未经服务端能力收敛；用于判断备份码是否可能可用）。 */
export function readStoredTwoFactorMethods(): TwoFactorMethod[] {
  if (typeof sessionStorage === "undefined") return [];
  try {
    const stored = sessionStorage.getItem(TWO_FACTOR_METHODS_STORAGE_KEY);
    return stored ? parseTwoFactorMethods(JSON.parse(stored)) : [];
  } catch {
    return [];
  }
}

/** Clear stored method hints after the challenge finishes or is abandoned. */
export function clearTwoFactorMethods() {
  if (typeof sessionStorage === "undefined") return;

  try {
    sessionStorage.removeItem(TWO_FACTOR_METHODS_STORAGE_KEY);
  } catch {
    // Stale method hints are harmless and must not block navigation.
  }
}
