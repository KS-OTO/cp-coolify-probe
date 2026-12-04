"use client";

import { useEffect, useState } from "react";

import {
  type FormFieldError,
  getAuthCallbackURL,
  validateEmailAddress,
} from "@better-auth-ui/core";
import { useAuth, useSendVerificationEmail } from "@better-auth-ui/react";
import { cn } from "cn";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { maskEmail } from "@/lib/utils/mask-email";

import { OpenEmailButton } from "./open-email-button";
import { useIsHydrated } from "./use-is-hydrated";

/** `sessionStorage` key the sign-up / sign-in flows store the pending email under. */
export const VERIFY_EMAIL_STORAGE_KEY = "better-auth-ui.verify-email";

export type VerifyEmailProps = {
  className?: string | undefined;
};

/** Seconds the resend button stays disabled to prevent spamming the endpoint. */
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * 从 URL 读取 `?email=` 并做格式校验（A-38 兜底通道之一）。
 *
 * @param search - `window.location.search`
 * @returns 合法邮箱地址；缺失或非法时为空串
 */
function readEmailFromSearch(search: string): string {
  const raw = new URLSearchParams(search).get("email");
  if (!raw) return "";
  const trimmed = raw.trim();
  const invalid = validateEmailAddress(trimmed, { invalidMessage: "invalid" });
  return invalid ? "" : trimmed;
}

/**
 * Render a card prompting the user to verify their email, with a resend button
 * that is rate-limited by a cooldown timer.
 *
 * 目标邮箱的解析顺序（A-38，此前只有第 1 条，换标签/设备后整块重发区不渲染）：
 *   1. `sessionStorage`（官方注册/登录跳转时写入）
 *   2. `?email=`（外链、刷新、跨标签兜底）
 *   3. 两者皆无 → 渲染邮箱补录输入框，用户自助输入后重发
 *
 * 邮件投递能力不可用（`capabilities.emailDeliveryReady === false`）时显示诚实
 * 说明，不假装「邮件已在路上」（A-01 / A-41）。
 *
 * @param className - Additional CSS classes applied to the card
 * @returns The verify-email card React element
 */
export function VerifyEmail({ className }: VerifyEmailProps) {
  const {
    authClient,
    basePaths,
    baseURL,
    capabilities,
    localization,
    redirectTo,
    viewPaths,
    Link,
  } = useAuth();
  const copy = useIntlayer("auth-flows");

  const isHydrated = useIsHydrated();
  const [email, setEmail] = useState(
    (isHydrated && sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY)) || "",
  );
  const [manualEmail, setManualEmail] = useState("");
  const [manualError, setManualError] = useState<FormFieldError | undefined>(undefined);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  useEffect(() => {
    const stored = sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY) ?? "";
    const resolved = stored || readEmailFromSearch(window.location.search);
    if (!resolved) return;
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, resolved);
    setEmail(resolved);
  }, []);

  useEffect(() => {
    if (cooldown <= 0 || !email) return;

    const interval = setInterval(() => {
      setCooldown((current) => (current > 0 ? current - 1 : 0));
    }, 1000);

    return () => clearInterval(interval);
  }, [cooldown, email]);

  const { mutate: sendVerificationEmail, isPending } = useSendVerificationEmail(authClient, {
    onSuccess: () => {
      toast.success(localization.auth.verificationEmailSent);
      setManualEmail("");
      setManualError(undefined);
      setCooldown(RESEND_COOLDOWN_SECONDS);
    },
  });

  /** 以指定地址请求验证邮件，并把它记为当前目标邮箱 */
  const requestVerification = (target: string) => {
    const trimmed = target.trim();
    const invalid = validateEmailAddress(trimmed, {
      invalidMessage: copy["verifyEmail.manualLabel"],
      requiredMessage: localization.auth.fieldRequired,
    });
    if (invalid) {
      setManualError(invalid);
      return;
    }

    setManualError(undefined);
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, trimmed);
    setEmail(trimmed);
    sendVerificationEmail({
      email: trimmed,
      callbackURL: getAuthCallbackURL(baseURL, redirectTo),
    });
  };

  const isCoolingDown = cooldown > 0;

  return (
    <Card className={cn("w-full max-w-sm", className)}>
      <CardHeader>
        <CardTitle className="text-xl font-semibold">{localization.auth.verifyEmail}</CardTitle>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-4">
          <FieldDescription>
            {email
              ? copy["verifyEmail.sentTo"].replace("{{email}}", maskEmail(email))
              : localization.auth.checkYourEmail}
          </FieldDescription>

          {capabilities && !capabilities.emailDeliveryReady && (
            <FieldDescription role="status" className="text-warning">
              {copy["verifyEmail.deliveryUnavailable"]}
            </FieldDescription>
          )}

          {email ? (
            <div className="flex flex-col gap-3">
              <OpenEmailButton email={email} />

              <Button
                type="button"
                variant="outline"
                disabled={!email || isCoolingDown || isPending}
                onClick={() => requestVerification(email)}
              >
                {isPending && <Spinner />}

                {isCoolingDown
                  ? localization.auth.resendIn.replace("{{seconds}}", String(cooldown))
                  : localization.auth.resend}
              </Button>
            </div>
          ) : (
            // A-38：sessionStorage / URL 都拿不到邮箱时的自助补录通道（此前整块不渲染）
            <div className="flex flex-col gap-3">
              <Field data-invalid={manualError !== undefined}>
                <FieldLabel htmlFor="verify-email-manual">
                  {copy["verifyEmail.manualLabel"]}
                </FieldLabel>
                <Input
                  id="verify-email-manual"
                  type="email"
                  autoComplete="email"
                  value={manualEmail}
                  placeholder={copy["verifyEmail.manualPlaceholder"]}
                  disabled={isPending}
                  aria-invalid={manualError !== undefined}
                  onChange={(event) => setManualEmail(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      requestVerification(manualEmail);
                    }
                  }}
                />
                {manualError && <FieldError>{manualError.message}</FieldError>}
              </Field>

              <Button
                type="button"
                disabled={manualEmail.trim().length === 0 || isPending}
                onClick={() => requestVerification(manualEmail)}
              >
                {isPending && <Spinner />}
                {copy["verifyEmail.send"]}
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 items-center w-full mt-4">
          <FieldDescription className="text-center">
            {localization.auth.alreadyVerifiedYourEmail}{" "}
            <Link
              href={`${basePaths.auth}/${viewPaths.auth.signIn}`}
              className="underline underline-offset-4"
            >
              {localization.auth.signIn}
            </Link>
          </FieldDescription>
        </div>
      </CardContent>
    </Card>
  );
}
