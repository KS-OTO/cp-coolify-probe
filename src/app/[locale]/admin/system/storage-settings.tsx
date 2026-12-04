"use client";

// oxlint-disable max-lines -- 对象存储管理 Tab 的字段/卡片/路由三块 JSX 共享同一组 DTO/草稿类型，拆文件会增加跨文件 props
import { useCallback, useState } from "react";

import { useIntlayer } from "next-intlayer";

import {
  adminDeleteStorageBackend,
  adminSaveStorageBackend,
  adminSetStorageMaster,
  adminSetStorageRoutes,
  adminTestStorageBackend,
} from "@/actions/storage-settings";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { StorageBackendDTO } from "@/data/storage-backends";
import { STORAGE_ADMIN_SCOPES } from "@/lib/storage/admin";
import type { StorageProvider } from "@/lib/storage/provider-presets";

import { BackendForm } from "./storage-backend-form";
import { BackendCard, RoutesCard } from "./storage-settings-cards";
import {
  computeStorageStatus,
  computeUsedScopes,
  useStorageSettingsLoader,
  type RunStorageAction,
} from "./storage-settings-state";

export { storageErrorMessage } from "./storage-settings-state";
export { providerChangeHandler } from "./storage-backend-form";
export { routeChangeHandler } from "./storage-settings-cards";

/** 后端草稿表单 */
export interface BackendDraft {
  id?: string;
  name: string;
  provider: StorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secret: string;
  publicBaseUrl: string;
  addressing: "auto" | "virtual-hosted" | "path";
  enabled: boolean;
  /** 是否允许对象级公开读（头像/站点 Logo 依赖） */
  publicRead: boolean;
}

const EMPTY_DRAFT: BackendDraft = {
  name: "",
  provider: "tencent-cos",
  endpoint: "",
  region: "",
  bucket: "",
  accessKeyId: "",
  secret: "",
  publicBaseUrl: "",
  addressing: "auto",
  enabled: true,
  publicRead: false,
};

/** 后端 DTO → 草稿（secret 恒空，留空表示保留） */
function toDraft(dto: StorageBackendDTO): BackendDraft {
  return {
    id: dto.id,
    name: dto.name,
    provider: dto.provider,
    endpoint: dto.endpoint,
    region: dto.region,
    bucket: dto.bucket,
    accessKeyId: dto.accessKeyId,
    secret: "",
    publicBaseUrl: dto.publicBaseUrl ?? "",
    addressing: dto.addressing,
    enabled: dto.enabled,
    publicRead: dto.publicRead,
  };
}

/** 通用确认弹窗（删除/关闭总开关/丢弃草稿共用） */
function ConfirmDialog({
  open,
  title,
  description,
  actionLabel,
  cancelLabel,
  busy,
  destructive,
  onOpenChange,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: React.ReactNode;
  description: React.ReactNode;
  actionLabel: React.ReactNode;
  cancelLabel: React.ReactNode;
  busy: boolean;
  destructive?: boolean;
  onOpenChange: (open: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** 字段级必填提示（无效时渲染） */

/** 后端表单（新增/编辑共用） */
// oxlint-disable-next-line max-lines-per-function, complexity -- 存储桶表单字段较多（厂商/Endpoint/密钥/寻址）且含字段级校验

/** 后端卡片 */

/** scope 路由表 */

/** 新增/编辑桶区块（降低页面主组件体积） */
// oxlint-disable-next-line max-lines-per-function -- 表单接线与测试/保存回调共享同一草稿
function StorageEditor({
  draft,
  canManage,
  busy,
  addLabel,
  onDraftChange,
  run,
}: {
  draft: BackendDraft | null;
  canManage: boolean;
  busy: boolean;
  addLabel: string;
  onDraftChange: (draft: BackendDraft | null) => void;
  run: RunStorageAction;
}) {
  const content = useIntlayer("admin-storage");
  if (!draft) {
    return (
      <Button
        type="button"
        className="self-start"
        disabled={!canManage}
        onClick={() => onDraftChange({ ...EMPTY_DRAFT })}
      >
        {addLabel}
      </Button>
    );
  }
  return (
    <BackendForm
      draft={draft}
      busy={busy || !canManage}
      onChange={(patch) => onDraftChange({ ...draft, ...patch })}
      onCancel={() => onDraftChange(null)}
      onTest={() =>
        void run(
          () =>
            adminTestStorageBackend({
              id: draft.id,
              name: draft.name,
              provider: draft.provider,
              endpoint: draft.endpoint || undefined,
              region: draft.region,
              bucket: draft.bucket,
              accessKeyId: draft.accessKeyId,
              secret: draft.secret || undefined,
              publicBaseUrl: draft.publicBaseUrl || undefined,
              addressing: draft.addressing,
              publicRead: draft.publicRead,
            }),
          String(content.testSuccess),
          String(content.testFailed),
        )
      }
      onSave={() => {
        void (async () => {
          const ok = await run(
            () =>
              adminSaveStorageBackend({
                ...draft,
                secret: draft.secret || undefined,
                endpoint: draft.endpoint || undefined,
                // 空串必须原样提交：服务端据此清空公开基址，而不是保留旧 CDN
                publicBaseUrl: draft.publicBaseUrl,
              }),
            String(content.saved),
            String(content.saveFailed),
          );
          if (ok) onDraftChange(null);
        })();
      }}
    />
  );
}

/** 存储桶列表（降低页面主组件体积） */
function BackendList({
  backends,
  usedBy,
  busy,
  content,
  onEdit,
  onDelete,
  onTest,
}: {
  backends: StorageBackendDTO[];
  usedBy: Map<string, string[]>;
  busy: boolean;
  content: Record<string, unknown>;
  onEdit: (backend: StorageBackendDTO) => void;
  onDelete: (backend: StorageBackendDTO) => void;
  onTest: (backend: StorageBackendDTO) => void;
}) {
  return (
    <>
      <h2 className="text-sm font-medium">{String(content.backendsTitle)}</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {backends.length === 0 ? (
          <p className="text-muted-foreground text-sm">{String(content.emptyBackends)}</p>
        ) : (
          backends.map((backend) => (
            <BackendCard
              key={backend.id}
              backend={backend}
              busy={busy}
              usedScopes={usedBy.get(backend.id) ?? []}
              onEdit={() => onEdit(backend)}
              onDelete={() => onDelete(backend)}
              onTest={() => onTest(backend)}
            />
          ))
        )}
      </div>
    </>
  );
}

/** 存储状态横幅 + 总开关卡（降低页面主组件体积） */
function StorageOverview({
  masterEnabled,
  broken,
  untested,
  canManage,
  busy,
  content,
  onToggle,
}: {
  masterEnabled: boolean;
  broken: boolean;
  untested: boolean;
  canManage: boolean;
  busy: boolean;
  content: Record<string, unknown>;
  onToggle: (enabled: boolean) => void;
}) {
  return (
    <>
      <output
        className={
          broken
            ? "rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm"
            : "rounded-md border border-warning/40 bg-warning/5 p-4 text-sm"
        }
      >
        {!masterEnabled ? (
          <p>{String(content.statusMasterOff)}</p>
        ) : broken ? (
          <p>{String(content.statusRouteBroken)}</p>
        ) : untested ? (
          <p>{String(content.statusUntested)}</p>
        ) : (
          <p className="text-muted-foreground">{String(content.statusHealthy)}</p>
        )}
      </output>
      {!canManage ? (
        <p role="alert" className="rounded-md border border-warning/40 bg-warning/5 p-4 text-sm">
          {String(content.manage2faRequired)}
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{String(content.title)}</CardTitle>
          <CardDescription>{String(content.description)}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4 rounded-md border p-4">
            <div className="space-y-1">
              <Label htmlFor="storage-master">{String(content.masterLabel)}</Label>
              <p className="text-muted-foreground text-xs">{String(content.masterHint)}</p>
            </div>
            <Switch
              id="storage-master"
              checked={masterEnabled}
              disabled={busy || !canManage}
              onCheckedChange={onToggle}
            />
          </div>
          <div className="rounded-md border border-warning/40 bg-warning/5 p-4 text-sm">
            <p className="font-medium">{String(content.warningTitle)}</p>
            <p className="mt-1 text-muted-foreground">{String(content.warningBody)}</p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

/** 对象存储管理 Tab */
// react-doctor-disable-next-line no-giant-component -- 页面状态编排（加载/草稿/路由/确认弹窗）共享同一组回调
// react-doctor-disable-next-line no-high-complexity-react-function -- 同上：状态机集中避免跨组件竞态
// oxlint-disable-next-line max-lines-per-function, complexity -- 页面状态编排（加载/草稿/路由/确认弹窗）共享同一组回调
export function StorageSettings() {
  const content = useIntlayer("admin-storage");
  const { data, error, busy, routes, setRoutes, load, run } = useStorageSettingsLoader(content);
  const [draft, setDraft] = useState<BackendDraft | null>(null);
  const [pendingDelete, setPendingDelete] = useState<StorageBackendDTO | null>(null);
  const [pendingMasterOff, setPendingMasterOff] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<BackendDraft | null>(null);
  const clearPendingDelete = useCallback(() => setPendingDelete(null), []);
  const clearPendingMasterOff = useCallback(() => setPendingMasterOff(false), []);
  const clearPendingDraft = useCallback(() => setPendingDraft(null), []);
  const handleRouteChange = useCallback(
    (scope: string, backendId: string | null) => {
      setRoutes((current) => (current ? { ...current, [scope]: backendId } : current));
    },
    [setRoutes],
  );

  const canManage = data?.canManage !== false;
  const usedBy = routes ? computeUsedScopes(routes) : new Map<string, string[]>();
  const status =
    data && routes ? computeStorageStatus(data, routes) : { broken: false, untested: false };

  const handleMasterToggle = useCallback(
    (enabled: boolean) => {
      if (!enabled && Object.values(routes ?? {}).some(Boolean)) {
        setPendingMasterOff(true);
        return;
      }
      void run(
        () => adminSetStorageMaster(enabled),
        String(content.saved),
        String(content.saveFailed),
      );
    },
    [content, routes, run],
  );

  if (!data || !routes) {
    return (
      <div className="flex flex-col items-start gap-2" aria-busy={!error}>
        {error ? (
          <>
            <p role="alert" className="text-destructive text-sm">
              {content.loadFailed}
            </p>
            <Button type="button" variant="outline" onClick={() => void load()}>
              {content.retry}
            </Button>
          </>
        ) : (
          <p className="text-muted-foreground text-sm">{content.description}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <StorageOverview
        masterEnabled={data.masterEnabled}
        broken={status.broken}
        untested={status.untested}
        canManage={canManage}
        busy={busy}
        content={content}
        onToggle={handleMasterToggle}
      />

      <StorageEditor
        draft={draft}
        canManage={canManage}
        busy={busy}
        addLabel={String(content.addBackend)}
        onDraftChange={setDraft}
        run={run}
      />

      <BackendList
        backends={data.backends}
        usedBy={usedBy}
        busy={busy || !canManage}
        content={content}
        onEdit={(backend) => {
          if (draft) {
            setPendingDraft(toDraft(backend));
            return;
          }
          setDraft(toDraft(backend));
        }}
        onDelete={(backend) => setPendingDelete(backend)}
        onTest={(backend) => {
          void run(
            () =>
              adminTestStorageBackend({
                id: backend.id,
                name: backend.name,
                provider: backend.provider,
                region: backend.region,
                bucket: backend.bucket,
                accessKeyId: backend.accessKeyId,
                publicBaseUrl: backend.publicBaseUrl ?? undefined,
                addressing: backend.addressing,
                publicRead: backend.publicRead,
              }),
            String(content.testSuccess),
            String(content.testFailed),
          );
        }}
      />

      <RoutesCard
        scopes={STORAGE_ADMIN_SCOPES}
        backends={data.backends}
        routes={routes}
        busy={busy || !canManage}
        onChange={handleRouteChange}
        onSave={() =>
          void run(
            () =>
              adminSetStorageRoutes(
                STORAGE_ADMIN_SCOPES.map((scope) => ({
                  scope,
                  backendId: routes[scope] ?? null,
                })),
              ),
            String(content.saved),
            String(content.saveFailed),
          )
        }
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={content.deleteConfirmTitle}
        description={content.deleteConfirmBody}
        actionLabel={content.deleteConfirmAction}
        cancelLabel={content.cancel}
        busy={busy || !canManage}
        destructive
        onOpenChange={closeWhenClosed(clearPendingDelete)}
        onCancel={clearPendingDelete}
        onConfirm={() => {
          const target = pendingDelete;
          clearPendingDelete();
          if (target) {
            void run(
              () => adminDeleteStorageBackend(target.id),
              String(content.deleted),
              String(content.deleteFailed),
            );
          }
        }}
      />

      <ConfirmDialog
        open={pendingMasterOff}
        title={content.disableMasterTitle}
        description={content.disableMasterBody}
        actionLabel={content.disableMasterAction}
        cancelLabel={content.cancel}
        busy={busy || !canManage}
        destructive
        onOpenChange={closeWhenClosed(clearPendingMasterOff)}
        onCancel={clearPendingMasterOff}
        onConfirm={() => {
          clearPendingMasterOff();
          void run(
            () => adminSetStorageMaster(false),
            String(content.saved),
            String(content.saveFailed),
          );
        }}
      />

      <ConfirmDialog
        open={pendingDraft !== null}
        title={content.discardDraftTitle}
        description={content.discardDraftBody}
        actionLabel={content.discardDraftAction}
        cancelLabel={content.cancel}
        busy={busy || !canManage}
        onOpenChange={closeWhenClosed(clearPendingDraft)}
        onCancel={clearPendingDraft}
        onConfirm={() => {
          setDraft(pendingDraft);
          clearPendingDraft();
        }}
      />
    </div>
  );
}

/**
 * 构造厂商切换回调（清空上一厂商 endpoint，避免脏域名带入新配置）。
 *
 * @param onChange - 草稿补丁回调
 * @param currentEndpoint - 当前 endpoint
 * @returns Select onValueChange 回调
 */

/**
 * 构造 scope 路由回调（local → null）。
 *
 * @param scope - scope 标识
 * @param onChange - 路由变更回调
 * @returns Select onValueChange 回调
 */

/**
 * 构造 AlertDialog onOpenChange 回调（仅关闭时清理状态）。
 *
 * @param clear - 清理函数
 * @returns onOpenChange 回调
 */
export function closeWhenClosed(clear: () => void): (open: boolean) => void {
  return (open) => {
    if (!open) clear();
  };
}
