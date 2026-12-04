/**
 * A14「防护配置详情」容器视图：取数、停用动作、错误态分流。
 *
 * 条目区（筛选 / 翻页）自管状态，见 `policy-detail-entries.tsx`。
 */
"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";

import { getLocalizedUrl } from "intlayer";
import { ArrowLeft } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { AdminPageHeader } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { client } from "@/lib/api/client";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { PolicyEntriesPanel } from "./policy-detail-entries";
import {
  DevicesSection,
  NetworkSection,
  type PolicyDetail,
  type PolicyDetailContent,
  type PolicyReceipt,
  ReceiptsSection,
  VersionBar,
} from "./policy-detail-sections";

/** 回执条数 */
const RECEIPT_LIMIT = 10;

/** oRPC 错误码：契约错误取 `code`，其余一律按服务端内部错误处理 */
function readErrorCode(error: unknown): string {
  if (error !== null && typeof error === "object" && "code" in error) {
    const { code } = error;
    if (typeof code === "string") return code;
  }
  return "INTERNAL_ERROR";
}

/**
 * 读取失败态：无权 / 不存在 / 其他错误（可重试）。
 *
 * @param errorCode - `readErrorCode` 的归一化错误码
 * @param content - 三语字典
 * @param onRetry - 重试回调（仅其他错误态显示按钮）
 */
function loadFailure(
  errorCode: string | null,
  content: PolicyDetailContent,
  onRetry: () => void,
): React.ReactNode {
  if (errorCode === "FORBIDDEN") {
    return (
      <EmptyState
        type="forbidden"
        title={content.forbiddenTitle.value}
        description={content.forbiddenDesc.value}
      />
    );
  }
  if (errorCode === "NOT_FOUND") {
    return (
      <EmptyState
        type="empty"
        title={content.notFoundTitle.value}
        description={content.notFoundDesc.value}
      />
    );
  }
  return (
    <EmptyState
      type="error"
      title={content.errorTitle.value}
      description={content.errorDesc.value}
      action={
        <Button variant="outline" onClick={onRetry}>
          {content.retry.value}
        </Button>
      }
    />
  );
}

/** 详情三请求装载（策略 / 网络 / 回执）。 */
function usePolicyDetailData(policyId: string) {
  const [detail, setDetail] = useState<PolicyDetail | null>(null);
  const [networkPolicy, setNetworkPolicy] = useState<Record<string, unknown> | null>(null);
  const [receipts, setReceipts] = useState<PolicyReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- 重新进入即置加载态
    setLoading(true);
    void (async () => {
      try {
        const [policy, network, receiptPage] = await Promise.all([
          client.policiesAdmin.get({ policyId }, { signal: controller.signal }),
          client.policiesAdmin.getNetwork({ policyId }, { signal: controller.signal }),
          client.policiesAdmin.listReceipts(
            { policyId, limit: RECEIPT_LIMIT },
            { signal: controller.signal },
          ),
        ]);
        if (cancelled) return;
        setDetail(policy);
        setNetworkPolicy(network.networkPolicy);
        setReceipts(receiptPage.items);
        setErrorCode(null);
      } catch (e) {
        if (!cancelled) setErrorCode(readErrorCode(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reloadKey 仅作重取触发器
  }, [policyId, reloadKey]);

  const retry = useCallback(() => setReloadKey((key) => key + 1), []);
  return { detail, networkPolicy, receipts, loading, errorCode, retry };
}

/** 详情主体（使用 useIntlayer，需 Suspense） */
// oxlint-disable-next-line max-lines-per-function -- JSX 组合体：首屏三请求 + 停用弹窗共享同一套 state，拆分会把状态拆散
function PolicyDetailBody({ policyId }: { policyId: string }) {
  const content = contractInput<PolicyDetailContent>(useIntlayer("admin-policy-detail"));
  const format = useAppFormatter();
  const { locale } = useLocale();

  const { detail, networkPolicy, receipts, loading, errorCode, retry } =
    usePolicyDetailData(policyId);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [reason, setReason] = useState("");
  const [deactivateBusy, setDeactivateBusy] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openDeactivate = useCallback(() => {
    setConfirmName("");
    setReason("");
    setDeactivateError(null);
    setDeactivateOpen(true);
  }, []);

  const submitDeactivate = useCallback(async () => {
    if (!detail) return;
    if (confirmName !== detail.name) {
      setDeactivateError(content.errConfirmMismatch.value);
      return;
    }
    setDeactivateBusy(true);
    setDeactivateError(null);
    try {
      await client.policiesAdmin.deactivate({
        policyId,
        confirmName,
        reason: reason.trim() ? reason.trim() : undefined,
      });
      setDeactivateOpen(false);
      setNotice(content.noticeDeactivated.value);
      retry();
    } catch (e) {
      const code = readErrorCode(e);
      setDeactivateError(
        code === "CONFLICT"
          ? content.errAlreadyArchived.value
          : code === "VALIDATION_ERROR"
            ? content.errConfirmMismatch.value
            : content.errGeneric.value,
      );
    } finally {
      setDeactivateBusy(false);
    }
  }, [confirmName, content, detail, policyId, reason, retry]);

  if (loading) {
    return (
      <div className="space-y-4">
        <LoadingState loading error={null} isEmpty={false} />
      </div>
    );
  }

  if (errorCode !== null || !detail) {
    return loadFailure(errorCode, content, retry);
  }

  const archived = detail.status === "archived";
  const confirmReady = confirmName === detail.name;
  const accountHref = getLocalizedUrl(`/admin/app-accounts/${detail.accountId}`, locale);
  const devicesHref = getLocalizedUrl(
    `/admin/app-accounts/${detail.accountId}?tab=devices`,
    locale,
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={detail.name}
        description={
          <Link
            className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline"
            href={accountHref}
          >
            <ArrowLeft className="size-4" aria-hidden />
            {content.backToAccount.value}
          </Link>
        }
        action={
          archived ? null : (
            <Button variant="destructive" onClick={openDeactivate}>
              {content.deactivateAction.value}
            </Button>
          )
        }
      />

      {archived ? (
        <output className="block rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {content.archivedNotice.value}
        </output>
      ) : null}

      {notice ? (
        <output className="flex items-center justify-between gap-3 rounded-md border border-success/40 bg-success/5 px-3 py-2 text-sm text-success">
          <span>{notice}</span>
          <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
            {content.dismiss.value}
          </Button>
        </output>
      ) : null}

      <VersionBar detail={detail} content={content} format={format} accountHref={accountHref} />

      <PolicyEntriesPanel
        policyId={policyId}
        counts={detail.kindCounts}
        content={content}
        format={format}
        errorText={content.errEntriesLoad.value}
      />

      <NetworkSection
        networkPolicy={networkPolicy}
        open={networkOpen}
        onToggle={() => setNetworkOpen((open) => !open)}
        content={content}
      />

      <DevicesSection
        devices={detail.devices}
        content={content}
        format={format}
        viewAllHref={devicesHref}
      />

      <ReceiptsSection receipts={receipts} content={content} format={format} />

      <Dialog open={deactivateOpen} onOpenChange={setDeactivateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{content.deactivateTitle.value}</DialogTitle>
            <DialogDescription>{content.deactivateDesc.value}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="deactivate-confirm">{content.confirmNameLabel.value}</Label>
              <Input
                id="deactivate-confirm"
                value={confirmName}
                onChange={(event) => setConfirmName(event.target.value)}
                placeholder={detail.name}
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="deactivate-reason">{content.reasonLabel.value}</Label>
              <Input
                id="deactivate-reason"
                value={reason}
                maxLength={200}
                onChange={(event) => setReason(event.target.value)}
                placeholder={content.reasonPlaceholder.value}
                autoComplete="off"
              />
            </div>
            {deactivateError ? (
              <p className="text-sm text-destructive" role="alert">
                {deactivateError}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeactivateOpen(false)}>
              {content.cancel.value}
            </Button>
            <Button
              variant="destructive"
              disabled={!confirmReady || deactivateBusy}
              onClick={() => void submitDeactivate()}
            >
              {deactivateBusy ? content.busy.value : content.confirm.value}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A14 导出（Suspense 由路由页提供） */
export function PolicyDetailView({ policyId }: { policyId: string }) {
  return (
    <Suspense fallback={<LoadingState loading error={null} isEmpty={false} />}>
      <PolicyDetailBody policyId={policyId} />
    </Suspense>
  );
}
