/**
 * 存储类型定义（issue #90：可插拔对象存储抽象）。
 *
 * 驱动同构接口（local / s3），scope 注册表为上传点单一事实源。
 * 设计依据：docs/requirements/对象存储与图片上传.md。
 */

import type { PresignedPost, PresignPostOptions } from "./presign-post";

/** 存储范围标识（上传点目录；P2 scope 仅在目录中声明，不接入 Action） */
export type StorageScopeId =
  | "avatar"
  | "site-logo"
  | "org-logo"
  | "content-banner"
  | "content-rich-text"
  | "document"
  | "rule-data"
  | "diagnostics";

/** 当前已接入上传 Action 的范围（site-logo/avatar；其余为声明或扩展内部消费） */
export const ENABLED_SCOPES: readonly StorageScopeId[] = ["avatar", "site-logo"];

/** 单个存储范围声明（上传点单一事实源） */
export interface StorageScopeDef {
  /** 范围标识 */
  id: StorageScopeId;
  /** 允许的 MIME 类型（魔数校验前的第一道白名单） */
  mimeTypes: readonly string[];
  /** 单文件字节上限 */
  maxBytes: number;
  /** 对象键路径模板（{ownerId} 占位） */
  pathTemplate: string;
  /** 历史对象键前缀别名（读取路由识别旧键，避免迁移期 404） */
  objectKeyAliases?: readonly string[];
  /** 历史归属目录模板（注销/删除清理时一并删除旧前缀） */
  legacyPathTemplates?: readonly string[];
  /**
   * 读取语义：public=直链公开读（immutable 缓存）；presign=私有读
   * （`/api/uploads` 路由与 readScopedObjectAction 均按属主/管理员放行，
   * 恒 no-store；A-26）。
   */
  access: "public" | "presign";
}

/**
 * 存储驱动同构接口。
 *
 * @remarks
 * - `local`：写本地卷 + 经 `/api/uploads/{key}` 路由读取（实现 readObject）
 * - `s3`：Bun.S3Client 写任意 S3 兼容平台（COS/七牛/OSS…），publicUrl = PUBLIC_BASE_URL 前缀
 */
export interface StorageDriver {
  /** 驱动注册名（DB 后端 ID；local 驱动固定为 `local`） */
  readonly name: string;
  /** 写入对象（键已由 keys.assertSafeObjectKey 保证安全） */
  putObject(
    key: string,
    data: Uint8Array,
    contentType: string,
    access?: "public" | "presign",
  ): Promise<void>;
  /** 删除对象（对象不存在时应静默成功） */
  deleteObject(key: string): Promise<void>;
  /** 对象公开访问 URL（无公开读语义的驱动抛错） */
  publicUrl(key: string): string;
  /** 私有读对象预签名 GET URL（不支持的驱动抛错） */
  presignGet(key: string, expiresInSeconds: number): string;
  /**
   * 服务端预签名 POST 直传（表单策略含 `content-length-range`，上界 = `maxBytes`）。
   *
   * @remarks 不支持的驱动不实现该方法（调用方按 `undefined` 判定能力）。
   */
  presignPost?(options: PresignPostOptions): PresignedPost;
  /** 本地驱动专用：读取对象字节；不存在返回 null；键非法抛错 */
  readObject?(key: string): Promise<Uint8Array | null>;
}
