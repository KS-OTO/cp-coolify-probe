/**
 * Captcha 配置（管理端可配；服务端单一读取入口）。
 *
 * 存储：`system_settings` 键值表（复用现有配置面），密钥字段以
 * `EMAIL_CREDENTIALS_KEY` 派生的 AES-256-GCM 加密（context=`captcha:secret`），
 * 明文永不回传管理端。
 *
 * 官方插件（better-auth `captcha`）的选项在 auth 实例创建时固化，因此：
 * - auth 实例构建时读取本模块（`loadCaptchaSettings`）；
 * - 管理端保存后调用 `invalidateAuthInstanceCache()` 重建实例（无需重启进程）。
 *
 * @remarks 本模块 `server-only`；纯设置解析部分可单测。
 */
import "server-only";
import { asEnum } from "@/db/rows";
import { asRecord } from "@/lib/json";

import {
  CAPTCHA_ENDPOINT_OPTIONS,
  CAPTCHA_PROVIDERS,
  CAPTCHA_SETTING_KEYS,
  DEFAULT_CAPTCHA_ENDPOINTS,
  type CaptchaEndpoint,
  type CaptchaProvider,
} from "./captcha-config";

export {
  CAPTCHA_SETTING_KEYS,
  DEFAULT_CAPTCHA_ENDPOINTS,
  type CaptchaEndpoint,
} from "./captcha-config";

/** 服务端可消费的 captcha 配置 */
export interface CaptchaSettings {
  enabled: boolean;
  /** 供应商（管理端写入；服务端按此值装配，当前仅 Cloudflare Turnstile） */
  provider: CaptchaProvider;
  /** Cloudflare Turnstile site key（公开，渲染到前端） */
  siteKey: string;
  /** secrets（仅服务端；解密失败/缺失为空串） */
  secretKey: string;
  endpoints: CaptchaEndpoint[];
}

/** 关闭态默认（配置缺失/解析失败/解密失败） */
export const DISABLED_CAPTCHA_SETTINGS: CaptchaSettings = {
  enabled: false,
  provider: CAPTCHA_PROVIDERS[0],
  siteKey: "",
  secretKey: "",
  endpoints: [...DEFAULT_CAPTCHA_ENDPOINTS],
};

/** 缓存槽（60s TTL；管理端保存后显式失效） */
interface CaptchaCacheSlot {
  config: CaptchaSettings;
  expiresAt: number;
}
const CACHE_TTL_MS = 60_000;

/**
 * 配置指纹：判定本进程 auth 实例固化的 captcha 选项是否已过期。
 *
 * @remarks 审计 F8：实例级配置在 `betterAuth()` 构建时固化，而
 * `invalidateAuthInstanceCache()` 只作用于处理管理端保存的那个进程。
 * 多副本/多进程部署下，其余进程必须能自行发现漂移，否则会长期处在
 * 「设置已启用、本进程未注册插件」的不一致态（校验与 UI 各说各话）。
 * 指纹不含密钥明文（仅长度 + 32 位滚动哈希），避免 secret 进入全局状态转储。
 *
 * @param settings - 当前设置面
 * @returns 稳定指纹字符串
 */
export function captchaSettingsFingerprint(settings: CaptchaSettings): string {
  let secretHash = 0;
  for (let index = 0; index < settings.secretKey.length; index += 1) {
    secretHash = (secretHash * 31 + settings.secretKey.charCodeAt(index)) | 0;
  }
  return [
    settings.enabled ? "1" : "0",
    settings.provider,
    settings.siteKey,
    `${settings.secretKey.length}:${secretHash}`,
    settings.endpoints.join("|"),
  ].join("\n");
}

/** 失效缓存（管理端保存/测试注入） */
export function invalidateCaptchaSettingsCache(): void {
  const slot = asRecord<Record<string, CaptchaCacheSlot | undefined>>(globalThis);
  delete slot.__authCaptchaSettings;
}

/** 解析端点 JSON（白名单过滤；空/非法回退默认值） */
export function parseCaptchaEndpoints(raw: string | null | undefined): CaptchaEndpoint[] {
  if (!raw) return [...DEFAULT_CAPTCHA_ENDPOINTS];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_CAPTCHA_ENDPOINTS];
    const allowed = new Set<string>(CAPTCHA_ENDPOINT_OPTIONS);
    const list = parsed.filter(
      (item): item is CaptchaEndpoint => typeof item === "string" && allowed.has(item),
    );
    if (list.length < parsed.length) {
      // 静默丢弃会让管理员以为端点已生效（审计 F12）：记录一次可观测告警
      console.warn("[auth:captcha] 端点配置含未知项，已忽略", {
        stored: parsed.length,
        accepted: list.length,
      });
    }
    return list.length > 0 ? list : [...DEFAULT_CAPTCHA_ENDPOINTS];
  } catch {
    return [...DEFAULT_CAPTCHA_ENDPOINTS];
  }
}

/**
 * 由键值表构造配置（纯函数，便于单测）。
 *
 * @param record - system_settings 平铺键值
 * @param decryptSecret - 解密回调（测试可注入；失败应返回空串）
 */
export async function resolveCaptchaSettings(
  record: Record<string, string>,
  decryptSecret: (payload: string) => Promise<string>,
): Promise<CaptchaSettings> {
  const enabled = record[CAPTCHA_SETTING_KEYS.enabled] === "true";
  const siteKey = (record[CAPTCHA_SETTING_KEYS.siteKey] ?? "").trim();
  const encrypted = record[CAPTCHA_SETTING_KEYS.secretEncrypted] ?? "";
  let secretKey = "";
  if (encrypted) {
    try {
      secretKey = await decryptSecret(encrypted);
    } catch {
      secretKey = ""; // 密钥轮换/损坏 → 视为未配置（fail-closed 不注册插件）
    }
  }
  const storedProvider = record[CAPTCHA_SETTING_KEYS.provider];
  const provider: CaptchaProvider = (CAPTCHA_PROVIDERS as readonly string[]).includes(
    storedProvider ?? "",
  )
    ? asEnum(storedProvider ?? "", CAPTCHA_PROVIDERS, CAPTCHA_PROVIDERS[0])
    : CAPTCHA_PROVIDERS[0];
  return {
    enabled,
    provider,
    siteKey,
    secretKey,
    endpoints: parseCaptchaEndpoints(record[CAPTCHA_SETTING_KEYS.endpoints]),
  };
}

/**
 * 读取当前 captcha 配置（60s TTL 缓存；DB 不可达返回关闭态）。
 *
 * @returns 服务端配置（永不抛错）
 */
export async function loadCaptchaSettings(): Promise<CaptchaSettings> {
  const slot = asRecord<Record<string, CaptchaCacheSlot | undefined>>(globalThis);
  const now = Date.now();
  const cached = slot.__authCaptchaSettings;
  if (cached && cached.expiresAt > now) return cached.config;

  try {
    const { getAllSettings } = await import("@/data/system-settings");
    const record = await getAllSettings();
    const config = await resolveCaptchaSettings(record, async (payload) => {
      const { decryptEmailSecret } = await import("@/lib/email/crypto");
      return decryptEmailSecret(payload, "captcha:secret");
    });
    slot.__authCaptchaSettings = { config, expiresAt: now + CACHE_TTL_MS };
    return config;
  } catch (error) {
    // stale-while-error：已有成功快照时绝不让一次 DB 抖动把「已强制」翻成「未强制」；
    // 无快照则返回关闭态但**不缓存失败**，下次请求继续重试。
    console.warn("[auth:captcha] 配置读取失败", { message: String(error) });
    return cached?.config ?? DISABLED_CAPTCHA_SETTINGS;
  }
}
