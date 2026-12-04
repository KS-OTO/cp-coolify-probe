/**
 * 校验错误整形（官方 Validation Customization 模式）。
 *
 * oRPC 默认把 Zod issue 放进 `ORPCError.data.issues`，并把英文
 * `Input validation failed` 作为 message。该结构会把 schema 路径、枚举值和
 * 内部字段名暴露给 REST 调用方，同时管理端会把英文直接 toast。
 *
 * 统一策略：
 * - 输入校验失败 → 中文稳定 message，不回传 issues（仅服务端日志留证）；
 * - 输出校验失败 → 中文稳定 message，绝不暴露服务端 schema 细节；
 * - 非校验错误原样透传，不改变既有错误语义。
 */
import { ORPCError, ValidationError } from "@orpc/server";

/** 服务端日志标签（issue 明细只落日志，不进响应）。 */
const VALIDATION_LOG_TAG = "[oRPC:validation]";

/**
 * 将 oRPC 校验错误转换为对外安全形状。
 *
 * @param error - handler 捕获到的原始错误
 * @returns 可安全抛出的错误
 */
export function shapeValidationError(error: unknown): unknown {
  if (!(error instanceof ORPCError) || !(error.cause instanceof ValidationError)) {
    return error;
  }

  console.warn(VALIDATION_LOG_TAG, error.cause.issues);

  if (error.code === "BAD_REQUEST") {
    return new ORPCError("BAD_REQUEST", {
      message: "输入参数校验失败",
      cause: error,
    });
  }

  if (error.code === "INTERNAL_SERVER_ERROR") {
    return new ORPCError("INTERNAL_SERVER_ERROR", {
      message: "服务响应校验失败",
      cause: error,
    });
  }

  return error;
}
