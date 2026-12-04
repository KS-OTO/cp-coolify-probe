"use client";

import { useRef } from "react";

import { Lock, Plus } from "lucide-react";

import { ConfirmDialog } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { TabsContent } from "@/components/ui/tabs";
import type { EmailManagementSource } from "@/lib/email/domain";

import {
  SmtpFields,
  type EmailContent,
  type SetSmtpForm,
  type SmtpForm,
  type SmtpFormErrors,
} from "./smtp-fields";

export interface ProviderRow {
  id: string;
  sourceId: EmailManagementSource;
  name: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromAddress: string;
  fromName: string;
  replyTo: string | null;
  maxRetries: number;
  enabled: boolean;
  /** 网关路由优先级；null=未接入网关 */
  gatewayPriority: number | null;
  passwordConfigured: boolean;
}

export interface SourceRow {
  id: EmailManagementSource;
  name: string;
  implemented: boolean;
  enabled: boolean;
}

export type { SmtpForm } from "./smtp-fields";

interface ProviderTabProps {
  content: EmailContent;
  sources: SourceRow[];
  providers: ProviderRow[];
  form: SmtpForm;
  setForm: SetSmtpForm;
  createOpen: boolean;
  busy: string | null;
  errors: SmtpFormErrors;
  onOpenCreate: () => void;
  onCloseCreate: () => void;
  onVerifyDraft: () => void;
  onSave: () => void;
  onEdit: (provider: ProviderRow) => void;
  onVerifySaved: (id: string) => void;
  onSendTest: (id: string) => void;
  onRequestDelete: (provider: ProviderRow) => void;
}

function CreateProviderDialog(props: ProviderTabProps) {
  const { content, form, setForm, busy, errors, createOpen } = props;
  return (
    <Dialog
      open={createOpen}
      onOpenChange={(open) => {
        if (!open && busy === null) props.onCloseCreate();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{content.addProviderDialogTitle}</DialogTitle>
          <DialogDescription>{content.addProviderDialogDescription}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto py-2">
          <SmtpFields
            form={form}
            setForm={setForm}
            idPrefix="smtp-"
            content={content}
            includeTls
            errors={errors}
          />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={props.onCloseCreate}
          >
            {content.cancel}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={props.onVerifyDraft}
          >
            {busy === "verify-draft" ? <Spinner data-icon="inline-start" /> : null}
            {content.verify}
          </Button>
          <Button type="button" disabled={busy !== null} onClick={props.onSave}>
            {busy === "save" ? <Spinner data-icon="inline-start" /> : null}
            {content.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Provider 操作按钮组（编辑/检测/测试/启停/删除） */
function ProviderActions({ provider, props }: { provider: ProviderRow; props: ProviderTabProps }) {
  const { content, busy } = props;
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy !== null}
        onClick={() => props.onEdit(provider)}
      >
        {content.editProvider}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy !== null}
        onClick={() => props.onVerifySaved(provider.id)}
      >
        {busy === `verify-${provider.id}` ? <Spinner data-icon="inline-start" /> : null}
        {content.verify}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy !== null}
        onClick={() => props.onSendTest(provider.id)}
      >
        {busy === `test-${provider.id}` ? <Spinner data-icon="inline-start" /> : null}
        {content.testEmail}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="destructive"
        disabled={busy !== null || provider.gatewayPriority !== null}
        onClick={() => props.onRequestDelete(provider)}
      >
        {content.delete}
      </Button>
    </div>
  );
}

function ProviderCard({ provider, props }: { provider: ProviderRow; props: ProviderTabProps }) {
  const { content } = props;
  return (
    <Card
      data-active={provider.gatewayPriority !== null ? "true" : "false"}
      className={
        provider.gatewayPriority !== null ? "border-primary/60 ring-1 ring-primary/25" : undefined
      }
    >
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{provider.name}</span>
            <Badge variant={provider.gatewayPriority !== null ? "default" : "secondary"}>
              {provider.gatewayPriority !== null
                ? content.providerInGateway.replace(
                    "{{priority}}",
                    String(provider.gatewayPriority),
                  )
                : content.providerNotInGateway}
            </Badge>
          </span>
          <Badge variant="outline" className="shrink-0">
            <Lock className="size-3" aria-hidden="true" />
            {provider.passwordConfigured
              ? content.credentialConfigured
              : content.credentialNotConfigured}
          </Badge>
        </CardTitle>
        <CardDescription>
          {provider.host}:{provider.port}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="flex flex-col gap-1">
          <div>
            {provider.fromName} &lt;{provider.fromAddress}&gt;
          </div>
        </div>
        <ProviderActions provider={provider} props={props} />
      </CardContent>
    </Card>
  );
}

/** SMTP 服务列表（活动服务置顶高亮）；新建表单收进弹窗按需打开。 */
export function ProviderTab(props: ProviderTabProps) {
  const { content, providers } = props;
  /** 已接入网关的账号按优先级置顶 */
  const orderedProviders = providers.toSorted(
    (a, b) =>
      (a.gatewayPriority ?? Number.MAX_SAFE_INTEGER) -
      (b.gatewayPriority ?? Number.MAX_SAFE_INTEGER),
  );
  return (
    <TabsContent value="providers" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">{content.providers}</h2>
        <Button type="button" size="sm" onClick={props.onOpenCreate}>
          <Plus aria-hidden="true" />
          {content.addProviderButton}
        </Button>
      </div>
      {orderedProviders.length === 0 ? (
        <EmptyState
          type="empty"
          fullscreen={false}
          title={content.emptyProviders}
          description={content.emptyProvidersDescription}
          action={
            <Button type="button" variant="outline" size="sm" onClick={props.onOpenCreate}>
              {content.emptyProvidersAction}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {orderedProviders.map((provider) => (
            <ProviderCard key={provider.id} provider={provider} props={props} />
          ))}
        </div>
      )}
      <CreateProviderDialog {...props} />
    </TabsContent>
  );
}

interface ManagementDialogsProps {
  content: EmailContent;
  editTarget: ProviderRow | null;
  editForm: SmtpForm;
  setEditForm: SetSmtpForm;
  deleteTarget: ProviderRow | null;
  busy: string | null;
  errors: SmtpFormErrors;
  onCloseEdit: () => void;
  onSave: () => void;
  onSetDeleteTarget: (value: ProviderRow | null) => void;
  onDelete: (id: string) => Promise<boolean>;
}

function EditProviderSheet(props: ManagementDialogsProps) {
  const { content, editTarget, editForm, setEditForm, busy, errors } = props;
  return (
    <Sheet
      open={editTarget !== null}
      onOpenChange={(open) => {
        if (!open && busy === null) props.onCloseEdit();
      }}
    >
      {/* 表单侧栏：标题/按钮固定，字段区独立滚动（长表单在移动端不裁切） */}
      <SheetContent className="w-full sm:max-w-lg">
        <div className="flex min-h-0 flex-1 flex-col">
          <SheetHeader className="shrink-0">
            <SheetTitle>{content.editProviderTitle}</SheetTitle>
            <SheetDescription>{content.editProviderDescription}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto border-y p-4">
            <SmtpFields
              form={editForm}
              setForm={setEditForm}
              idPrefix="edit-smtp-"
              content={content}
              passwordNotice={content.passwordKeepNotice}
              passwordPlaceholder={
                editTarget?.passwordConfigured ? content.passwordPlaceholder : undefined
              }
              errors={errors}
            />
          </div>
          <SheetFooter className="shrink-0">
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={props.onCloseEdit}
            >
              {content.cancel}
            </Button>
            <Button type="button" disabled={busy !== null} onClick={props.onSave}>
              {busy === "save" ? <Spinner data-icon="inline-start" /> : null}
              {content.save}
            </Button>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DeleteProviderDialog({
  props,
  deleteInFlight,
}: {
  props: ManagementDialogsProps;
  deleteInFlight: { current: boolean };
}) {
  const { content, deleteTarget, busy } = props;
  const confirm = async () => {
    if (!deleteTarget || deleteInFlight.current) return;
    // 共享互斥锁（父组件所有、跨对话框防并发删除）；回调在交互后执行——写 ref 合法
    // oxlint-disable-next-line
    deleteInFlight.current = true;
    try {
      if (await props.onDelete(deleteTarget.id)) props.onSetDeleteTarget(null);
    } finally {
      deleteInFlight.current = false;
    }
  };
  return (
    <ConfirmDialog
      open={deleteTarget !== null}
      title={content.deleteConfirmTitle}
      description={content.deleteConfirmDescription}
      confirmLabel={content.delete}
      busyLabel={
        <>
          {busy === `delete-${deleteTarget?.id}` ? <Spinner data-icon="inline-start" /> : null}
          {content.delete}
        </>
      }
      busy={busy !== null}
      onCancel={() => {
        if (busy === null) props.onSetDeleteTarget(null);
      }}
      onConfirm={() => {
        void confirm();
      }}
    />
  );
}

/** SMTP 编辑与删除确认对话框。 */
export function ManagementDialogs(props: ManagementDialogsProps) {
  const deleteInFlight = useRef(false);
  return (
    <>
      <EditProviderSheet {...props} />
      <DeleteProviderDialog props={props} deleteInFlight={deleteInFlight} />
    </>
  );
}
