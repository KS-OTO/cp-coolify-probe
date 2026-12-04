"use client";

import { useEffect, useState } from "react";

import { getViewURL, validateEmailAddress } from "@better-auth-ui/core";
import { useAuth, useChangeEmail, useSession } from "@better-auth-ui/react";
import { cn } from "cn";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { RESEND_COOLDOWN_SECONDS, useResendCooldown } from "@/lib/auth/use-resend-cooldown";

import { isAuthFormFieldInvalid, useAuthForm } from "../../auth-form";

export type ChangeEmailProps = {
  className?: string | undefined;
};

/**
 * Render a card containing a form to view and update the authenticated user's email.
 *
 * Shows a loading skeleton until session data is available, displays the current
 * email as the form's default value, and sends a verification email to the
 * new address upon successful submission.
 *
 * @remarks **定制点（相对 @better-auth-ui/react 1.7.32 registry 复制件）**：
 * - A-34：better-auth 在 `emailVerified === true` 时把确认链接发到**当前（旧）邮箱**
 *   （`ba/api/routes/update-user.mjs:447,487-496`），未验证账号才发往新邮箱。
 *   上游只 toast「已发送」，用户会去新邮箱干等 → 这里显式说明收件箱、
 *   进入 pending 态并提供 60s 冷却重发。
 * - A-41：服务端未开启 `user.changeEmail` 时（`capabilities.changeEmailEnabled`
 *   = false）整卡不渲染，避免「UI 可提交、端点必失败」的假能力。
 * 上游若在后续版本内置这两点，应回归上游实现。
 *
 * @returns A JSX element rendering the change-email card and form
 */
export function ChangeEmail({ className }: ChangeEmailProps) {
  const { authClient, basePaths, baseURL, capabilities, localization, viewPaths } = useAuth();
  const copy = useIntlayer("auth-flows");
  const { data: session } = useSession(authClient);

  const [pendingNewEmail, setPendingNewEmail] = useState("");
  const { cooldown, isCoolingDown, startCooldown } = useResendCooldown();

  const { mutateAsync: changeEmail, isPending } = useChangeEmail(authClient, {
    onSuccess: () => {
      toast.success(localization.settings.changeEmailSuccess);
      startCooldown(RESEND_COOLDOWN_SECONDS);
    },
  });

  const form = useAuthForm({
    defaultValues: { email: "" },
    onSubmit: async ({ value }) => {
      await changeEmail({
        callbackURL: getViewURL(baseURL, basePaths.settings, viewPaths.settings.account),
        newEmail: value.email,
      });
      setPendingNewEmail(value.email);
    },
  });

  useEffect(() => {
    if (session) form.reset({ email: session.user.email });
  }, [form, session]);

  // A-41：服务端未开启改邮箱（无邮件确认能力）时不给提交入口
  if (capabilities && !capabilities.changeEmailEnabled) return null;

  const emailVerified = session?.user.emailVerified === true;
  const confirmTarget = emailVerified ? (session?.user.email ?? "") : pendingNewEmail;

  return (
    <div>
      <h2 className="text-sm font-semibold mb-3">{localization.settings.changeEmail}</h2>

      <form.AppForm>
        <form.AuthFormRoot>
          <Card className={cn(className)}>
            <CardContent className="flex flex-col gap-6">
              <form.AppField
                name="email"
                validators={{
                  onChange: ({ value }) =>
                    validateEmailAddress(value, {
                      invalidMessage: localization.auth.invalidEmail,
                      requiredMessage: localization.auth.fieldRequired,
                    }),
                }}
              >
                {(field) => {
                  const isInvalid = isAuthFormFieldInvalid(field.state.meta);
                  return (
                    <Field data-invalid={isInvalid}>
                      <FieldLabel htmlFor="email">{localization.auth.email}</FieldLabel>
                      {session ? (
                        <Input
                          id="email"
                          name={field.name}
                          type="email"
                          autoComplete="email"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(event) => field.handleChange(event.target.value)}
                          placeholder={localization.auth.emailPlaceholder}
                          disabled={isPending}
                          required
                          aria-invalid={isInvalid}
                        />
                      ) : (
                        <Skeleton className="h-9 w-full" />
                      )}
                      <field.AuthFormFieldError />
                    </Field>
                  );
                }}
              </form.AppField>

              {/* A-34：说明确认邮件的真实收件箱（已验证账号 = 当前旧邮箱） */}
              <FieldDescription>
                {emailVerified
                  ? copy["changeEmail.confirmationGoesToCurrent"]
                  : copy["changeEmail.unverifiedNotice"]}
              </FieldDescription>

              {pendingNewEmail !== "" && (
                <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3">
                  <FieldDescription role="status">
                    {copy["changeEmail.sentToCurrent"]
                      .replace("{{email}}", confirmTarget)
                      .replace("{{newEmail}}", pendingNewEmail)}
                  </FieldDescription>
                  <p className="text-sm font-medium">{copy["changeEmail.pending"]}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="self-start"
                    disabled={isPending || isCoolingDown}
                    onClick={() => {
                      void changeEmail({
                        callbackURL: getViewURL(
                          baseURL,
                          basePaths.settings,
                          viewPaths.settings.account,
                        ),
                        newEmail: pendingNewEmail,
                      });
                    }}
                  >
                    {isCoolingDown
                      ? localization.auth.resendIn.replace("{{seconds}}", String(cooldown))
                      : copy["changeEmail.resend"]}
                  </Button>
                </div>
              )}
            </CardContent>

            <CardFooter>
              <form.AuthFormSubmitButton
                isPending={isPending}
                size="sm"
                disabled={isPending || !session}
              >
                {localization.settings.updateEmail}
              </form.AuthFormSubmitButton>
            </CardFooter>
          </Card>
        </form.AuthFormRoot>
      </form.AppForm>
    </div>
  );
}
