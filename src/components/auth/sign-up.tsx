"use client";

import { useMemo, useState } from "react";

import { useIsMutating } from "@tanstack/react-query";

import {
  type AdditionalFieldFormValues,
  authMutationKeys,
  getAdditionalFieldDefaultValues,
  getAdditionalFieldSubmitValues,
  getAuthCallbackURL,
  getAuthLinkURL,
  isPasswordCompromisedError,
  validateEmailAddress,
  validateMatchingValue,
  validateStringLength,
} from "@better-auth-ui/core";
import { AuthPrompts, useAuth, useFetchOptions, useSignUpEmail } from "@better-auth-ui/react";
import { cn } from "cn";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { signUpVerificationSegment } from "./auth-capabilities";
import { getAuthAdditionalFieldValidators, isAuthFormFieldInvalid, useAuthForm } from "./auth-form";
import { PasswordInput } from "./password-input";
import { PasswordStrengthMeter } from "./password-strength-meter";
import { ProviderButtons, type SocialLayout } from "./provider-buttons";

export type SignUpProps = {
  className?: string | undefined;
  socialLayout?: SocialLayout | undefined;
  socialPosition?: "top" | "bottom" | undefined;
  /**
   * Runs instead of the post-sign-up redirect, but only when the sign-up
   * created an immediately usable session. Email verification still takes
   * priority, and social sign-ups are unaffected.
   */
  onSignUpSuccess?: () => void;
};

/**
 * 从注册提交载荷中剔除「留空」的可选附加字段。
 *
 * @remarks
 * 官方 `getAdditionalFieldSubmitValues` 会把未填写字段显式置为 `null`、把空串
 * 原样透传（`value ?? null`），而 better-auth 的插件字段校验既不接受 `null`
 * 也不接受空串：username 插件对 `""` 直接回 `USERNAME_TOO_SHORT`，对 `null`
 * 报类型错误，注册整体 400。可选字段的「未填写」语义应与「不提交」等价，
 * 故统一剔除 `null` / 空串；必填字段在表单校验层已被拦截，不会走到这里。
 *
 * @param values - 官方映射后的附加字段值
 * @returns 去除空串与 null 后的载荷
 */
function omitEmptyAdditionalFieldValues(
  values: AdditionalFieldFormValues,
): AdditionalFieldFormValues {
  return Object.fromEntries(
    Object.entries(values).filter(([, fieldValue]) => fieldValue !== "" && fieldValue !== null),
  ) as AdditionalFieldFormValues;
}

/**
 * Renders a sign-up form with name, email, and password fields, optional social provider buttons, and submission handling.
 *
 * Submits credentials to the configured auth client and handles the response:
 * - If email verification is required, shows a notification and navigates to sign-in
 * - On success, refreshes the session and navigates to the configured redirect path
 * - On failure, displays error toasts
 * - Manages a pending state while the request is in-flight
 *
 * @remarks **定制点（相对 @better-auth-ui/react 1.7.32 registry 复制件）**：
 * 要求邮箱验证时的落点段由 `signUpVerificationSegment(capabilities, viewPaths.auth.verifyEmail)`
 * 决定——邮件可投递走官方 `verify-email`，不可投递落业务 `register-result` 结果页。
 * 原因：A-01 注册闭环（服务端未建会话时绝不能跳 `redirectTo`），且无投递能力时
 * 不能把用户留在「邮件已在路上」的假承诺里（A-41 假能力）。上游版本变化时，
 * 若官方自行处理该分流，应回归上游实现并删除本定制。
 *
 * @param className - Additional CSS classes applied to the outer container
 * @param socialLayout - Social layout to apply to the component
 * @param socialPosition - Social position to apply to the component
 * @param onSignUpSuccess - Replaces the post-sign-up redirect when the new account is immediately usable
 * @returns The sign-up form React element.
 */
export function SignUp({
  className,
  socialLayout,
  socialPosition = "bottom",
  onSignUpSuccess,
}: SignUpProps) {
  const {
    additionalFields,
    authClient,
    basePaths,
    baseURL,
    capabilities,
    emailAndPassword,
    localization,
    plugins,
    redirectTo,
    socialProviders,
    viewPaths,
    navigate,
    Link,
  } = useAuth();

  const { fetchOptions, resetFetchOptions } = useFetchOptions();

  const { mutateAsync: signUpEmail } = useSignUpEmail(authClient, {
    onError: (error) => {
      // The haveIBeenPwned plugin rejects on the password itself,
      // so it belongs against the field rather than in a toast.
      if (isPasswordCompromisedError(error)) {
        setIsCompromised(true);
      }

      form.setFieldValue("password", "");
      form.setFieldValue("confirmPassword", "");
      resetFetchOptions();
    },
    onSuccess: (_data, { email }) => {
      if (emailAndPassword?.requireEmailVerification) {
        sessionStorage.setItem("better-auth-ui.verify-email", email);
        navigate({
          to: getAuthLinkURL(
            `${basePaths.auth}/${signUpVerificationSegment(capabilities, viewPaths.auth.verifyEmail)}`,
            redirectTo,
          ),
        });
      } else if (onSignUpSuccess) {
        onSignUpSuccess();
      } else {
        navigate({ to: redirectTo });
      }
    },
  });

  const signInMutating = useIsMutating({
    mutationKey: authMutationKeys.signIn.all,
  });
  const signUpMutating = useIsMutating({
    mutationKey: authMutationKeys.signUp.all,
  });
  const isPending = signInMutating + signUpMutating > 0;

  const Captcha = plugins.find((plugin) => plugin.captchaComponent)?.captchaComponent;

  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isConfirmPasswordVisible, setIsConfirmPasswordVisible] = useState(false);

  const [isCompromised, setIsCompromised] = useState(false);
  const signUpFields = useMemo(
    () => additionalFields?.filter((field) => field.signUp) ?? [],
    [additionalFields],
  );
  const form = useAuthForm({
    defaultValues: {
      additionalFields: getAdditionalFieldDefaultValues(signUpFields),
      confirmPassword: "",
      email: "",
      name: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      try {
        await signUpEmail({
          name: emailAndPassword?.name === false ? "" : value.name,
          email: value.email.trim(),
          password: value.password,
          ...omitEmptyAdditionalFieldValues(
            getAdditionalFieldSubmitValues(signUpFields, value.additionalFields),
          ),
          callbackURL: getAuthCallbackURL(baseURL, redirectTo),
          fetchOptions,
        });
      } catch {
        // The mutation reports the error through its configured handler.
      }
    },
  });

  const showSeparator = emailAndPassword?.enabled && socialProviders && socialProviders.length > 0;

  return (
    <Card className={cn("w-full max-w-sm", className)}>
      <AuthPrompts view="signUp" />
      <CardHeader>
        <CardTitle className="text-xl font-semibold">{localization.auth.signUp}</CardTitle>
      </CardHeader>

      <CardContent>
        <div className="flex flex-col gap-6">
          {socialPosition === "top" && (
            <>
              {socialProviders && socialProviders.length > 0 && (
                <ProviderButtons socialLayout={socialLayout} view="signUp" />
              )}

              {showSeparator && (
                <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card text-xs flex items-center">
                  {localization.auth.or}
                </FieldSeparator>
              )}
            </>
          )}

          {emailAndPassword?.enabled && (
            <form.AppForm>
              <form.AuthFormRoot>
                <FieldGroup>
                  {emailAndPassword.name !== false && (
                    <form.AppField
                      name="name"
                      validators={{
                        onChange: ({ value }) =>
                          validateStringLength(value, {
                            requiredMessage: localization.auth.fieldRequired,
                            trim: true,
                          }),
                      }}
                    >
                      {(field) => {
                        const isInvalid = isAuthFormFieldInvalid(field.state.meta);

                        return (
                          <Field data-invalid={isInvalid}>
                            <FieldLabel htmlFor="name">{localization.auth.name}</FieldLabel>

                            <Input
                              id="name"
                              name={field.name}
                              type="text"
                              autoComplete="name"
                              placeholder={localization.auth.namePlaceholder}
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
                  )}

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
                            type="email"
                            autoComplete="email"
                            placeholder={localization.auth.emailPlaceholder}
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

                  {signUpFields.map(
                    (configuredField) =>
                      configuredField.signUp === "above" && (
                        <form.AppField
                          key={configuredField.name}
                          name={`additionalFields.${configuredField.name}`}
                          validators={getAuthAdditionalFieldValidators(
                            configuredField,
                            localization.auth.fieldRequired,
                          )}
                        >
                          {(field) => (
                            <field.AuthFormAdditionalField
                              field={configuredField}
                              isPending={isPending}
                              optionalLabel={localization.auth.optional}
                            />
                          )}
                        </form.AppField>
                      ),
                  )}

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
                      const isInvalid = isAuthFormFieldInvalid(field.state.meta) || isCompromised;

                      return (
                        <Field data-invalid={isInvalid}>
                          <FieldLabel htmlFor="password">{localization.auth.password}</FieldLabel>

                          <PasswordInput
                            id="password"
                            name={field.name}
                            value={field.state.value}
                            visible={isPasswordVisible}
                            onVisibleChange={setIsPasswordVisible}
                            onChange={(value) => {
                              field.handleChange(value);
                              setIsCompromised(false);
                            }}
                            onBlur={field.handleBlur}
                            autoComplete="new-password"
                            placeholder={localization.auth.passwordPlaceholder}
                            required
                            minLength={emailAndPassword?.minPasswordLength}
                            maxLength={emailAndPassword?.maxPasswordLength}
                            disabled={isPending}
                            invalid={isInvalid}
                            hidePasswordLabel={localization.auth.hidePassword}
                            showPasswordLabel={localization.auth.showPassword}
                          />

                          {isCompromised ? (
                            <FieldError>{localization.auth.passwordCompromised}</FieldError>
                          ) : (
                            <field.AuthFormFieldError />
                          )}

                          <PasswordStrengthMeter password={field.state.value} />
                        </Field>
                      );
                    }}
                  </form.AppField>

                  {emailAndPassword?.confirmPassword && (
                    <form.AppField
                      name="confirmPassword"
                      validators={{
                        onChangeListenTo: ["password"],
                        onChange: ({ fieldApi, value }) =>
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
                          }) ??
                          validateMatchingValue(
                            value,
                            fieldApi.form.getFieldValue("password"),
                            localization.auth.passwordsDoNotMatch,
                          ),
                      }}
                    >
                      {(field) => {
                        const isInvalid = isAuthFormFieldInvalid(field.state.meta);

                        return (
                          <Field data-invalid={isInvalid}>
                            <FieldLabel htmlFor="confirmPassword">
                              {localization.auth.confirmPassword}
                            </FieldLabel>

                            <PasswordInput
                              id="confirmPassword"
                              name={field.name}
                              value={field.state.value}
                              visible={isConfirmPasswordVisible}
                              onVisibleChange={setIsConfirmPasswordVisible}
                              onChange={(value) => field.handleChange(value)}
                              onBlur={field.handleBlur}
                              autoComplete="new-password"
                              placeholder={localization.auth.confirmPasswordPlaceholder}
                              required
                              minLength={emailAndPassword?.minPasswordLength}
                              maxLength={emailAndPassword?.maxPasswordLength}
                              disabled={isPending}
                              invalid={isInvalid}
                              hidePasswordLabel={localization.auth.hidePassword}
                              showPasswordLabel={localization.auth.showPassword}
                            />

                            <field.AuthFormFieldError />
                          </Field>
                        );
                      }}
                    </form.AppField>
                  )}

                  {signUpFields.map(
                    (configuredField) =>
                      configuredField.signUp !== "above" && (
                        <form.AppField
                          key={configuredField.name}
                          name={`additionalFields.${configuredField.name}`}
                          validators={getAuthAdditionalFieldValidators(
                            configuredField,
                            localization.auth.fieldRequired,
                          )}
                        >
                          {(field) => (
                            <field.AuthFormAdditionalField
                              field={configuredField}
                              isPending={isPending}
                              optionalLabel={localization.auth.optional}
                            />
                          )}
                        </form.AppField>
                      ),
                  )}

                  {Captcha && <div className="flex justify-center">{Captcha}</div>}

                  <div className="flex flex-col gap-3">
                    <form.AuthFormSubmitButton disabled={isPending}>
                      {localization.auth.signUp}
                    </form.AuthFormSubmitButton>

                    {plugins.flatMap((plugin) =>
                      (plugin.authButtons ?? []).map((AuthButton, index) => (
                        <AuthButton key={`${plugin.id}-${index.toString()}`} view="signUp" />
                      )),
                    )}
                  </div>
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
                <ProviderButtons socialLayout={socialLayout} view="signUp" />
              )}
            </>
          )}
        </div>

        {emailAndPassword?.enabled && (
          <div className="flex flex-col gap-3 items-center w-full mt-4">
            <FieldDescription className="text-center">
              {localization.auth.alreadyHaveAnAccount}{" "}
              <Link
                href={getAuthLinkURL(`${basePaths.auth}/${viewPaths.auth.signIn}`, redirectTo)}
                className="underline underline-offset-4"
              >
                {localization.auth.signIn}
              </Link>
            </FieldDescription>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
