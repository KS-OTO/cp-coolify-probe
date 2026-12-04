import { toast } from "sonner";

/** 空白文案视为「无信息」，交回调用方兜底。 */
function normalize(message: string): string | null {
  const trimmed = message.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 从任意异常里取用户可见文案。
 *
 * ORPCError（oRPC 领域错误）与普通 Error 都继承 `Error`，只暴露 `message`；
 * 对象、函数等未知形态返回 `null`，绝不泄露 name/stack/cause。
 *
 * @param error - 捕获到的异常
 * @returns 可展示文案或 `null`
 */
function resolveErrorMessage(error: unknown): string | null {
  if (typeof error === "string") {
    return normalize(error);
  }
  if (error instanceof Error) {
    return normalize(error.message);
  }
  return null;
}

/**
 * 统一的错误提示入口：识别 ORPCError / Error / 字符串，转成一条 `toast.error`。
 *
 * 未知错误或空文案时使用调用方提供的兜底文案，保证用户总能看到提示，
 * 且不会把堆栈信息带到界面上。
 *
 * @param error - 捕获到的异常（通常来自 Server Action / oRPC 调用）
 * @param fallback - 无法提取信息时的兜底提示
 */
export function toastError(error: unknown, fallback: string): void {
  toast.error(resolveErrorMessage(error) ?? fallback);
}
