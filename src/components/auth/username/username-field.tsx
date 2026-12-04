"use client";

import { useState } from "react";

import { useDebouncer } from "@tanstack/react-pacer";

import { getFormFieldErrors } from "@better-auth-ui/core";
import {
  type UsernameAuthClient,
  type UsernameLocalization,
  usernameLocalization,
} from "@better-auth-ui/core/plugins/username";
import { useAuth } from "@better-auth-ui/react";
import { useIsUsernameAvailable } from "@better-auth-ui/react/plugins/username";
import { Check, X } from "lucide-react";

import type { AdditionalFieldProps } from "@/components/auth/additional-field";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "@/lib/auth/username-policy";

/** 查重请求的防抖间隔（毫秒） */
const AVAILABILITY_DEBOUNCE_MS = 500;

/**
 * `username` 附加字段的渲染器（官方 username 模块对应组件）。
 *
 * 负责三件事：
 * - 长度约束（`USERNAME_MIN_LENGTH` / `USERNAME_MAX_LENGTH`，与服务端插件同源）；
 * - 可用性即时查重（`isUsernameAvailable` 端点，500ms 防抖，仅在后端可用时生效）；
 * - 浏览器原生校验（required/minLength/maxLength）的中文化提示。
 *
 * `isInvalid` 只反映表单校验状态：可用性反馈用图标 + `aria-label` 表达，
 * 不把「已被占用」塞进 invalid 态（否则用户改完一个字就被标红）。
 *
 * @remarks 插件实例（长度/前缀/文案）通过 `useAuth().plugins` 按 id 读取，
 * 而非 `useAuthPlugin(usernamePlugin)`——后者会与 `@/lib/auth/username-plugin`
 * 形成循环依赖（插件工厂 import 本组件）。读不到时回退官方英文默认值，
 * 组件仍可独立渲染（单测/未注册插件的宿主）。
 */
export function UsernameField({
  name,
  field,
  value,
  onBlur,
  onChange,
  isInvalid,
  errors,
  isPending,
}: AdditionalFieldProps) {
  const { authClient, localization: authLocalization, plugins } = useAuth<UsernameAuthClient>();

  const pluginInstance = plugins.find((plugin) => plugin.id === "username");
  const pluginLocalization = (pluginInstance?.localization ??
    usernameLocalization) as UsernameLocalization;
  const usernamePrefix = (pluginInstance as { usernamePrefix?: string } | undefined)
    ?.usernamePrefix;

  const currentUsername = typeof field.defaultValue === "string" ? field.defaultValue : "";
  const username = typeof value === "string" ? value : "";
  const [nativeError, setNativeError] = useState<string>();
  const fieldErrors = getFormFieldErrors(errors ?? []);

  const {
    mutate: requestAvailability,
    data: availability,
    error: availabilityError,
    reset: resetAvailability,
  } = useIsUsernameAvailable(authClient, { onError: () => {} });

  const debouncer = useDebouncer(
    (next: string) => {
      const trimmed = next.trim();
      if (!trimmed || trimmed === currentUsername) {
        resetAvailability();
        return;
      }

      requestAvailability({ username: trimmed });
    },
    { wait: AVAILABILITY_DEBOUNCE_MS },
  );

  function handleChange(next: string) {
    onChange(next === "" ? null : next);
    setNativeError(undefined);
    resetAvailability();
    debouncer.maybeExecute(next);
  }

  const isCheckingAvailability = username.trim().length > 0 && username.trim() !== currentUsername;

  return (
    <Field data-invalid={isInvalid || !!nativeError}>
      <FieldLabel htmlFor={name}>{field.label}</FieldLabel>

      <InputGroup>
        {usernamePrefix ? (
          <InputGroupAddon align="inline-start">{usernamePrefix}</InputGroupAddon>
        ) : null}

        <InputGroupInput
          id={name}
          name={name}
          type="text"
          autoComplete="username"
          minLength={USERNAME_MIN_LENGTH}
          maxLength={USERNAME_MAX_LENGTH}
          disabled={isPending}
          required={field.required}
          readOnly={field.readOnly}
          value={username}
          onBlur={onBlur}
          onChange={(event) => {
            handleChange(event.target.value);
          }}
          onInvalid={(event) => {
            event.preventDefault();
            const el = event.target as HTMLInputElement;
            const message = el.validity.valueMissing
              ? authLocalization.auth.fieldRequired
              : el.validity.tooShort
                ? authLocalization.auth.tooShort.replace("{{min}}", String(USERNAME_MIN_LENGTH))
                : authLocalization.auth.tooLong.replace("{{max}}", String(USERNAME_MAX_LENGTH));
            setNativeError(message);
          }}
          aria-invalid={isInvalid || !!nativeError}
          placeholder={field.placeholder}
        />

        {isCheckingAvailability ? (
          <InputGroupAddon
            align="inline-end"
            aria-label={
              availability?.available
                ? pluginLocalization.usernameAvailable
                : availability?.available === false
                  ? pluginLocalization.usernameTaken
                  : undefined
            }
          >
            {availability?.available ? (
              <Check className="size-4 text-foreground" />
            ) : availabilityError || availability?.available === false ? (
              <X className="size-4 text-destructive" />
            ) : (
              <Spinner />
            )}
          </InputGroupAddon>
        ) : null}
      </InputGroup>

      <FieldError errors={fieldErrors}>{nativeError}</FieldError>
    </Field>
  );
}
