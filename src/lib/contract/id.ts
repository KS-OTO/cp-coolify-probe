/**
 * 业务标识生成与校验（契约 C-22 的标识符映射落地）。
 *
 * 口径：
 * - **ULID**（26 位 Crockford base32，前 10 位时间序）：`accountId`、`policyId` 等业务主键；
 * - **前缀 + ULID**：对外可见标识带类型前缀，便于日志检索与越权排查
 *   （`pp_` policy、`dev_` device、`inv_` invite、`pj_` pendingJoin、`sc_` community source、
 *   `sub_` subscription、`ntf_` notification、`rep_` report）；
 * - 设备令牌是**不透明串**，不走本模块（见 `#53`：随机 256-bit + `sha256` 存储）。
 *
 * @remarks
 * - Crockford base32 排除 `I/L/O/U`，大小写不敏感但**统一输出大写**；
 * - 同一毫秒内生成时随机段递增，保证同进程内单调（跨进程不保证，排序以时间位为准）；
 * - 零外部依赖，`bun test` 可直接运行。
 */

/** ULID 字符集（Crockford base32，去掉 I/L/O/U） */
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** ULID 长度 */
export const ULID_LENGTH = 26;

/** 时间戳位数（10 字符 = 48 bit 毫秒） */
const TIME_CHARS = 10;

/** 随机段位数 */
const RANDOM_CHARS = ULID_LENGTH - TIME_CHARS;

/** 对外标识前缀（值 = 期望的 id 前缀，含下划线） */
export const ID_PREFIXES = {
  /** 策略（原 ruleSet） */
  policy: "pp_",
  /** 设备 */
  device: "dev_",
  /** 邀请 */
  invite: "inv_",
  /** 待加入（pendingJoin） */
  pendingJoin: "pj_",
  /** 社区源 */
  communitySource: "sc_",
  /** 订阅关系 */
  subscription: "sub_",
  /** 支付事件（`payment_event.id`） */
  paymentEvent: "pev_",
  /** 订阅取消任务（`subscription_cancel_job.id`） */
  subscriptionCancelJob: "scj_",
  /** 通知 */
  notification: "ntf_",
  /** 举报 */
  report: "rep_",
  /** 设备 ↔ 账号关联（`device_account_links.link_id`，schema 注释同口径） */
  link: "link_",
  /** 统计同意记录（`stats_consents.consent_id`） */
  consent: "con_",
  /** 幂等键记录（`idempotency_keys.id`） */
  idempotency: "idm_",
  /** 策略应用回执（`policy_apply_records.id`） */
  applyReport: "par_",
  /** 规则条目（`rule_entries.entry_id`） */
  entry: "rle_",
  /** 统计删除任务（`stats_purge_jobs.purge_job_id`） */
  purge: "purge_",
  /** 诊断包（`diagnostic_bundles.id` / `uploadId`） */
  diagnostic: "diag_",
  /** App 反馈（`app_feedback.id`） */
  feedback: "fb_",
} as const;

/** 标识前缀类型 */
export type IdPrefixKind = keyof typeof ID_PREFIXES;

/** 同一毫秒内的递增计数（进程内单调） */
let lastRandomSuffix = 0;
/** 上一次生成的时间戳 */
let lastTime = -1;

/**
 * 生成 ULID。
 *
 * @param now - 注入时间（测试用）
 * @param random - 注入随机源（返回 0~1 的浮点；测试用）
 * @returns 26 位 ULID
 */
export function ulid(now: number = Date.now(), random: () => number = Math.random): string {
  const timePart = encodeTime(now);
  const randomPart = encodeRandom(random, now);
  return timePart + randomPart;
}

/**
 * 生成带前缀的业务标识。
 *
 * @param kind - 标识类型
 * @param now - 注入时间
 * @param random - 注入随机源
 * @returns 形如 `pp_01J...` 的标识
 */
export function prefixedId(kind: IdPrefixKind, now?: number, random?: () => number): string {
  return `${ID_PREFIXES[kind]}${ulid(now, random)}`;
}

/**
 * 校验 ULID 形态（长度 + 字符集，不校验时间是否合理）。
 *
 * @param value - 候选值
 * @returns 是否合法
 */
export function isValidUlid(value: string): boolean {
  if (value.length !== ULID_LENGTH) return false;
  for (const char of value) {
    if (!CROCKFORD.includes(char)) return false;
  }
  return true;
}

/** 判定键名是否为已登记前缀（运行期收窄） */
function isIdPrefixKind(value: string): value is IdPrefixKind {
  return Object.hasOwn(ID_PREFIXES, value);
}

/**
 * 解析带前缀的标识。
 *
 * @param value - 候选值
 * @param kind - 期望类型（可选；给出时前缀必须匹配）
 * @returns 解析结果或 null
 */
export function parsePrefixedId(
  value: string,
  kind?: IdPrefixKind,
): { kind: IdPrefixKind; ulid: string } | null {
  for (const name of Object.keys(ID_PREFIXES)) {
    if (!isIdPrefixKind(name)) continue;
    if (kind && name !== kind) continue;
    const prefix = ID_PREFIXES[name];
    if (!value.startsWith(prefix)) continue;
    const body = value.slice(prefix.length);
    if (!isValidUlid(body)) return null;
    return { kind: name, ulid: body };
  }
  return null;
}

/**
 * 从 ULID 解出毫秒时间戳（用于审计与排障，不用于业务判定）。
 *
 * @param value - ULID
 * @returns 毫秒时间戳；非法输入返回 null
 */
export function ulidTime(value: string): number | null {
  if (!isValidUlid(value)) return null;
  let time = 0;
  for (const char of value.slice(0, TIME_CHARS)) {
    const index = CROCKFORD.indexOf(char);
    if (index < 0) return null;
    time = time * 32 + index;
  }
  return time;
}

/**
 * 编码 48 位毫秒时间戳为 10 位 base32。
 *
 * @param now - 毫秒时间戳
 * @returns 时间前缀
 */
function encodeTime(now: number): string {
  if (!Number.isInteger(now) || now < 0 || now > 0xff_ff_ff_ff_ff_ff) {
    throw new RangeError("ULID 时间戳必须在 0~2^48-1 之间");
  }
  let remaining = now;
  const chars: string[] = Array.from({ length: TIME_CHARS }, () => "");
  for (let index = TIME_CHARS - 1; index >= 0; index -= 1) {
    chars[index] = CROCKFORD[remaining % 32] ?? "0";
    remaining = Math.floor(remaining / 32);
  }
  return chars.join("");
}

/**
 * 编码随机段（同毫秒内递增，保证进程内单调）。
 *
 * @param random - 随机源
 * @param now - 当前时间
 * @returns 随机段
 */
function encodeRandom(random: () => number, now: number): string {
  if (now === lastTime) {
    lastRandomSuffix += 1;
  } else {
    lastTime = now;
    lastRandomSuffix = Math.floor(random() * 0x1f_ff_ff);
  }
  const chars: string[] = Array.from({ length: RANDOM_CHARS }, () => "");
  let remaining = lastRandomSuffix;
  for (let index = RANDOM_CHARS - 1; index >= 0; index -= 1) {
    chars[index] = CROCKFORD[remaining % 32] ?? "0";
    remaining = Math.floor(remaining / 32);
  }
  return chars.join("");
}

/** 128 位整数的 base32 位数（26 × 5 = 130 ≥ 128，最高位余 2 bit） */
const CROCKFORD_128_LENGTH = 26;

/**
 * 把 16 字节（128 bit）编码为 26 位 Crockford base32。
 *
 * 用途：`requestId` 的跨仓字段形态（`req_` + 26 位，见 `docs/contracts/schema/defs/id.json`），
 * 与受控头 `X-Request-Id` 的 UUIDv7 双向映射。
 *
 * @param bytes - 16 字节大端
 * @returns 26 位大写 base32（最高位恒为 `0`~`3`）
 */
export function encodeCrockford128(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new RangeError("encodeCrockford128 需要 16 字节");
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let out = "";
  for (let index = 0; index < CROCKFORD_128_LENGTH; index += 1) {
    out = (CROCKFORD[Number(value & 31n)] ?? "0") + out;
    value >>= 5n;
  }
  return out;
}

/**
 * 解码 26 位 Crockford base32 为 16 字节；含非法字符或超出 128 bit 时返回 `null`。
 *
 * @param text - 26 位 base32（大小写不敏感）
 * @returns 16 字节大端，或 `null`
 */
export function decodeCrockford128(text: string): Uint8Array | null {
  if (text.length !== CROCKFORD_128_LENGTH) return null;
  let value = 0n;
  for (const char of text.toUpperCase()) {
    const digit = CROCKFORD.indexOf(char);
    if (digit < 0) return null;
    value = (value << 5n) | BigInt(digit);
  }
  if (value >> 128n) return null;
  const bytes = new Uint8Array(16);
  for (let index = 15; index >= 0; index -= 1) {
    bytes[index] = Number(value & 0xffn);
    value >>= 8n;
  }
  return bytes;
}
