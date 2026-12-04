/**
 * A13「APP 用户详情」容器视图：取数、tab 路由、写动作。
 *
 * tab 由 `?tab=` 决定（overview/policy/devices/activity/legacy），
 * 写动作只有两个——解绑成员设备、强制下线——都要求二次确认，
 * 成功后服务端已落审计，这里只做刷新与提示。
 */
"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useReducer, useState, type ReactNode } from "react";

import { cn } from "cn";
import { getLocalizedUrl } from "intlayer";
import { ArrowLeft } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { AdminPageHeader } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Button } from "@/components/ui/button";
import { client } from "@/lib/api/client";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { ForceLogoutDialog, UnbindDeviceDialog } from "./account-detail-device-actions";
import { readErrorCode, readTab } from "./account-detail-helpers";
import {
  ActivityTab,
  type AccountActivity,
  type AccountConsent,
  type AccountDetail,
  type AccountDevice,
  type AccountRuleFile,
  type DetailContent,
  type DetailTab,
  DevicesTab,
  IdentityCard,
  LegacyTab,
  OverviewTab,
  PolicyTab,
  QuotaPlaceholder,
  useAccountDevices,
} from "./account-detail-sections";

/** 首屏聚合取数（detail/consents/activity/ruleFiles/errorCode 同源更新） */
type DetailDataState = {
  detail: AccountDetail | null;
  consents: AccountConsent[];
  activity: AccountActivity | null;
  ruleFiles: AccountRuleFile[];
  ruleFileCursor: string | null;
  errorCode: string | null;
};

type DetailDataAction =
  | {
      type: "loaded";
      detail: AccountDetail;
      consents: AccountConsent[];
      activity: AccountActivity;
      ruleFiles: AccountRuleFile[];
      ruleFileCursor: string | null;
    }
  | { type: "failed"; errorCode: string | null }
  | { type: "ruleFilesAppended"; items: AccountRuleFile[]; ruleFileCursor: string | null };

const initialDetailData: DetailDataState = {
  detail: null,
  consents: [],
  activity: null,
  ruleFiles: [],
  ruleFileCursor: null,
  errorCode: null,
};

function detailDataReducer(state: DetailDataState, action: DetailDataAction): DetailDataState {
  switch (action.type) {
    case "loaded":
      return {
        detail: action.detail,
        consents: action.consents,
        activity: action.activity,
        ruleFiles: action.ruleFiles,
        ruleFileCursor: action.ruleFileCursor,
        errorCode: null,
      };
    case "failed":
      return { ...state, errorCode: action.errorCode };
    case "ruleFilesAppended":
      return {
        ...state,
        ruleFiles: [...state.ruleFiles, ...action.items],
        ruleFileCursor: action.ruleFileCursor,
      };
    default:
      return state;
  }
}

/** 详情加载中/错误/不存在/无权限的统一状态视图。 */
function renderAccountState({
  loading,
  errorCode,
  content,
  backToList,
  onRetry,
}: {
  loading: boolean;
  errorCode: string | null;
  content: DetailContent;
  backToList: ReactNode;
  onRetry: () => void;
}): ReactNode {
  if (loading) {
    return (
      <div className="space-y-6">
        {backToList}
        <LoadingState
          loading
          error={null}
          isEmpty={false}
          texts={{ loading: content.loading.value }}
        />
      </div>
    );
  }
  if (errorCode === "NOT_FOUND") {
    return (
      <div className="space-y-6">
        {backToList}
        <EmptyState
          type="no-result"
          title={content.notFoundTitle.value}
          description={content.notFoundDesc.value}
        />
      </div>
    );
  }
  if (errorCode === "FORBIDDEN") {
    return (
      <div className="space-y-6">
        {backToList}
        <EmptyState
          type="forbidden"
          title={content.forbiddenTitle.value}
          description={content.forbiddenDesc.value}
        />
      </div>
    );
  }
  if (errorCode !== null) {
    return (
      <div className="space-y-6">
        {backToList}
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
      </div>
    );
  }
  return null;
}

/** 详情四请求装载（账号 / 同意 / 活动 / 规则文件）。 */
function useDetailLoader(
  accountId: string,
  dispatchData: (action: DetailDataAction) => void,
  reloadKey: number,
  onLoading: (loading: boolean) => void,
): void {
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- 重新进入即置加载态
    onLoading(true);
    void (async () => {
      try {
        const [account, consentPage, recent, ruleFilePage] = await Promise.all([
          client.appAccountsAdmin.get({ accountId }, { signal: controller.signal }),
          client.appAccountsAdmin.listConsents({ accountId }, { signal: controller.signal }),
          client.appAccountsAdmin.recentActivity(
            { accountId, limit: 15 },
            { signal: controller.signal },
          ),
          client.appAccountsAdmin.listLegacyRuleFiles(
            { accountId, limit: 20 },
            { signal: controller.signal },
          ),
        ]);
        if (cancelled) return;
        dispatchData({
          type: "loaded",
          detail: account,
          consents: consentPage.items,
          activity: recent,
          ruleFiles: ruleFilePage.items,
          ruleFileCursor: ruleFilePage.nextCursor,
        });
      } catch (e) {
        if (!cancelled) dispatchData({ type: "failed", errorCode: readErrorCode(e) });
      } finally {
        if (!cancelled) onLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- setState 引用稳定，加入 deps 不触发额外请求
  }, [accountId, dispatchData, onLoading, reloadKey]);
}

/** 复制反馈：2s 后自动隐藏。 */
function useCopyHint(): { copyHint: boolean; copyValue: (value: string) => void } {
  const [copyHint, setCopyHint] = useState(false);
  useEffect(() => {
    if (!copyHint) return undefined;
    const timer = setTimeout(() => setCopyHint(false), 2000);
    return () => clearTimeout(timer);
  }, [copyHint]);
  const copyValue = (value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopyHint(true);
  };
  return { copyHint, copyValue };
}

/** A13 主体（使用 useSearchParams，需 Suspense） */
// oxlint-disable-next-line complexity, max-lines-per-function -- 页面容器：首屏五请求 + 五 tab + 两个写动作共享同一套 state，拆分会把状态拆散
function AccountDetailBody({ accountId }: { accountId: string }) {
  const content = contractInput<DetailContent>(useIntlayer("admin-app-account-detail"));
  const format = useAppFormatter();
  const router = useRouter();
  const params = useSearchParams();
  const tab = readTab(params.get("tab"));
  const { locale } = useLocale();
  const devicesApi = useAccountDevices(accountId);
  const [{ detail, consents, ruleFiles, ruleFileCursor, activity, errorCode }, dispatchData] =
    useReducer(detailDataReducer, initialDetailData);
  const [ruleFilesBusy, setRuleFilesBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [unbindTarget, setUnbindTarget] = useState<AccountDevice | null>(null);
  const [logoutTarget, setLogoutTarget] = useState<AccountDevice | null>(null);

  const goTab = useCallback(
    (next: DetailTab) => {
      const qs = new URLSearchParams(params.toString());
      if (next === "overview") qs.delete("tab");
      else qs.set("tab", next);
      const query = qs.toString();
      router.replace(query ? `?${query}` : "?", { scroll: false });
    },
    [params, router],
  );

  useDetailLoader(accountId, dispatchData, reloadKey, setLoading);
  const { copyHint, copyValue } = useCopyHint();

  const loadMoreRuleFiles = async (cursor: string) => {
    setRuleFilesBusy(true);
    try {
      const page = await client.appAccountsAdmin.listLegacyRuleFiles({
        accountId,
        limit: 20,
        cursor,
      });
      dispatchData({
        type: "ruleFilesAppended",
        items: page.items,
        ruleFileCursor: page.nextCursor,
      });
    } catch (e) {
      dispatchData({ type: "failed", errorCode: readErrorCode(e) });
    } finally {
      setRuleFilesBusy(false);
    }
  };

  const backToList = (
    <Button variant="ghost" size="sm" asChild>
      <Link href={getLocalizedUrl("/admin/app-accounts", locale)}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {content.backToList.value}
      </Link>
    </Button>
  );

  const stateView = renderAccountState({
    loading,
    errorCode,
    content,
    backToList,
    onRetry: () => setReloadKey((key) => key + 1),
  });
  if (stateView) return stateView;
  if (!detail || !activity) return null;

  const tabItems: Array<{ key: DetailTab; label: string; badge?: number }> = [
    { key: "overview", label: content.tabOverview.value },
    { key: "policy", label: content.tabPolicy.value },
    { key: "devices", label: content.tabDevices.value, badge: detail.devices.total },
    { key: "activity", label: content.tabActivity.value, badge: detail.counts.notificationUnread },
    { key: "legacy", label: content.tabLegacy.value },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={detail.account.displayName ?? detail.account.accountId}
        description={`${detail.account.emailMasked} · ${detail.account.accountId}`}
        action={backToList}
      />

      {notice ? (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm",
            notice.kind === "error"
              ? "border-destructive/40 bg-destructive/5 text-destructive"
              : "border-success/40 bg-success/5 text-success",
          )}
        >
          <span>{notice.text}</span>
          <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
            {content.dismiss.value}
          </Button>
        </div>
      ) : null}

      <IdentityCard
        account={detail.account}
        legacyUserId={detail.legacyUserId}
        locale={locale}
        content={content}
        format={format}
        onCopy={copyValue}
      />
      {copyHint ? (
        <output className="block text-xs text-success">{content.toastCopied.value}</output>
      ) : null}

      <div className="flex flex-wrap gap-1 border-b border-border">
        {tabItems.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => goTab(item.key)}
            aria-current={tab === item.key ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              tab === item.key
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
            {item.badge ? (
              <span className="ml-1 text-xs text-muted-foreground">({item.badge})</span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="space-y-4">
          <OverviewTab
            detail={detail}
            content={content}
            format={format}
            onOpenPolicy={(policyId) => router.push(`/admin/policies/${policyId}`)}
            onGoDevices={() => goTab("devices")}
          />
          <QuotaPlaceholder content={content} />
        </div>
      ) : null}

      {tab === "policy" ? (
        <PolicyTab
          policy={detail.policy}
          content={content}
          format={format}
          onOpenPolicy={(policyId) => router.push(`/admin/policies/${policyId}`)}
        />
      ) : null}

      {tab === "devices" ? (
        <DevicesTab
          devicesApi={devicesApi}
          content={content}
          format={format}
          onCopy={copyValue}
          onUnbind={setUnbindTarget}
          onForceLogout={setLogoutTarget}
        />
      ) : null}

      {tab === "activity" ? (
        <ActivityTab activity={activity} consents={consents} content={content} format={format} />
      ) : null}

      {tab === "legacy" ? (
        <LegacyTab
          account={detail.account}
          legacyUserId={detail.legacyUserId}
          ruleFiles={ruleFiles}
          nextCursor={ruleFileCursor}
          busy={ruleFilesBusy}
          content={content}
          format={format}
          onLoadMore={(cursor) => void loadMoreRuleFiles(cursor)}
        />
      ) : null}

      <UnbindDeviceDialog
        key={unbindTarget?.deviceId ?? "none"}
        accountId={accountId}
        target={unbindTarget}
        content={content}
        onClose={() => setUnbindTarget(null)}
        onDone={(deviceId) => {
          setUnbindTarget(null);
          devicesApi.remove(deviceId);
          setNotice({ kind: "success", text: content.noticeUnbound.value });
          setReloadKey((key) => key + 1);
        }}
      />

      <ForceLogoutDialog
        accountId={accountId}
        target={logoutTarget}
        content={content}
        onClose={() => setLogoutTarget(null)}
        onDone={() => {
          setLogoutTarget(null);
          setNotice({ kind: "success", text: content.noticeForced.value });
          devicesApi.reload();
          setReloadKey((key) => key + 1);
        }}
        onFailed={() => {
          setLogoutTarget(null);
          setNotice({ kind: "error", text: content.noticeForceFailed.value });
        }}
      />
    </div>
  );
}

/**
 * A13 页面视图。
 *
 * @param props.accountId - 路由段 `[accountId]`
 */
export function AccountDetailView({ accountId }: { accountId: string }): React.ReactNode {
  return (
    <Suspense fallback={<LoadingState loading error={null} isEmpty={false} />}>
      <AccountDetailBody accountId={accountId} />
    </Suspense>
  );
}
