"use client";

import { useState } from "react";

import { useIsMutating } from "@tanstack/react-query";

import {
  authMutationKeys,
  getAuthErrorCode,
  getAuthLinkURL,
  validateEmailAddress,
  validateStringLength,
} from "@better-auth-ui/core";
import {
  isPasskeyAutoFillEnabled,
  withPasskeyAutoFill,
} from "@better-auth-ui/core/plugins/passkey";
import {
  type UsernameAuthClient,
  type UsernameLocalization,
  usernameLocalization as usernameLocalizationDefaults,
} from "@better-auth-ui/core/plugins/username";
import { AuthPrompts, useAuth, useFetchOptions, useSignInEmail } from "@better-auth-ui/react";
import { useSignInUsername } from "@better-auth-ui/react/plugins/username";
import { cn } from "cn";
import { Eye, EyeOff } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useSignInContinuation } from "@/lib/auth/use-sign-in-continuation";

import { isAuthFormFieldInvalid, useAuthForm } from "../auth-form";
import { LastUsedBadge } from "../last-login-method/last-used-badge";
import { ProviderButtons, type SocialLayout } from "../provider-buttons";
import { ReauthenticationNotice } from "../reauthentication";

export type SignInUsernameProps = {
  className?: string | undefined;
  socialLayout?: SocialLayout | undefined;
  socialPosition?: "top" | "bottom" | undefined;
};

/**
 * 用户名/邮箱双通道登录表单（better-auth-ui username 模块的登录视图）。
 *
 * 与内置 `SignIn` 的唯一行为差异：标识输入框接受「邮箱或用户名」——
 * 含 `@` 走 `signIn.email`，否则走 username 插件的 `signIn.username`。
 * 其余（记住我、验证码、通行密钥自动填充、二次验证续跳、最近登录方式徽标）
 * 与内置登录视图逐项一致。
 *
 * @remarks 该组件由 `@/lib/auth/username-plugin` 注册为 `views.auth.signIn`，
 * 经 `<Auth view="signIn" />` 生效；username 插件未注册时内置 `SignIn` 生效。
 *
 * @param className - 卡片附加类名
 * @param socialLayout - 社交登录按钮布局
 * @param socialPosition - 社交登录区域位置（默认底部）
 * @returns 登录视图 React 元素
 */
export function SignInUsername({
  className,
  socialLayout,
  socialPosition = "bottom",
}: SignInUsernameProps) {
  const {
    authClient,
    basePaths,
    emailAndPassword,
    localization,
    plugins,
    socialProviders,
    redirectTo,
    viewPaths,
    navigate,
    Link,
  } = useAuth<UsernameAuthClient>();

  const { fetchOptions, resetFetchOptions } = useFetchOptions();
  const continueSignIn = useSignInContinuation();

  const usernamePluginInstance = plugins.find((plugin) => plugin.id === "username");
  const usernameLabels: UsernameLocalization = (usernamePluginInstance?.localization ??
    usernameLocalizationDefaults) as UsernameLocalization;

  const { mutateAsync: signInEmail, isPending: isSignInEmailPending } = useSignInEmail(authClient, {
    meta: { errorPresentation: "inline" },
    onError: () => {
      form.setFieldValue("password", "");
      resetFetchOptions();
    },
    onSuccess: (data) => continueSignIn(data),
  });

  const { mutateAsync: signInUsername, isPending: isSignInUsernamePending } = useSignInUsername(
    authClient,
    {
      meta: { errorPresentation: "inline" },
      onError: () => {
        form.setFieldValue("password", "");
        resetFetchOptions();
      },
      onSuccess: (data) => continueSignIn(data),
    },
  );

  const signInMutating = useIsMutating({ mutationKey: authMutationKeys.signIn.all });
  const signUpMutating = useIsMutating({ mutationKey: authMutationKeys.signUp.all });
  const isPending = signInMutating + signUpMutating > 0;
  const isSignInPending = isSignInEmailPending || isSignInUsernamePending;

  const Captcha = plugins.find((plugin) => plugin.captchaComponent)?.captchaComponent;

  const passkeyAutoFill = isPasskeyAutoFillEnabled(plugins);

  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const form = useAuthForm({
    defaultValues: { identifier: "", password: "", rememberMe: false },
    onSubmit: async ({ value }) => {
      const identifier = value.identifier.trim();
      const isEmail = identifier.includes("@");

      try {
        const params = {
          password: value.password,
          ...(emailAndPassword?.rememberMe ? { rememberMe: value.rememberMe } : {}),
          fetchOptions,
        };

        if (isEmail) {
          await signInEmail({ ...params, email: identifier });
        } else {
          await signInUsername({ ...params, username: identifier });
        }
      } catch (error) {
        if (getAuthErrorCode(error) !== "EMAIL_NOT_VERIFIED") throw error;

        // 邮箱未验证：把标识带回验证页（用户名登录不会触发该错误码）
        if (isEmail) {
          sessionStorage.setItem("better-auth-ui.verify-email", identifier);
        } else {
          sessionStorage.removeItem("better-auth-ui.verify-email");
        }

        navigate({
          to: getAuthLinkURL(`${basePaths.auth}/${viewPaths.auth.verifyEmail}`, redirectTo),
        });
      }
    },
  });

  const showSeparator = emailAndPassword?.enabled && socialProviders && socialProviders.length > 0;

  return (
    <Card className={cn("w-full max-w-sm", className)}>
      <AuthPrompts view="signIn" />
      <ReauthenticationNotice />
      <CardHeader>
        <CardTitle className="text-xl font-semibold">{localization.auth.signIn}</CardTitle>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-6">
          {socialPosition === "top" && (
            <>
              {socialProviders && socialProviders.length > 0 && (
                <ProviderButtons socialLayout={socialLayout} view="signIn" />
              )}

              {showSeparator && (
                <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card m-0 text-xs flex items-center">
                  {localization.auth.or}
                </FieldSeparator>
              )}
            </>
          )}

          {emailAndPassword?.enabled && (
            <form.AppForm>
              <form.AuthFormRoot serverErrorMessage={localization.errors.generic}>
                <FieldGroup>
                  <form.AppField
                    name="identifier"
                    validators={{
                      onChange: ({ value }) =>
                        value.includes("@")
                          ? validateEmailAddress(value, {
                              invalidMessage: localization.auth.invalidEmail,
                              requiredMessage: localization.auth.fieldRequired,
                            })
                          : validateStringLength(value, {
                              requiredMessage: localization.auth.fieldRequired,
                              trim: true,
                            }),
                    }}
                  >
                    {(field) => {
                      const isInvalid = isAuthFormFieldInvalid(field.state.meta);
                      return (
                        <Field data-invalid={isInvalid}>
                          <FieldLabel htmlFor="identifier">{usernameLabels.username}</FieldLabel>

                          <Input
                            id="identifier"
                            name={field.name}
                            type="text"
                            autoComplete={withPasskeyAutoFill("username", passkeyAutoFill)}
                            placeholder={usernameLabels.usernameOrEmailPlaceholder}
                            required
                            disabled={isPending}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(event) => field.handleChange(event.target.value)}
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
                          maxLength: emailAndPassword?.maxPasswordLength,
                          maxLengthMessage: localization.auth.tooLong.replace(
                            "{{max}}",
                            String(emailAndPassword?.maxPasswordLength),
                          ),
                          minLength: emailAndPassword?.minPasswordLength,
                          minLengthMessage: localization.auth.tooShort.replace(
                            "{{min}}",
                            String(emailAndPassword?.minPasswordLength),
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
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(event) => field.handleChange(event.target.value)}
                              placeholder={localization.auth.passwordPlaceholder}
                              required
                              minLength={emailAndPassword?.minPasswordLength}
                              maxLength={emailAndPassword?.maxPasswordLength}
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
                                title={
                                  isPasswordVisible
                                    ? localization.auth.hidePassword
                                    : localization.auth.showPassword
                                }
                                onClick={() => {
                                  setIsPasswordVisible((visible) => !visible);
                                }}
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
                        <Field className="my-1">
                          <div className="flex items-center gap-3">
                            <Checkbox
                              id="rememberMe"
                              name={field.name}
                              checked={field.state.value}
                              disabled={isPending}
                              onCheckedChange={(checked) => field.handleChange(checked === true)}
                            />

                            <FieldLabel
                              htmlFor="rememberMe"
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

                  <div className="flex flex-col gap-3">
                    <form.AuthFormSubmitButton
                      isPending={isSignInPending}
                      className="relative overflow-visible"
                      disabled={isPending}
                    >
                      {localization.auth.signIn}

                      <LastUsedBadge method={["email", "username"]} floating />
                    </form.AuthFormSubmitButton>

                    {plugins.flatMap((plugin) =>
                      (plugin.authButtons ?? []).map((AuthButton, index) => (
                        <AuthButton key={`${plugin.id}-${index.toString()}`} view="signIn" />
                      )),
                    )}
                  </div>

                  <form.AuthFormServerError />
                </FieldGroup>
              </form.AuthFormRoot>
            </form.AppForm>
          )}

          {socialPosition === "bottom" && (
            <>
              {showSeparator && (
                <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card text-xs flex items-center">
                  {localization.auth.or}
                </FieldSeparator>
              )}

              {socialProviders && socialProviders.length > 0 && (
                <ProviderButtons socialLayout={socialLayout} view="signIn" />
              )}
            </>
          )}
        </div>

        <div className="flex flex-col gap-3 items-center w-full mt-4">
          {emailAndPassword?.enabled && emailAndPassword?.forgotPassword && (
            <Link
              href={`${basePaths.auth}/${viewPaths.auth.forgotPassword}`}
              className="self-center text-sm underline-offset-4 hover:underline"
            >
              {localization.auth.forgotPasswordLink}
            </Link>
          )}

          {emailAndPassword?.enabled && (
            <FieldDescription className="text-center">
              {localization.auth.needToCreateAnAccount}{" "}
              <Link
                href={`${basePaths.auth}/${viewPaths.auth.signUp}`}
                className="underline underline-offset-4"
              >
                {localization.auth.signUp}
              </Link>
            </FieldDescription>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
