"use client";

import { Eye, EyeOff } from "lucide-react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";

export type PasswordInputProps = {
  id: string;
  name: string;
  value: string;
  visible: boolean;
  onChange: (value: string) => void;
  onVisibleChange: (visible: boolean) => void;
  hidePasswordLabel: string;
  showPasswordLabel: string;
  autoComplete?: string | undefined;
  onBlur?: (() => void) | undefined;
  placeholder?: string | undefined;
  required?: boolean | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
};

/**
 * Password input with a visibility toggle.
 *
 * Shared by the sign-in and sign-up views so the toggle's labels, focus
 * treatment, and input attributes stay identical across both forms.
 *
 * @returns The password input group element
 */
export function PasswordInput({
  id,
  name,
  value,
  visible,
  onChange,
  onVisibleChange,
  hidePasswordLabel,
  showPasswordLabel,
  autoComplete,
  onBlur,
  placeholder,
  required,
  minLength,
  maxLength,
  disabled,
  invalid,
}: PasswordInputProps) {
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        disabled={disabled}
        aria-invalid={invalid}
      />

      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={visible ? hidePasswordLabel : showPasswordLabel}
          title={visible ? hidePasswordLabel : showPasswordLabel}
          onClick={() => onVisibleChange(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
