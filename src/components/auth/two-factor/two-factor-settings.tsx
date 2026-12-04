"use client";

import { useEffect, useState } from "react";

import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react";
import { cn } from "cn";
import { ShieldCheck } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { twoFactorPlugin } from "@/lib/auth/two-factor-plugin";

import { DisableTwoFactorDialog } from "./disable-two-factor-dialog";
import { EnableTwoFactorDialog } from "./enable-two-factor-dialog";
import { RegenerateBackupCodesDialog } from "./regenerate-backup-codes-dialog";

export type TwoFactorSettingsProps = {
  className?: string | undefined;
};

/**
 * Security-settings card for enrolling in and managing two-factor auth.
 *
 * Reads `user.twoFactorEnabled` from the session — the field the Better Auth
 * two-factor plugin adds — so the card reflects enrollment without an extra
 * request.
 *
 * @param className - Additional CSS classes applied to the card.
 */
export function TwoFactorSettings({ className }: TwoFactorSettingsProps) {
  const { authClient, capabilities } = useAuth();
  const required =
    (capabilities as { twoFactorRequired?: boolean } | undefined)?.twoFactorRequired === true;
  const copy = useIntlayer("auth-flows");
  const { backupCodes: backupCodesEnabled, localization: twoFactorLocalization } =
    useAuthPlugin(twoFactorPlugin);

  const { data: session, isPending } = useSession(authClient);
  const isEnabled = Boolean(
    (session?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled,
  );

  const [enableOpen, setEnableOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);

  // 管理员开启强制 2FA 后，进入安全设置即自动弹出绑定对话框。
  useEffect(() => {
    if (!isPending && !isEnabled && required) setEnableOpen(true);
  }, [isEnabled, isPending, required]);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-end justify-between gap-3">
        <h2 className="truncate text-sm font-semibold">{twoFactorLocalization.twoFactor}</h2>

        <Button
          className="shrink-0"
          size="sm"
          variant={isEnabled ? "destructive" : "default"}
          disabled={isPending}
          onClick={() => (isEnabled ? setDisableOpen(true) : setEnableOpen(true))}
        >
          {isEnabled
            ? twoFactorLocalization.disableTwoFactor
            : twoFactorLocalization.enableTwoFactor}
        </Button>
      </div>

      {!isPending && !isEnabled && required ? (
        <div className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 p-3">
          <p className="text-sm font-medium">{copy["twoFactor.requiredTitle"]}</p>
          <p className="text-muted-foreground text-xs">{copy["twoFactor.requiredBody"]}</p>
          <Button className="mt-1 self-start" size="sm" onClick={() => setEnableOpen(true)}>
            {copy["twoFactor.requiredSetup"]}
          </Button>
        </div>
      ) : null}

      {!isPending && !isEnabled ? (
        <Card className="p-0">
          <CardContent className="p-0">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ShieldCheck />
                </EmptyMedia>
                <EmptyTitle>{twoFactorLocalization.twoFactorDisabled}</EmptyTitle>
                <EmptyDescription>{twoFactorLocalization.twoFactorDescription}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setEnableOpen(true)}>
                  {twoFactorLocalization.enableTwoFactor}
                </Button>
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-4">
            {isPending ? (
              <Skeleton className="h-5 w-48" />
            ) : (
              <p className="text-sm font-medium">{twoFactorLocalization.twoFactorEnabled}</p>
            )}

            <p className="text-muted-foreground text-sm">
              {twoFactorLocalization.twoFactorDescription}
            </p>

            {/* A-05（00-summary §9.1-1 裁决：阻断止血）：必须向用户披露 2FA 的覆盖面——
                第二因子只守密码登录；magic-link / 第三方登录对已启用 2FA 的账号
                在服务端被阻断，被拦时引导改用「邮箱 + 密码 + 动态验证码」。 */}
            <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3">
              <p className="text-sm font-medium">{copy["twoFactor.coverageTitle"]}</p>
              <p className="text-muted-foreground text-xs">{copy["twoFactor.coverageBody"]}</p>
              <p className="text-muted-foreground text-xs">
                {copy["twoFactor.coverageBlockedHint"]}
              </p>
            </div>

            {isEnabled && backupCodesEnabled && (
              <Button
                className="self-start"
                size="sm"
                variant="outline"
                onClick={() => setRegenerateOpen(true)}
              >
                {twoFactorLocalization.regenerateBackupCodes}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <EnableTwoFactorDialog open={enableOpen} onOpenChange={setEnableOpen} />
      <DisableTwoFactorDialog open={disableOpen} onOpenChange={setDisableOpen} />
      <RegenerateBackupCodesDialog open={regenerateOpen} onOpenChange={setRegenerateOpen} />
    </div>
  );
}
