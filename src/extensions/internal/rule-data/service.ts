/**
 * 规则数据领域服务（issue #110 §3，端口注入设计）。
 *
 * 端口（`RuleDataStore` / `RuleDataStorage`）由
 * `createDrizzleRuleDataStore()`（真实 drizzle + 存储驱动）装配；
 * 单测注入内存 fake（无 DB/网络依赖）。
 *
 * 错误：`RuleDataError`（稳定 code，§2.4 模糊化）。
 * 一致性（§2.5）：先校验后写对象；写库失败补偿删对象；
 * 删除对象失败保留表行（重试语义）；覆盖走行锁串行化。
 */
import { JsonlValidationError, validateJsonl } from "./jsonl";
import {
  RULE_DATA_DOWNLOAD_TTL_SECONDS,
  RULE_DATA_MAX_FILES,
  type RuleDataQuotaView,
} from "./quota";

/** 领域错误（code 稳定，oRPC 层映射 HTTP） */
export class RuleDataError extends Error {
  public readonly code:
    | "NAME_TAKEN"
    | "QUOTA_EXCEEDED"
    | "NOT_FOUND"
    | "VALIDATION_ERROR"
    | "CURSOR_INVALID"
    | "STORAGE_UNAVAILABLE";

  public readonly quota?: RuleDataQuotaView;

  constructor(code: RuleDataError["code"], message: string, quota?: RuleDataQuotaView) {
    super(message);
    this.name = "RuleDataError";
    this.code = code;
    if (quota !== undefined) this.quota = quota;
  }
}

/** 规则文件元数据行 */
export interface RuleFileRow {
  id: string;
  userId: string;
  name: string;
  objectKey: string;
  version: number;
  sizeBytes: number;
  lineCount: number;
  sha256: string;
  lastDeviceId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 文件 DTO（对外输出，Date → ISO 字符串由 oRPC 层处理） */
export type RuleFile = Omit<RuleFileRow, "createdAt" | "updatedAt"> & {
  createdAtIso: string;
  updatedAtIso: string;
};

/** 列表页（cursor 分页） */
export interface RuleFilePage {
  items: RuleFileRow[];
  nextCursor: string | null;
  quota: RuleDataQuotaView;
}

/** 存储端口（对象操作；由 src/lib/storage 驱动适配） */
export interface RuleDataStorage {
  putObject(key: string, data: Uint8Array, contentType: string): Promise<void>;
  deleteObject(key: string): Promise<void>;
  /** 预签名 GET（TTL 由调用方给定）；不支持的驱动抛错 */
  presignGet(key: string, expiresInSeconds: number): string;
  /** 公开 URL（local 驱动回退下载路径） */
  publicUrl(key: string): string;
  /** 本地驱动专用：读取对象字节；不存在返回 null（s3 驱动不实现，服务端拉取走预签名） */
  readObject?(key: string): Promise<Uint8Array | null>;
}

/**
 * 解析对象的读取访问 URL：预签名优先（s3 私有读），不支持的驱动回退公开 URL
 * （local 公开读语义）。App 下载（US-A3）与 Admin 下载共用，单一来源。
 *
 * @returns 可访问的下载 URL（s3 为绝对预签名 URL；local 为站内相对路径）
 */
export function resolveReadAccessUrl(
  storage: RuleDataStorage,
  key: string,
  ttlSeconds: number,
): string {
  try {
    return storage.presignGet(key, ttlSeconds);
  } catch {
    // local 驱动不支持预签名（公开读语义）→ 回退公开 URL
    return storage.publicUrl(key);
  }
}

/**
 * 服务端拉取对象文本（Admin 预览 US-M2：预签名 URL 不出服务端）。
 *
 * - local 驱动（实现 readObject）：直读本地卷，免 HTTP 自调用
 * - s3 驱动：预签名 URL 服务端 fetch（与既有实现一致）
 *
 * @throws RuleDataError STORAGE_UNAVAILABLE（对象缺失 / 拉取失败）
 */
export async function readObjectText(
  storage: RuleDataStorage,
  key: string,
  ttlSeconds: number,
): Promise<string> {
  if (typeof storage.readObject === "function") {
    const bytes = await storage.readObject(key);
    if (bytes === null) {
      throw new RuleDataError("STORAGE_UNAVAILABLE", "存储暂不可用");
    }
    return new TextDecoder().decode(bytes);
  }
  const res = await fetch(resolveReadAccessUrl(storage, key, ttlSeconds));
  if (!res.ok) {
    throw new RuleDataError("STORAGE_UNAVAILABLE", "存储暂不可用");
  }
  return res.text();
}

/** Admin 列表行（DTO 形态 + 归属邮箱） */
export type AdminRuleFileRow = Omit<RuleFile, "objectKey"> & { userEmail: string | null };

/** 配额锁内可用的同一事务操作（禁止回调走池连接，避免 FK 锁互等）。 */
export interface RuleDataQuotaOps {
  findByName(name: string): Promise<RuleFileRow | null>;
  insert(row: RuleFileRow): Promise<void>;
}

/** 无事务实现（测试 fake / 非事务 store）时的回退操作。 */
function quotaOpsFromStore(store: RuleDataStore, userId: string): RuleDataQuotaOps {
  return {
    findByName: (name) => store.findByName(userId, name),
    insert: (row) => store.insert(row),
  };
}

/** 持久化端口（drizzle 真实实现见 createDrizzleRuleDataStore） */
export interface RuleDataStore {
  /** 统计用户文件数 */
  countByUser(userId: string): Promise<number>;
  /** 按名查文件（同名冲突判定） */
  findByName(userId: string, name: string): Promise<RuleFileRow | null>;
  /** 按 id 查文件（含归属；供越权过滤） */
  findById(id: string): Promise<RuleFileRow | null>;
  /** 列表分页（updated_at desc + id tiebreak；cursor 为 "updatedAt|id"） */
  listByUser(
    userId: string,
    cursor: string | null,
    limit: number,
  ): Promise<{ items: RuleFileRow[]; nextCursor: string | null }>;
  /** 配额锁内执行（锁 users 行串行化 count+insert，防并发超配额） */
  runInQuotaLock<T>(
    userId: string,
    fn: (count: number, ops: RuleDataQuotaOps) => Promise<T>,
  ): Promise<T>;
  /** 插入文件行（唯一索引兜底同名冲突） */
  insert(row: RuleFileRow): Promise<void>;
  /** 删除行 */
  remove(id: string): Promise<void>;
  /** Admin 统计：文件总数 / 涉及用户数 / 总字节 */
  adminStats(): Promise<{ files: number; users: number; totalBytes: number }>;
  /** Admin 列表（全用户，updated_at desc；可选归属用户过滤） */
  adminList(params: {
    userId?: string | undefined;
    cursor: string | null;
    limit: number;
  }): Promise<{ items: AdminRuleFileRow[]; nextCursor: string | null }>;
}

/** 上传入参 */
export interface UploadParams {
  userId: string;
  deviceId: string | null;
  /** 用户可读文件名（可选；缺省 rules-YYYYMMDD.jsonl） */
  fileName: string | null;
  bytes: Uint8Array;
  fileId: string;
}

/** 上传结果 */
export interface UploadResult {
  file: RuleFile;
  quota: RuleDataQuotaView;
}

/** 文件名清洗（去控制字符 + 限长 + 兜底默认名，§5.2 XSS 防线之一） */
export function sanitizeFileName(raw: string | null): string {
  if (!raw || raw.trim().length === 0) {
    return `rules-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.jsonl`;
  }
  const cleaned = Array.from(raw.trim())
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127;
    })
    .join("")
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : sanitizeFileName(null);
}

/** 行 → DTO */
export function toRuleFile(row: RuleFileRow): RuleFile {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    objectKey: row.objectKey,
    version: row.version,
    sizeBytes: row.sizeBytes,
    lineCount: row.lineCount,
    sha256: row.sha256,
    lastDeviceId: row.lastDeviceId,
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
  };
}

/** JSONL 校验（RuleDataError → VALIDATION_ERROR 语义） */
async function validateOrThrow(bytes: Uint8Array): Promise<{
  sha256: string;
  lineCount: number;
}> {
  try {
    return await validateJsonl(bytes);
  } catch (error) {
    if (error instanceof JsonlValidationError) {
      throw new RuleDataError("VALIDATION_ERROR", error.message);
    }
    throw error;
  }
}

/**
 * 上传新规则文件（US-A1）。
 *
 * 流程：同名冲突检查 → 配额检查（锁内）→ JSONL 校验 → 写对象 → 插行
 *（插行失败补偿删对象）。
 *
 * @throws RuleDataError NAME_TAKEN / QUOTA_EXCEEDED / VALIDATION_ERROR / STORAGE_UNAVAILABLE
 */
export async function uploadRuleFile(
  store: RuleDataStore,
  storage: RuleDataStorage,
  params: UploadParams,
): Promise<UploadResult> {
  const name = sanitizeFileName(params.fileName);

  const existing = await store.findByName(params.userId, name);
  if (existing) {
    throw new RuleDataError("NAME_TAKEN", "同名文件已存在，请使用覆盖更新");
  }

  // JSONL 校验先行（不产生对象/行——§2.5 先校验后写入）
  const meta = await validateOrThrow(params.bytes);
  const objectKey = `rule-data/${params.userId}/${params.fileId}/v1.jsonl`;

  // 对象先写、行后写：锁内只做 DB 检查/插入，避免在 FOR UPDATE 事务里做
  // 网络 I/O 或走池连接（PG 文档 13.3.4；否则 FK 锁与连接池可互等）。
  try {
    await storage.putObject(objectKey, params.bytes, "application/x-ndjson");
  } catch {
    throw new RuleDataError("STORAGE_UNAVAILABLE", "存储暂不可用，请稍后重试");
  }

  const now = new Date();
  const row: RuleFileRow = {
    id: params.fileId,
    userId: params.userId,
    name,
    objectKey,
    version: 1,
    sizeBytes: params.bytes.length,
    lineCount: meta.lineCount,
    sha256: meta.sha256,
    lastDeviceId: params.deviceId,
    createdAt: now,
    updatedAt: now,
  };

  try {
    return await store.runInQuotaLock(params.userId, async (count, ops) => {
      const quota = ops ?? quotaOpsFromStore(store, params.userId);
      if (count >= RULE_DATA_MAX_FILES) {
        throw new RuleDataError("QUOTA_EXCEEDED", "文件数已达配额上限", {
          used: count,
          max: RULE_DATA_MAX_FILES,
        });
      }
      // 锁内复查同名（并发同名的最终防线），并使用同一事务连接。
      if (await quota.findByName(name)) {
        throw new RuleDataError("NAME_TAKEN", "同名文件已存在，请使用覆盖更新");
      }
      await quota.insert(row);
      return {
        file: toRuleFile(row),
        quota: { used: count + 1, max: RULE_DATA_MAX_FILES },
      };
    });
  } catch (error) {
    // 一致性补偿（§2.5）：配额/同名/写库失败 → 删除已上传对象
    await storage.deleteObject(objectKey).catch(() => undefined);
    throw error;
  }
}

/** 列表（US-A2）：仅本人 + quota 视图。 */
export async function listRuleFiles(
  store: RuleDataStore,
  params: { userId: string; cursor: string | null; limit: number },
): Promise<RuleFilePage> {
  const limit = Math.min(Math.max(params.limit, 1), 50);
  const [{ items, nextCursor }, used] = await Promise.all([
    store.listByUser(params.userId, params.cursor, limit),
    store.countByUser(params.userId),
  ]);
  return {
    items,
    nextCursor,
    quota: { used, max: RULE_DATA_MAX_FILES },
  };
}

/**
 * 下载（US-A3）：预签名 URL（TTL 300s）；local 驱动回退公开 URL。
 *
 * @throws RuleDataError NOT_FOUND（他人文件/不存在，不可区分）
 */
export async function getRuleFileDownloadUrl(
  store: RuleDataStore,
  storage: RuleDataStorage,
  params: { userId: string; fileId: string },
): Promise<{ downloadUrl: string; expiresAt: string }> {
  const row = await store.findById(params.fileId);
  if (!row || row.userId !== params.userId) {
    throw new RuleDataError("NOT_FOUND", "资源不存在");
  }
  const url = resolveReadAccessUrl(storage, row.objectKey, RULE_DATA_DOWNLOAD_TTL_SECONDS);
  return {
    downloadUrl: url,
    expiresAt: new Date(Date.now() + RULE_DATA_DOWNLOAD_TTL_SECONDS * 1000).toISOString(),
  };
}
