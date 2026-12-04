import { useEffect, useMemo } from "react";

import { matchMutation, matchQuery, useQueryClient } from "@tanstack/react-query";

import {
  authMutationKeys,
  authQueryKeys,
  getAuthErrorCode,
  getAuthErrorMessage,
  getAuthErrorPresentation,
  isPasswordCompromisedError,
} from "@better-auth-ui/core";
import { oneTapMutationKeys } from "@better-auth-ui/core/plugins/one-tap";
import { useAuth } from "@better-auth-ui/react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { mapAuthError } from "@/lib/auth/errors";

/**
 * 把 `auth-feedback` 字典的 `error.*` 键转成 `mapAuthError` 需要的短键表。
 *
 * @param feedback - intlayer `auth-feedback` 内容（`error.bannedUser` 与 `success.*` 混排）
 * @returns `{ bannedUser: "…", … }` 形态的三语文案表
 */
function toErrorCopy(feedback: Record<string, string>): Record<string, string> {
  const prefix = "error.";
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(feedback)) {
    if (key.startsWith(prefix) && typeof value === "string") {
      out[key.slice(prefix.length)] = value;
    }
  }
  return out;
}

/**
 * 认证错误全局 toast 桥（官方 registry 复制件）。
 *
 * @remarks **定制点（相对 @better-auth-ui/react 1.7.32 上游）**：
 * 1. 卸载时若此前不存在 `queryCache.config.onError` / `mutationCache.config.onError`，
 *    用 `delete` 删除该属性而不是赋 `undefined`——上游写法会把键保留为
 *    `undefined`，在 `exactOptionalPropertyTypes` 与「是否已挂载过 onError」的
 *    判定上都不干净。
 * 2. 文案先走项目三语字典（`mapAuthError` + `auth-feedback`），未命中才回退官方
 *    `getAuthErrorMessage`。原因：官方优先回显服务端 `error.message`（英文，且
 *    `BANNED_USER` 会带封禁原因），「三语一致」与「不泄露策略细节」必须在字典层
 *    收口（A-60 / A-67；`mapAuthError` 的生产消费方即本组件，A-84 双轨收敛）。
 * 属行为增强，无回退；上游若提供同等 hook 可回归上游。
 */
export function ErrorToaster() {
  const { localization } = useAuth();
  const feedback = useIntlayer("auth-feedback") as unknown as Record<string, string>;
  const queryClient = useQueryClient();
  const errorCopy = useMemo(() => toErrorCopy(feedback), [feedback]);

  useEffect(() => {
    const queryCache = queryClient.getQueryCache();
    const previousQueryOnError = queryCache.config.onError;

    queryCache.config.onError = (error, query) => {
      previousQueryOnError?.(error, query);

      if (!matchQuery({ queryKey: authQueryKeys.all }, query)) return;
      if (getAuthErrorPresentation(query.meta) !== "toast") return;

      if (getAuthErrorCode(error) === "EMAIL_NOT_VERIFIED") return;
      const message =
        mapAuthError(error, errorCopy, "") || getAuthErrorMessage(error, localization);
      if (message) {
        console.error("[Better Auth UI]", error);
        toast.error(message);
      }
    };

    const mutationCache = queryClient.getMutationCache();
    const previousMutationOnError = mutationCache.config.onError;

    mutationCache.config.onError = (error, variables, onMutateResult, mutation, context) => {
      previousMutationOnError?.(error, variables, onMutateResult, mutation, context);

      if (!matchMutation({ mutationKey: authMutationKeys.all }, mutation)) {
        return;
      }
      if (getAuthErrorPresentation(mutation.meta) !== "toast") return;
      // Every form that sets a new password renders this one against the
      // password field, so a toast would just repeat it.
      if (isPasswordCompromisedError(error)) return;

      if (
        getAuthErrorCode(error) === "EMAIL_NOT_VERIFIED" &&
        !matchMutation({ mutationKey: oneTapMutationKeys.prompt }, mutation)
      ) {
        return;
      }
      const message =
        mapAuthError(error, errorCopy, "") ||
        getAuthErrorMessage(error, localization, mutation.options.mutationKey);
      if (message) {
        console.error("[Better Auth UI]", error);
        toast.error(message);
      }
    };

    return () => {
      if (previousQueryOnError) {
        queryCache.config.onError = previousQueryOnError;
      } else {
        delete queryCache.config.onError;
      }
      if (previousMutationOnError) {
        mutationCache.config.onError = previousMutationOnError;
      } else {
        delete mutationCache.config.onError;
      }
    };
  }, [queryClient, localization]);

  return null;
}
