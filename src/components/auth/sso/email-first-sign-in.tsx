"use client";

import { useState } from "react";

import { useIsMutating } from "@tanstack/react-query";

import {
  getAuthCallbackURL,
  getAuthErrorCode,
  getAuthLinkURL,
  authMutationKeys,
  validateEmailAddress,
  validateStringLength,
} from "@better-auth-ui/core";
import {
  isPasskeyAutoFillEnabled,
  withPasskeyAutoFill,
} from "@better-auth-ui/core/plugins/passkey";
import { type SsoAuthClient, setSsoFallbackEmail } from "@better-auth-ui/core/plugins/sso";
import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username";
import {
  AuthPrompts,
  getAuthButtonKey,
  useAuth,
  useAuthPlugin,
  useFetchOptions,
  useSignInEmail,
} from "@better-auth-ui/react";
import { useSignInSso } from "@better-auth-ui/react/plugins/sso";
import { useSignInUsername } from "@better-auth-ui/react/plugins/username";
import { cn } from "cn";
import { Eye, EyeOff } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ssoPlugin } from "@/lib/auth/sso-plugin";
import { useSignInContinuation } from "@/lib/auth/use-sign-in-continuation";

import { isAuthFormFieldInvalid, useAuthForm } from "../auth-form";
import { LastUsedBadge } from "../last-login-method/last-used-badge";
import { ProviderButtons } from "../provider-buttons";
import { ReauthenticationNotice } from "../reauthentication";

export type EmailFirstSignInProps = {
  className?: string | undefined;
  socialLayout?: "auto" | "horizontal" | "vertical" | "grid" | undefined;
  socialPosition?: "top" | "bottom" | undefined;
};

/** Discover organization SSO by email, then expose configured fallback methods. */
export function EmailFirstSignIn({
  className,
  socialLayout,
  socialPosition = "bottom",
}: EmailFirstSignInProps) {
  const {
    authClient,
    basePaths,
    baseURL,
    emailAndPassword,
    localization,
    navigate,
    plugins,
    redirectTo,
    socialProviders,
    viewPaths,
    Link,
  } = useAuth();
  const { localization: ssoLocalization } = useAuthPlugin(ssoPlugin);
  const { fetchOptions, resetFetchOptions } = useFetchOptions();
  const continueSignIn = useSignInContinuation();

  // 单步合并登录：邮箱 + 密码同时可见；提交时先尝试组织 SSO，404 再走本地凭据
  const [step] = useState<"email" | "fallback">("fallback");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");

  const { mutateAsync: signInSso, isPending: isDiscovering } = useSignInSso(
    authClient as SsoAuthClient,
    {
      meta: { errorPresentation: "inline" },
      onError: (error) => {
        if (error.status === 404) {
          setSsoFallbackEmail(form.state.values.email);
          setDiscoveryError(ssoLocalization.noProvider);
          return;
        }
      },
    },
  );

  const { mutateAsync: signInUsername, isPending: isSigningInUsername } = useSignInUsername(
    authClient as unknown as UsernameAuthClient,
    { meta: { errorPresentation: "inline" } },
  );

  const { mutateAsync: signInEmail, isPending: isSigningIn } = useSignInEmail(authClient, {
    meta: { errorPresentation: "inline" },
    onError: () => resetFetchOptions(),
    onSuccess: (data) => continueSignIn(data),
  });

  const signInMutating = useIsMutating({
    mutationKey: authMutationKeys.signIn.all,
  });
  const isPending = signInMutating > 0 || isSigningInUsername || isDiscovering;
  const Captcha = plugins.find((plugin) => plugin.captchaComponent)?.captchaComponent;

  const passkeyAutoFill = isPasskeyAutoFillEnabled(plugins);
  const showSocialSeparator = emailAndPassword.enabled && !!socialProviders?.length;

  const form = useAuthForm({
    defaultValues: { email: "", password: "", rememberMe: false },
    onSubmit: async ({ value }) => {
      setDiscoveryError("");
      setSsoFallbackEmail(value.email);
      if (value.email.includes("@")) {
        try {
          await signInSso({
            callbackURL: getAuthCallbackURL(baseURL, redirectTo),
            email: value.email,
            loginHint: value.email,
          });
          return;
        } catch (error) {
          if ((error as { status?: number }).status !== 404) throw error;
        }
      }
      try {
        if (!value.email.includes("@")) {
          await signInUsername({
            username: value.email,
            password: value.password,
          });
          return;
        }
        await signInEmail({
          email: value.email,
          password: value.password,
          ...(emailAndPassword.rememberMe ? { rememberMe: value.rememberMe } : {}),
          fetchOptions,
        });
      } catch (error) {
        if (getAuthErrorCode(error) !== "EMAIL_NOT_VERIFIED") throw error;
        sessionStorage.setItem("better-auth-ui.verify-email", value.email);
        navigate({
          to: getAuthLinkURL(`${basePaths.auth}/${viewPaths.auth.verifyEmail}`, redirectTo),
        });
      }
    },
  });
  return (
    <Card className={cn("w-full max-w-sm", className)}>
      <AuthPrompts view="signIn" />
      <ReauthenticationNotice />
      <CardHeader>
        <CardTitle className="text-xl font-semibold">{localization.auth.signIn}</CardTitle>
        <CardDescription>{ssoLocalization.emailFirstDescription}</CardDescription>
      </CardHeader>

      <CardContent>
        <form.AppForm>
          {step === "email" ? (
            <form.AuthFormRoot serverErrorMessage={ssoLocalization.ssoUnavailable}>
              <FieldGroup>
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
                        <FieldLabel htmlFor="sso-email">{localization.auth.email}</FieldLabel>
                        <Input
                          id="sso-email"
                          name={field.name}
                          type="email"
                          autoComplete={withPasskeyAutoFill("email", passkeyAutoFill)}
                          autoFocus
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(event) => field.handleChange(event.target.value)}
                          placeholder={localization.auth.emailPlaceholder}
                          required
                          disabled={isPending}
                          aria-invalid={isInvalid}
                        />
                        <field.AuthFormFieldError />
                      </Field>
                    );
                  }}
                </form.AppField>

                {discoveryError && (
                  <FieldDescription role="alert" className="text-destructive">
                    {discoveryError}
                  </FieldDescription>
                )}

                <form.AuthFormServerError />

                <form.AuthFormSubmitButton isPending={isDiscovering} disabled={isPending}>
                  {ssoLocalization.continueWithEmail}
                </form.AuthFormSubmitButton>
              </FieldGroup>
            </form.AuthFormRoot>
          ) : (
            <div className="flex flex-col gap-4">
              {socialPosition === "top" && (
                <>
                  {!!socialProviders?.length && (
                    <ProviderButtons socialLayout={socialLayout} view="signIn" />
                  )}
                  {showSocialSeparator && <FieldSeparator>{localization.auth.or}</FieldSeparator>}
                </>
              )}

              {discoveryError && (
                <FieldDescription role="status">{discoveryError}</FieldDescription>
              )}

              {emailAndPassword.enabled && (
                <form.AuthFormRoot serverErrorMessage={localization.errors.generic}>
                  <FieldGroup>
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
                            <Input
                              id="email"
                              name={field.name}
                              type="text"
                              autoComplete={withPasskeyAutoFill("username", passkeyAutoFill)}
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(event) => field.handleChange(event.target.value)}
                              placeholder={localization.auth.emailPlaceholder}
                              required
                              disabled={isPending}
                              aria-invalid={isInvalid}
                            />
                            <field.AuthFormFieldError />
                          </Field>
                        );
                      }}
                    </form.AppField>

                    <form.AppField
                      name="password"
                      validators={{
                        onChange: ({ value }) =>
                          validateStringLength(value, {
                            maxLength: emailAndPassword.maxPasswordLength,
                            maxLengthMessage: localization.auth.tooLong.replace(
                              "{{max}}",
                              String(emailAndPassword.maxPasswordLength),
                            ),
                            minLength: emailAndPassword.minPasswordLength,
                            minLengthMessage: localization.auth.tooShort.replace(
                              "{{min}}",
                              String(emailAndPassword.minPasswordLength),
                            ),
                            requiredMessage: localization.auth.fieldRequired,
                          }),
                      }}
                    >
                      {(field) => {
                        const isInvalid = isAuthFormFieldInvalid(field.state.meta);
                        return (
                          <Field data-invalid={isInvalid}>
                            <FieldLabel htmlFor="password">{localization.auth.password}</FieldLabel>
                            <InputGroup>
                              <InputGroupInput
                                id="password"
                                name={field.name}
                                type={isPasswordVisible ? "text" : "password"}
                                autoComplete={withPasskeyAutoFill(
                                  "current-password",
                                  passkeyAutoFill,
                                )}
                                autoFocus
                                value={field.state.value}
                                onBlur={field.handleBlur}
                                onChange={(event) => field.handleChange(event.target.value)}
                                placeholder={localization.auth.passwordPlaceholder}
                                minLength={emailAndPassword.minPasswordLength}
                                maxLength={emailAndPassword.maxPasswordLength}
                                required
                                disabled={isPending}
                                aria-invalid={isInvalid}
                              />
                              <InputGroupAddon align="inline-end">
                                <InputGroupButton
                                  size="icon-xs"
                                  aria-label={
                                    isPasswordVisible
                                      ? localization.auth.hidePassword
                                      : localization.auth.showPassword
                                  }
                                  onClick={() => setIsPasswordVisible((visible) => !visible)}
                                >
                                  {isPasswordVisible ? <EyeOff /> : <Eye />}
                                </InputGroupButton>
                              </InputGroupAddon>
                            </InputGroup>
                            <field.AuthFormFieldError />
                          </Field>
                        );
                      }}
                    </form.AppField>

                    {emailAndPassword.rememberMe && (
                      <form.AppField name="rememberMe">
                        {(field) => (
                          <Field>
                            <div className="flex items-center gap-3">
                              <Checkbox
                                id="sso-remember-me"
                                name={field.name}
                                checked={field.state.value}
                                disabled={isPending}
                                onCheckedChange={(checked) => field.handleChange(checked === true)}
                              />
                              <FieldLabel
                                htmlFor="sso-remember-me"
                                className="cursor-pointer text-sm font-normal"
                              >
                                {localization.auth.rememberMe}
                              </FieldLabel>
                            </div>
                          </Field>
                        )}
                      </form.AppField>
                    )}

                    {Captcha && <div className="flex justify-center">{Captcha}</div>}

                    <form.AuthFormServerError />

                    <form.AuthFormSubmitButton
                      isPending={isSigningIn || isDiscovering}
                      disabled={isPending}
                    >
                      {localization.auth.signIn}
                      {/* A-60 平权：邮箱优先流程的第二步入的是密码登录，
                          与项目 SignIn 视图保持「最近使用」徽标一致 */}
                      <LastUsedBadge method="email" floating />
                    </form.AuthFormSubmitButton>
                  </FieldGroup>
                </form.AuthFormRoot>
              )}

              {plugins.flatMap((plugin) =>
                (plugin.authButtons ?? []).map((AuthButton) => (
                  <AuthButton key={getAuthButtonKey(plugin.id, AuthButton)} view="signIn" />
                )),
              )}

              {socialPosition === "bottom" && (
                <>
                  {showSocialSeparator && <FieldSeparator>{localization.auth.or}</FieldSeparator>}
                  {!!socialProviders?.length && (
                    <ProviderButtons socialLayout={socialLayout} view="signIn" />
                  )}
                </>
              )}
            </div>
          )}
        </form.AppForm>
      </CardContent>

      {emailAndPassword.enabled && (
        <CardFooter className="flex-col gap-3">
          {step === "fallback" && emailAndPassword.forgotPassword && (
            <Link
              href={`${basePaths.auth}/${viewPaths.auth.forgotPassword}`}
              className="text-sm underline-offset-4 hover:underline"
            >
              {localization.auth.forgotPasswordLink}
            </Link>
          )}
          <FieldDescription className="text-center">
            {localization.auth.needToCreateAnAccount}{" "}
            <Link
              href={`${basePaths.auth}/${viewPaths.auth.signUp}`}
              className="underline underline-offset-4"
            >
              {localization.auth.signUp}
            </Link>
          </FieldDescription>
        </CardFooter>
      )}
    </Card>
  );
}
