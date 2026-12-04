"use client";

import { useCallback, useEffect, useState } from "react";

import { useIntlayer } from "next-intlayer";

import {
  adminGetEmailDefaultLocale,
  adminListEmailDeliveryLogs,
  adminListEmailManagementSources,
  adminListEmailProviders,
  adminListEmailScenarios,
  adminListEmailTemplates,
} from "@/actions/email";
import LoadingState from "@/components/semantic/LoadingState";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEFAULT_EMAIL_LOCALE } from "@/lib/email/localization";

import {
  CatalogTabs,
  type LogRow,
  type LogStatusFilter,
  type ScenarioRow,
  type TemplateRow,
} from "./catalog-tabs";
import {
  ManagementDialogs,
  ProviderTab,
  type ProviderRow,
  type SmtpForm,
  type SourceRow,
} from "./email-management-view";
import {
  EMPTY_SMTP,
  INITIAL_STATUS,
  NO_DIALOG_TARGET,
  closeCreateDialog,
  closeEditDialog,
  deleteProviderOperation,
  openCreateDialog,
  openEditDialog,
  saveEmailProvider,
  sendTestEmailOperation,
  updateDefaultLocaleOperation,
  updateScenarioOperation,
  verifyDraftOperation,
  verifySavedProviderOperation,
  type EmailContent,
  type EmailDialogTarget,
  type EmailOpContext,
  type EmailPageStatus,
} from "./email-operations";
import { EmailOverview } from "./email-overview";
import { GatewayPanel } from "./gateway-panel";
import type { SetSmtpForm, SmtpFormErrors } from "./smtp-fields";

/** 加载结果判定：全部成功 / 是否因权限不足失败 */
function allOk(results: readonly { ok: boolean }[]): boolean {
  return results.every((result) => result.ok);
}

/** 是否存在权限不足（列表页据此渲染禁止访问空态而非可重试错误） */
function hasForbidden(
  results: readonly { ok: boolean; error?: { code?: string } | null }[],
): boolean {
  return results.some((result) => !result.ok && result.error?.code === "FORBIDDEN");
}

/** 并行加载结果元组（顺序与 fetchEmailPageData 一致） */
type LoadResults = readonly [
  { ok: boolean; data?: SourceRow[] | null },
  { ok: boolean; data?: ProviderRow[] | null },
  { ok: boolean; data?: TemplateRow[] | null },
  { ok: boolean; data?: ScenarioRow[] | null },
  { ok: boolean; data?: { items?: LogRow[]; total?: number } | null },
  { ok: boolean; data?: { locale?: string } | null },
];

/** 汇总 6 路加载数据（调用方已保证全部 ok；空 data 回退空数组） */
function pickLoadData([
  sourceResult,
  providerResult,
  templateResult,
  scenarioResult,
  logResult,
  localeResult,
]: LoadResults): EmailPageData {
  return {
    sources: sourceResult.data ?? [],
    providers: providerResult.data ?? [],
    templates: templateResult.data ?? [],
    scenarios: scenarioResult.data ?? [],
    logs: logResult.data?.items ?? [],
    logsTotal: logResult.data?.total ?? 0,
    defaultLocale: localeResult.data?.locale ?? DEFAULT_EMAIL_LOCALE,
  };
}

/** 页面数据（5 路列表同生命周期，合并为单一对象——react-doctor prefer-useReducer） */
interface EmailPageData {
  sources: SourceRow[];
  providers: ProviderRow[];
  templates: TemplateRow[];
  scenarios: ScenarioRow[];
  logs: LogRow[];
  logsTotal: number;
  /** 默认邮件语言（收件人偏好缺失时） */
  defaultLocale: string;
}

const EMPTY_DATA: EmailPageData = {
  sources: [],
  providers: [],
  templates: [],
  scenarios: [],
  logs: [],
  logsTotal: 0,
  defaultLocale: DEFAULT_EMAIL_LOCALE,
};

/** 一页加载结果：成功带数据，权限不足单独标记 */
interface EmailPageLoad {
  data: EmailPageData | null;
  forbidden: boolean;
}

/** 6 路并行拉取并合并（任一失败返回空数据，权限不足单独标记） */
async function fetchEmailPageData(): Promise<EmailPageLoad> {
  try {
    const results: LoadResults = await Promise.all([
      adminListEmailManagementSources(),
      adminListEmailProviders(),
      adminListEmailTemplates(),
      adminListEmailScenarios(),
      adminListEmailDeliveryLogs({ page: 1, pageSize: 20 }),
      adminGetEmailDefaultLocale(),
    ]);
    if (!allOk(results)) return { data: null, forbidden: hasForbidden(results) };
    return { data: pickLoadData(results), forbidden: false };
  } catch {
    return { data: null, forbidden: false };
  }
}

/** 页面渲染 props（组件 → 渲染函数） */
interface EmailRenderProps {
  content: EmailContent;
  data: EmailPageData;
  status: EmailPageStatus;
  dialog: EmailDialogTarget;
  createForm: SmtpForm;
  editForm: SmtpForm;
  setCreateForm: SetSmtpForm;
  setEditForm: SetSmtpForm;
  errors: SmtpFormErrors;
  activeTab: string;
  logsStatus: LogStatusFilter;
  onTabChange: (value: string) => void;
  onLogsStatusChange: (value: LogStatusFilter) => void;
  onRetry: () => void;
  onVerifyDraft: () => void;
  onSave: () => void;
  onEdit: (provider: ProviderRow) => void;
  onOpenCreate: () => void;
  onCloseCreate: () => void;
  onUpdateDefaultLocale: (locale: string) => void;
  onVerifySaved: (id: string) => void;
  onSendTest: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
  onRequestDelete: (target: ProviderRow) => void;
  onCloseEdit: () => void;
  onSetDeleteTarget: (target: ProviderRow | null) => void;
  onUpdateScenario: (
    row: ScenarioRow,
    update: { enabled?: boolean; activeTemplateId?: string },
  ) => void;
}

interface EmailTabsProps {
  content: EmailContent;
  data: EmailPageData;
  status: EmailPageStatus;
  createForm: SmtpForm;
  setCreateForm: SetSmtpForm;
  createOpen: boolean;
  errors: SmtpFormErrors;
  activeTab: string;
  logsStatus: LogStatusFilter;
  onTabChange: (value: string) => void;
  onLogsStatusChange: (value: LogStatusFilter) => void;
  onGoToProviders: () => void;
  onVerifyDraft: () => void;
  onSave: () => void;
  onEdit: (provider: ProviderRow) => void;
  onOpenCreate: () => void;
  onCloseCreate: () => void;
  onUpdateDefaultLocale: (locale: string) => void;
  onVerifySaved: (id: string) => void;
  onSendTest: (id: string) => void;
  onRequestDelete: (target: ProviderRow) => void;
  onUpdateScenario: (
    row: ScenarioRow,
    update: { enabled?: boolean; activeTemplateId?: string },
  ) => void;
}

/** Tabs 区（providers / scenarios / templates / logs） */
function EmailTabs(props: EmailTabsProps) {
  const {
    content,
    data,
    status,
    createForm,
    setCreateForm,
    createOpen,
    errors,
    activeTab,
    logsStatus,
    onTabChange,
    onLogsStatusChange,
    onGoToProviders,
    onVerifyDraft,
    onSave,
    onEdit,
    onOpenCreate,
    onCloseCreate,
    onUpdateDefaultLocale,
    onVerifySaved,
    onSendTest,
    onRequestDelete,
    onUpdateScenario,
  } = props;
  return (
    <div className="flex flex-col gap-4">
      <EmailOverview
        content={content}
        providers={data.providers}
        scenarios={data.scenarios}
        sources={data.sources}
        logs={data.logs}
        onGoToProviders={onGoToProviders}
        onGoToScenarios={() => onTabChange("scenarios")}
        onGoToLogs={() => {
          onLogsStatusChange("attention");
          onTabChange("logs");
        }}
        onSendTest={onSendTest}
      />
      <Tabs value={activeTab} onValueChange={onTabChange}>
        <TabsList>
          <TabsTrigger value="providers">{content.providers}</TabsTrigger>
          <TabsTrigger value="gateway">{content.gateway}</TabsTrigger>
          <TabsTrigger value="scenarios">{content.scenarios}</TabsTrigger>
          <TabsTrigger value="templates">{content.templates}</TabsTrigger>
          <TabsTrigger value="logs">{content.logs}</TabsTrigger>
        </TabsList>
        <ProviderTab
          content={content}
          sources={data.sources}
          providers={data.providers}
          form={createForm}
          setForm={setCreateForm}
          createOpen={createOpen}
          busy={status.busy}
          errors={errors}
          onOpenCreate={onOpenCreate}
          onCloseCreate={onCloseCreate}
          onVerifyDraft={onVerifyDraft}
          onSave={onSave}
          onEdit={onEdit}
          onVerifySaved={onVerifySaved}
          onSendTest={onSendTest}
          onRequestDelete={onRequestDelete}
        />
        <GatewayPanel providers={data.providers} />
        <CatalogTabs
          content={content}
          scenarios={data.scenarios}
          templates={data.templates}
          logs={data.logs}
          logsTotal={data.logsTotal}
          providers={data.providers}
          logsStatus={logsStatus}
          busy={status.busy}
          defaultLocale={data.defaultLocale}
          onGoToProviders={onGoToProviders}
          onUpdateScenario={onUpdateScenario}
          onUpdateDefaultLocale={onUpdateDefaultLocale}
        />
      </Tabs>
    </div>
  );
}

/** 页面主体（标题 + Tabs + 弹窗） */
function renderEmailPage({
  content,
  data,
  status,
  dialog,
  createForm,
  editForm,
  setCreateForm,
  setEditForm,
  errors,
  activeTab,
  logsStatus,
  onTabChange,
  onLogsStatusChange,
  onRetry,
  onVerifyDraft,
  onSave,
  onEdit,
  onOpenCreate,
  onCloseCreate,
  onUpdateDefaultLocale,
  onVerifySaved,
  onSendTest,
  onDelete,
  onRequestDelete,
  onCloseEdit,
  onSetDeleteTarget,
  onUpdateScenario,
}: EmailRenderProps) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">{content.title}</h1>
        <p className="text-sm text-muted-foreground">{content.description}</p>
      </header>
      <LoadingState
        loading={status.loading}
        error={status.error}
        errorType={status.forbidden ? "forbidden" : "error"}
        isEmpty={false}
        onRetry={onRetry}
      >
        <EmailTabs
          content={content}
          data={data}
          status={status}
          createForm={createForm}
          setCreateForm={setCreateForm}
          createOpen={dialog.create}
          errors={errors}
          activeTab={activeTab}
          logsStatus={logsStatus}
          onTabChange={onTabChange}
          onLogsStatusChange={onLogsStatusChange}
          onGoToProviders={() => onTabChange("providers")}
          onVerifyDraft={onVerifyDraft}
          onSave={onSave}
          onEdit={onEdit}
          onOpenCreate={onOpenCreate}
          onCloseCreate={onCloseCreate}
          onUpdateDefaultLocale={onUpdateDefaultLocale}
          onVerifySaved={onVerifySaved}
          onSendTest={onSendTest}
          onRequestDelete={onRequestDelete}
          onUpdateScenario={onUpdateScenario}
        />
      </LoadingState>
      <ManagementDialogs
        content={content}
        editTarget={dialog.edit}
        editForm={editForm}
        setEditForm={setEditForm}
        deleteTarget={dialog.delete}
        busy={status.busy}
        errors={errors}
        onCloseEdit={onCloseEdit}
        onSave={onSave}
        onSetDeleteTarget={onSetDeleteTarget}
        onDelete={onDelete}
      />
    </div>
  );
}

/** 邮件管理：来源、SMTP、场景模板与脱敏投递日志。 */
export default function EmailManagementPage() {
  const content = useIntlayer("admin-email");
  const [data, setData] = useState<EmailPageData>(EMPTY_DATA);
  const [status, setStatus] = useState<EmailPageStatus>(INITIAL_STATUS);
  const [dialog, setDialog] = useState<EmailDialogTarget>(NO_DIALOG_TARGET);
  const [createForm, setCreateForm] = useState<SmtpForm>({ ...EMPTY_SMTP });
  const [editForm, setEditForm] = useState<SmtpForm>({ ...EMPTY_SMTP });
  const [formErrors, setFormErrors] = useState<SmtpFormErrors>({});
  const [activeTab, setActiveTab] = useState("providers");
  const [logsStatus, setLogsStatus] = useState<LogStatusFilter>("all");
  /** 局部更新异步状态（保持 setStatus 单一来源） */
  const updateStatus = useCallback(
    (patch: Partial<EmailPageStatus>) => setStatus((prev) => ({ ...prev, ...patch })),
    [],
  );
  /** 局部更新弹窗目标 */
  const updateDialog = useCallback(
    (patch: Partial<EmailDialogTarget>) => setDialog((prev) => ({ ...prev, ...patch })),
    [],
  );
  /** 表单变更即清除校验错误（包装 setter，避免透传额外回调） */
  const setCreateFormWithClear: SetSmtpForm = useCallback((action) => {
    setFormErrors({});
    setCreateForm(action);
  }, []);
  const setEditFormWithClear: SetSmtpForm = useCallback((action) => {
    setFormErrors({});
    setEditForm(action);
  }, []);
  // intlayer content 为每渲染新 Proxy：exhaustive-deps 与 memo-dependencies 两规则矛盾——语义豁免（动态读取保持 i18n 实时）
  // oxlint-disable-next-line
  const load = useCallback(
    async (showLoading = true, failMsg?: string) => {
      if (showLoading) {
        updateStatus({ loading: true, error: null, forbidden: false });
      }
      try {
        const next = await fetchEmailPageData();
        if (next.data) {
          setData(next.data);
          return true;
        }
        // 失败文案经参数注入（保持 i18n；deps 收敛避免 proxy 链进依赖数组）
        if (showLoading) updateStatus({ error: failMsg ?? null, forbidden: next.forbidden });
        return false;
      } finally {
        if (showLoading) updateStatus({ loading: false });
      }
    },
    [updateStatus],
  );
  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load(true, content.loadingFailed.value);
    // i18n 文案为非响应式依赖（intlayer proxy 链不可入 deps）——语义豁免
    // oxlint-disable-next-line
  }, [load]);
  const ctx: EmailOpContext = {
    content,
    load,
    updateStatus,
    updateDialog,
    setCreateForm: setCreateFormWithClear,
    setEditForm: setEditFormWithClear,
    setFormErrors,
  };
  const openEdit = (provider: ProviderRow) => openEditDialog(provider, ctx);
  const closeEdit = () => closeEditDialog(ctx);
  const openCreate = () => openCreateDialog(ctx);
  const closeCreate = () => closeCreateDialog(ctx);
  const verifyDraft = () => void verifyDraftOperation(createForm, ctx);
  const save = () => void saveEmailProvider(dialog, createForm, editForm, ctx);
  const sendTest = (providerId: string) => void sendTestEmailOperation(providerId, ctx);
  const verifySaved = (providerId: string) => void verifySavedProviderOperation(providerId, ctx);
  const updateScenario = (
    row: ScenarioRow,
    update: { enabled?: boolean; activeTemplateId?: string },
  ) => void updateScenarioOperation(row, update, ctx);
  const updateDefaultLocale = (locale: string) => void updateDefaultLocaleOperation(locale, ctx);
  return renderEmailPage({
    content,
    data,
    status,
    dialog,
    createForm,
    editForm,
    setCreateForm: setCreateFormWithClear,
    setEditForm: setEditFormWithClear,
    errors: formErrors,
    activeTab,
    logsStatus,
    onTabChange: setActiveTab,
    onLogsStatusChange: setLogsStatus,
    onRetry: () => void load(true, content.loadingFailed.value),
    onVerifyDraft: verifyDraft,
    onSave: save,
    onEdit: openEdit,
    onOpenCreate: openCreate,
    onCloseCreate: closeCreate,
    onUpdateDefaultLocale: updateDefaultLocale,
    onVerifySaved: verifySaved,
    onSendTest: sendTest,
    onDelete: (id) => deleteProviderOperation(id, ctx),
    onRequestDelete: (target) => updateDialog({ delete: target }),
    onCloseEdit: closeEdit,
    onSetDeleteTarget: (target) => updateDialog({ delete: target }),
    onUpdateScenario: updateScenario,
  });
}
