"use client";

import { useCallback, useEffect, useState } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminDeleteSmsProvider,
  adminListSmsProviders,
  adminSaveSmsProvider,
  adminSetActiveSmsProvider,
  adminTestSendSms,
} from "@/actions/sms-settings";
import { ConfirmDialog } from "@/components/admin/list-layout";
import LoadingState from "@/components/semantic/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { asEnum } from "@/db/rows";
import { smsScenarioValues } from "@/db/schema/sms-providers";
import { contractInput } from "@/lib/contract/input";
import { jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

import {
  EMPTY_SMS_PROVIDER_FORM,
  SmsProviderForm,
  type SmsProviderFormValues,
} from "./sms-provider-form";

/** 供应商列表行（与 procedure 输出同形：无密钥） */
export interface SmsProviderRow {
  id: string;
  name: string;
  enabled: boolean;
  endpoint: string;
  method: "POST" | "GET";
  accessKeyId: string;
  secretConfigured: boolean;
  signName: string;
  templateCode: string;
  scenario: string;
  priority: number;
}

/** 错误码 → 字典键（未识别码回落通用文案） */
const ERROR_LABEL_KEYS: Record<string, string> = {
  SMS_NO_ACTIVE_PROVIDER: "errNoActiveProvider",
  SMS_PROVIDER_NOT_FOUND: "errGeneric",
  SMS_PROVIDER_REJECTED: "errProviderRejected",
  SMS_SIGNATURE_FAILED: "errProviderRejected",
  SMS_RATE_LIMITED: "errRateLimited",
  SMS_NETWORK_FAILED: "errNetwork",
  SMS_RESPONSE_INVALID: "errNetwork",
  SMS_CREDENTIAL_DECRYPT_FAILED: "errCredential",
  SMS_ENDPOINT_INVALID: "errEndpoint",
  SMS_INVALID_PHONE: "errInvalidPhone",
  SMS_SCENARIO_INVALID: "errGeneric",
};

/** 手机号本地校验（与服务端同口径） */
function isLocalMobile(value: string): boolean {
  return /^1[3-9]\d{9}$/.test(value);
}

/** 表格行 → 表单值 */
function toFormValues(row: SmsProviderRow): SmsProviderFormValues {
  return {
    id: row.id,
    name: row.name,
    endpoint: row.endpoint,
    method: row.method,
    accessKeyId: row.accessKeyId,
    secret: "",
    signName: row.signName,
    templateCode: row.templateCode,
    scenario: asEnum(row.scenario, smsScenarioValues, "verify"),
    priority: String(row.priority),
  };
}

/**
 * 短信通道管理页（admin/system/sms）。
 *
 * - 列表：名称/端点/签名/模板/密钥状态/生效标记
 * - 表单：新增与编辑共用；密钥留空表示保持现有密文
 * - 启用：原子切换唯一生效通道；测试发送：按通道 ID 真实发送一条短信
 * - 删除：仅停用行可删（二次确认），服务端仍会拒绝删除生效中的通道
 *
 * 数据经 Server Action 薄壳调用 oRPC（`system.sms.*`），权限与审计由 procedure 接管。
 *
 * @returns 页面 JSX
 */
export default function AdminSmsPage() {
  const content = useIntlayer("admin-sms");
  const [providers, setProviders] = useState<SmsProviderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [form, setForm] = useState<SmsProviderFormValues | null>(null);
  const [saving, setSaving] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SmsProviderRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const result = await adminListSmsProviders();
      if (result.ok) {
        setProviders(contractInput<SmsProviderRow[] | null>(result.data) ?? []);
      } else {
        setForbidden(result.error?.code === "FORBIDDEN");
        setError(content.loadFailed);
      }
    } catch {
      setError(String(content.loadFailed));
    } finally {
      setLoading(false);
    }
  }, [content.loadFailed]);

  useEffect(() => {
    // 数据获取：setLoading(true) 为同步前缀，属标准 UI 状态
    // oxlint-disable-next-line
    void load();
  }, [load]);

  /** 错误信息 → 本地化文案 */
  const errorText = (message: string | undefined): string => {
    const key = message ? ERROR_LABEL_KEYS[message] : undefined;
    return key ? displayText(jsonObject(content)?.[key]) : String(content.errGeneric);
  };

  /** 保存（新增或更新） */
  const handleSave = async (values: SmsProviderFormValues) => {
    setSaving(true);
    try {
      const result = await adminSaveSmsProvider({
        ...values,
        priority: Number(values.priority || 100),
      });
      if (result.ok) {
        toast.success(content.saved);
        setForm(null);
        await load();
      } else {
        toast.error(errorText(result.error?.message));
      }
    } finally {
      setSaving(false);
    }
  };

  /** 切换生效通道 */
  const handleToggle = async (row: SmsProviderRow) => {
    const result = await adminSetActiveSmsProvider({ id: row.enabled ? null : row.id });
    if (result.ok) {
      toast.success(content.activated);
      await load();
    } else {
      toast.error(errorText(result.error?.message));
    }
  };

  /** 测试发送 */
  const handleTest = async (row: SmsProviderRow) => {
    if (!isLocalMobile(testPhone)) {
      toast.error(content.invalidInput);
      return;
    }
    setTestingId(row.id);
    try {
      const result = await adminTestSendSms({
        providerId: row.id,
        phoneNumber: testPhone,
        scenario: "verify",
      });
      if (result.ok) {
        toast.success(content.testSent);
      } else {
        toast.error(errorText(result.error?.message));
      }
    } finally {
      setTestingId(null);
    }
  };

  /** 删除已停用通道（服务端仍会拒绝生效行，UI 仅作前置约束） */
  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const result = await adminDeleteSmsProvider({ id: deleteTarget.id });
      if (result.ok) {
        toast.success(content.deleted);
        setDeleteTarget(null);
        await load();
      } else {
        toast.error(errorText(result.error?.message));
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{content.title}</h1>
        <p className="text-muted-foreground text-sm">{content.description}</p>
      </header>

      <Card>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <Label htmlFor="sms-test-phone">{content.testPhoneLabel}</Label>
            <Input
              id="sms-test-phone"
              inputMode="numeric"
              maxLength={11}
              value={testPhone}
              placeholder="13800000000"
              onChange={(event) => setTestPhone(event.target.value.replace(/\D/g, ""))}
            />
          </div>
          <Button
            variant="outline"
            onClick={() => {
              setForm({ ...EMPTY_SMS_PROVIDER_FORM });
            }}
          >
            {content.create}
          </Button>
        </CardContent>
      </Card>

      {form ? (
        <SmsProviderForm
          initial={form}
          editing={Boolean(form.id)}
          pending={saving}
          onSubmit={(values) => void handleSave(values)}
          onCancel={() => setForm(null)}
        />
      ) : null}

      <LoadingState
        loading={loading}
        error={error}
        errorType={forbidden ? "forbidden" : "error"}
        isEmpty={providers.length === 0}
        onRetry={load}
      >
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{content.listTitle}</h2>
          {providers.map((row) => (
            <Card key={row.id} data-testid={`sms-provider-${row.id}`}>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{row.name}</span>
                    <Badge variant={row.enabled ? "default" : "outline"}>
                      {row.enabled ? content.enabled : content.disabled}
                    </Badge>
                    <Badge variant="secondary">
                      {row.secretConfigured ? content.fieldSecretConfigured : content.fieldSecret}
                    </Badge>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => void handleToggle(row)}>
                      {row.enabled ? content.disable : content.enable}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setForm(toFormValues(row));
                      }}
                    >
                      {content.edit}
                    </Button>
                    <Button
                      size="sm"
                      disabled={testingId === row.id}
                      onClick={() => void handleTest(row)}
                    >
                      {testingId === row.id ? content.testSending : content.testSend}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={row.enabled}
                      data-testid={`sms-provider-delete-${row.id}`}
                      onClick={() => setDeleteTarget(row)}
                    >
                      {content.delete}
                    </Button>
                  </div>
                </div>
                <dl className="text-muted-foreground grid gap-1 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="inline">{content.fieldEndpoint}: </dt>
                    <dd className="inline font-mono">{row.endpoint}</dd>
                  </div>
                  <div>
                    <dt className="inline">{content.fieldSignName}: </dt>
                    <dd className="inline">{row.signName}</dd>
                  </div>
                  <div>
                    <dt className="inline">{content.fieldTemplateCode}: </dt>
                    <dd className="inline font-mono">{row.templateCode}</dd>
                  </div>
                  <div>
                    <dt className="inline">{content.fieldPriority}: </dt>
                    <dd className="inline">{row.priority}</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      </LoadingState>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={content.deleteConfirmTitle}
        description={content.deleteConfirmDescription}
        confirmLabel={content.delete}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
