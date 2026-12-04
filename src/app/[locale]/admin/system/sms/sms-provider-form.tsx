"use client";

import { useState } from "react";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { asEnum } from "@/db/rows";
import { smsMethodValues, smsScenarioValues, type SmsScenario } from "@/db/schema/sms-providers";

/** 表单值（priority 以字符串承载，提交前转数值；secret 留空 = 保持现有密钥） */
export interface SmsProviderFormValues {
  id?: string;
  name: string;
  endpoint: string;
  method: "POST" | "GET";
  accessKeyId: string;
  secret: string;
  signName: string;
  templateCode: string;
  scenario: SmsScenario;
  priority: string;
}

/** 空表单（新建态） */
export const EMPTY_SMS_PROVIDER_FORM: SmsProviderFormValues = {
  name: "",
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST",
  accessKeyId: "",
  secret: "",
  signName: "",
  templateCode: "",
  scenario: "verify",
  priority: "100",
};

/** 表单组件属性 */
export interface SmsProviderFormProps {
  /** 初始值（编辑态来自列表行） */
  initial: SmsProviderFormValues;
  /** 是否编辑态（决定标题与密钥提示） */
  editing: boolean;
  /** 提交中 */
  pending: boolean;
  /** 提交回调（页面负责校验与持久化） */
  onSubmit: (values: SmsProviderFormValues) => void;
  /** 取消回调 */
  onCancel: () => void;
}

/** 场景 → 字典键 */
const SCENARIO_LABEL_KEYS = {
  login: "scenarioLogin",
  verify: "scenarioVerify",
  "change-phone": "scenarioChangePhone",
  reset: "scenarioReset",
} as const;

/**
 * 短信供应商表单（受控，保存逻辑由页面注入）。
 *
 * @param props - 初始值、编辑态、提交回调
 * @returns 表单卡片 JSX
 */
// oxlint-disable-next-line max-lines-per-function -- 供应商表单 JSX（字段较多）
export function SmsProviderForm({
  initial,
  editing,
  pending,
  onSubmit,
  onCancel,
}: SmsProviderFormProps) {
  const content = useIntlayer("admin-sms");
  const [values, setValues] = useState<SmsProviderFormValues>(initial);

  const update = <K extends keyof SmsProviderFormValues>(
    key: K,
    value: SmsProviderFormValues[K],
  ) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold">
          {editing ? content.formEditTitle : content.formCreateTitle}
        </h2>

        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit(values);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-name">{content.fieldName}</Label>
            <Input
              id="sms-name"
              value={values.name}
              onChange={(event) => update("name", event.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-endpoint">{content.fieldEndpoint}</Label>
            <Input
              id="sms-endpoint"
              value={values.endpoint}
              onChange={(event) => update("endpoint", event.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-ak">{content.fieldAccessKeyId}</Label>
            <Input
              id="sms-ak"
              value={values.accessKeyId}
              autoComplete="off"
              onChange={(event) => update("accessKeyId", event.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-secret">{content.fieldSecret}</Label>
            <Input
              id="sms-secret"
              type="password"
              autoComplete="new-password"
              value={values.secret}
              onChange={(event) => update("secret", event.target.value)}
              required={!editing}
            />
            <p className="text-muted-foreground text-xs">{content.fieldSecretHint}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-sign">{content.fieldSignName}</Label>
            <Input
              id="sms-sign"
              value={values.signName}
              onChange={(event) => update("signName", event.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-template">{content.fieldTemplateCode}</Label>
            <Input
              id="sms-template"
              value={values.templateCode}
              onChange={(event) => update("templateCode", event.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-scenario">{content.fieldScenario}</Label>
            <select
              id="sms-scenario"
              name="scenario"
              className="border-input h-9 rounded-md border bg-transparent px-3 text-base sm:text-sm"
              value={values.scenario}
              onChange={(event) =>
                update("scenario", asEnum(event.target.value, smsScenarioValues, "verify"))
              }
            >
              {smsScenarioValues.map((scenario) => (
                <option key={scenario} value={scenario}>
                  {content[SCENARIO_LABEL_KEYS[scenario]]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-method">{content.fieldMethod}</Label>
            <select
              id="sms-method"
              name="method"
              className="border-input h-9 rounded-md border bg-transparent px-3 text-base sm:text-sm"
              value={values.method}
              onChange={(event) =>
                update("method", asEnum(event.target.value, smsMethodValues, "POST"))
              }
            >
              {smsMethodValues.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-priority">{content.fieldPriority}</Label>
            <Input
              id="sms-priority"
              inputMode="numeric"
              value={values.priority}
              onChange={(event) => update("priority", event.target.value.replace(/\D/g, ""))}
            />
          </div>

          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? content.saving : content.save}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
              {content.cancel}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
