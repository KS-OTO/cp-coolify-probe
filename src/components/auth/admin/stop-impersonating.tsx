"use client";

import { useRouter } from "next/navigation";

import { isImpersonatingSession } from "@better-auth-ui/core/plugins/admin";
import { useSession } from "@better-auth-ui/react";
import { useStopImpersonating } from "@better-auth-ui/react/plugins/admin";
import { getLocalizedUrl } from "intlayer";
import { UserRoundX } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ADMIN_UI_IMPERSONATION_REDIRECT } from "@/lib/auth/admin-plugin";
import { authClient } from "@/lib/auth/client";

/**
 * 代登录提示条（官方 admin 插件 `useStopImpersonating` 的宿主 UI）。
 *
 * @remarks
 * - 仅当会话带 `session.session.impersonatedBy`（官方 `isImpersonatingSession`
 *   口径）时渲染；普通会话零渲染（不占布局空间）。
 * - 结束代登录走官方端点 `POST /admin/stop-impersonating`——该端点自校验
 *   `impersonatedBy` + 签名 `admin_session` cookie，管理员身份不来自请求体，
 *   故 `role-login-guard` 对此路径按「自校验端点」放行。
 * - 成功后回到控制台（`ADMIN_UI_IMPERSONATION_REDIRECT`，自动补 locale 前缀）；
 *   官方 mutation meta 已 `awaits: [session]`，会话缓存随成功回调刷新。
 * - 挂载位置：`/{locale}/dashboard` 与 `/{locale}/admin` 布局顶部（见集成说明）。
 *
 * @returns 固定提示条或 null
 */
export function StopImpersonating(): React.ReactNode {
  const router = useRouter();
  const { locale } = useLocale();
  const content = useIntlayer("admin-impersonation");
  const { data: session } = useSession(authClient);
  const stopImpersonating = useStopImpersonating(authClient, {
    onSuccess: () => {
      toast.success(String(content.stopped));
      router.replace(getLocalizedUrl(ADMIN_UI_IMPERSONATION_REDIRECT, locale));
    },
    onError: () => {
      toast.error(String(content.stopFailed));
    },
  });

  if (!isImpersonatingSession(session)) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning"
    >
      <span className="flex items-center gap-2">
        <UserRoundX aria-hidden="true" className="size-4" />
        {String(content.banner)}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={stopImpersonating.isPending}
        onClick={() => stopImpersonating.mutate(undefined)}
      >
        {stopImpersonating.isPending ? <Spinner data-icon="inline-start" /> : null}
        {String(content.stopImpersonating)}
      </Button>
    </div>
  );
}
