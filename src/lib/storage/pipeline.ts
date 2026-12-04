/**
 * 上传校验管道：MIME 白名单 + 大小上限 + 魔数一致性（三道防线）。
 *
 * 客户端声明的 Content-Type 不可信：服务端从文件头部字节推导真实类型，
 * 与声明不一致即拒绝（防改扩展名伪图片）。
 * 服务端重编码（压缩/转 WebP）不在本期范围——依赖客户端 resizeAvatar 预压缩，
 * bun-types 1.4.2 无 Bun.Image 声明（见需求文档修订记录）。
 */
import type { StorageScopeDef } from "./types";

/** 校验结果：通过时携带规范化的 Content-Type */
export type UploadValidation =
  | { ok: true; contentType: string }
  | { ok: false; code: "VALIDATION_ERROR"; message: string };

/** 文件头魔数检测表（检测顺序即判定顺序） */
const MAGIC_SIGNATURES: readonly { mime: string; test: (head: Uint8Array) => boolean }[] = [
  {
    mime: "image/jpeg",
    test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: "image/png",
    test: (b) =>
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    mime: "image/webp",
    test: (b) =>
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50,
  },
];

/** PDF 魔数（document scope 用） */
function isPdf(head: Uint8Array): boolean {
  return head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
}

/**
 * 从文件头字节推导真实 MIME 类型。
 *
 * @param head - 文件前 12 字节
 * @returns 推导出的 MIME；未知返回 null
 */
function detectMime(head: Uint8Array): string | null {
  for (const signature of MAGIC_SIGNATURES) {
    if (signature.test(head)) return signature.mime;
  }
  if (isPdf(head)) return "application/pdf";
  return null;
}

/**
 * 校验上传文件（大小 → 声明 MIME 白名单 → 魔数一致性）。
 *
 * @param scope - 存储范围声明（mimeTypes / maxBytes）
 * @param file - 浏览器 File 对象
 * @returns 通过时携带 Content-Type；否则携带 VALIDATION_ERROR 与模糊中文文案
 */
export async function validateUpload(
  scope: StorageScopeDef,
  file: File,
): Promise<UploadValidation> {
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > scope.maxBytes) {
    return { ok: false, code: "VALIDATION_ERROR", message: "文件大小超出限制" };
  }
  if (!scope.mimeTypes.includes(file.type)) {
    return { ok: false, code: "VALIDATION_ERROR", message: "不支持的文件类型" };
  }
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const detected = detectMime(head);
  if (detected !== file.type) {
    return { ok: false, code: "VALIDATION_ERROR", message: "文件内容与类型不符" };
  }
  return { ok: true, contentType: file.type };
}
