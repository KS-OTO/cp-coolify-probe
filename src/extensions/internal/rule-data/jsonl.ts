import { asRecord } from "@/lib/json";

/**
 * JSONL 校验器（issue #110 §2.3，纯函数——TDD 主战场）。
 *
 * 规则（需求 §2.3）：
 * 1. UTF-8 编码；BOM 拒绝
 * 2. 每行必须为单个合法 JSON 对象（数组/标量/空行拒绝；末行换行符可选）
 * 3. 上限：文件 ≤5MB、行数 ≤10000、单行 ≤64KB
 * 4. 内容不做业务字段校验（不透明数据托管），仅结构合法性与安全校验：
 *    拒绝 `__proto__` 键与嵌套深度 >64 的行（防解析 DoS / 原型污染）
 *
 * 校验失败抛 `JsonlValidationError`（含稳定 code 与模糊化 message——
 * 消息只描述结构问题，不回显内容片段）。
 */
import {
  RULE_DATA_MAX_BYTES,
  RULE_DATA_MAX_DEPTH,
  RULE_DATA_MAX_LINE_BYTES,
  RULE_DATA_MAX_LINES,
} from "./quota";

/** JSONL 校验失败错误码（稳定契约，§2.4 模糊化） */
export type JsonlErrorCode =
  | "JSONL_EMPTY"
  | "JSONL_INVALID_UTF8"
  | "JSONL_BOM"
  | "JSONL_TOO_LARGE"
  | "JSONL_TOO_MANY_LINES"
  | "JSONL_LINE_TOO_LARGE"
  | "JSONL_INVALID_LINE"
  | "JSONL_NOT_OBJECT"
  | "JSONL_PROTO_POLLUTION"
  | "JSONL_TOO_DEEP";

/** JSONL 校验失败 */
export class JsonlValidationError extends Error {
  /** 稳定错误码（映射 oRPC VALIDATION_ERROR） */
  public readonly code: JsonlErrorCode;
  /** 行号（1-based；文件级错误为 0） */
  public readonly line: number;

  constructor(code: JsonlErrorCode, line: number) {
    super(`JSONL 校验失败：${code}${line > 0 ? `（第 ${line} 行）` : ""}`);
    this.name = "JsonlValidationError";
    this.code = code;
    this.line = line;
  }
}

/** 单行 JSON 深度与 `__proto__` 键检查（递归，防解析 DoS） */
function checkObjectSafety(value: unknown, depth: number, line: number): void {
  if (depth > RULE_DATA_MAX_DEPTH) {
    throw new JsonlValidationError("JSONL_TOO_DEEP", line);
  }
  if (Array.isArray(value)) {
    for (const item of value) checkObjectSafety(item, depth + 1, line);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) {
      const isProto = key === "__proto__";
      const isCtorObject = key === "constructor" && typeof asRecord(value)[key] === "object";
      if (isProto || isCtorObject) {
        throw new JsonlValidationError("JSONL_PROTO_POLLUTION", line);
      }
      checkObjectSafety(asRecord(value)[key], depth + 1, line);
    }
  }
}

/** 文件级字节规则（大小 / BOM / UTF-8）→ 解码文本 */
function decodeContent(bytes: Uint8Array): string {
  if (bytes.length > RULE_DATA_MAX_BYTES) {
    throw new JsonlValidationError("JSONL_TOO_LARGE", 0);
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new JsonlValidationError("JSONL_BOM", 0);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new JsonlValidationError("JSONL_INVALID_UTF8", 0);
  }
}

/** 拆行 + 空内容判定（末行换行符可选） */
function splitLines(text: string): string[] {
  const rawLines = text.split("\n");
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
    rawLines.pop();
  }
  if (rawLines.every((l) => l.trim() === "")) {
    throw new JsonlValidationError("JSONL_EMPTY", 0);
  }
  return rawLines;
}

/** 单行规则：字节数、JSON 对象、安全检查 */
function validateLine(raw: string, line: number): void {
  const trimmed = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  if (Buffer.byteLength(trimmed, "utf8") > RULE_DATA_MAX_LINE_BYTES) {
    throw new JsonlValidationError("JSONL_LINE_TOO_LARGE", line);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new JsonlValidationError("JSONL_INVALID_LINE", line);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new JsonlValidationError("JSONL_NOT_OBJECT", line);
  }
  checkObjectSafety(parsed, 1, line);
}

/**
 * 校验 JSONL 字节内容。
 *
 * @param bytes - 上传的原始字节（UTF-8）
 * @returns 校验通过后的元数据：sha256（hex）与行数
 * @throws JsonlValidationError 任一规则不满足
 */
export async function validateJsonl(bytes: Uint8Array): Promise<{
  sha256: string;
  lineCount: number;
}> {
  if (bytes.length === 0) {
    throw new JsonlValidationError("JSONL_EMPTY", 0);
  }
  const text = decodeContent(bytes);
  const rawLines = splitLines(text);
  if (rawLines.length > RULE_DATA_MAX_LINES) {
    throw new JsonlValidationError("JSONL_TOO_MANY_LINES", 0);
  }
  rawLines.forEach((raw, index) => validateLine(raw, index + 1));

  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  const sha256 = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return { sha256, lineCount: rawLines.length };
}
