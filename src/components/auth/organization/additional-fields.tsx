"use client";

import type { ComponentType, ReactNode } from "react";

import { type AdditionalField } from "@better-auth-ui/core";

import { getAuthAdditionalFieldValidators } from "../auth-form";

/** `form.AppField` 渲染出的字段句柄。 */
interface AdditionalFieldHandle {
  AuthFormAdditionalField: ComponentType<{
    field: AdditionalField;
    isPending: boolean;
    optionalLabel: ReactNode;
  }>;
}

/** TanStack Form 的最小结构（仅本组件用到的部分）。 */
interface AdditionalFieldsForm {
  AppField: ComponentType<{
    name: string;
    validators: Record<string, unknown>;
    children: (field: AdditionalFieldHandle) => ReactNode;
  }>;
}

/**
 * 组织附加字段组（邀请成员 / 组织资料共用）。
 *
 * @param props - 组件属性
 * @returns 字段组 JSX
 */
export function AdditionalFields({
  form,
  fields,
  disabled,
  requiredLabel,
  optionalLabel,
}: {
  form: AdditionalFieldsForm;
  fields: AdditionalField[];
  disabled: boolean;
  requiredLabel: string;
  optionalLabel: ReactNode;
}): ReactNode {
  return (
    <>
      {fields.map((configuredField) => {
        const { onChange, onChangeAsync, onChangeAsyncDebounceMs } =
          getAuthAdditionalFieldValidators(configuredField, requiredLabel);
        return (
          <form.AppField
            key={configuredField.name}
            name={`additionalFields.${configuredField.name}`}
            validators={{
              onChange,
              ...(onChangeAsync !== undefined && onChangeAsyncDebounceMs !== undefined
                ? { onChangeAsync, onChangeAsyncDebounceMs }
                : {}),
            }}
          >
            {(field) => (
              <field.AuthFormAdditionalField
                field={configuredField}
                isPending={disabled}
                optionalLabel={optionalLabel}
              />
            )}
          </form.AppField>
        );
      })}
    </>
  );
}
