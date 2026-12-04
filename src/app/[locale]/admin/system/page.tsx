"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import type { ActionResult } from "@/actions/action-result";
import {
  adminGetSystemSettings,
  adminUpdateSecuritySettings,
  adminUpdateSiteSettings,
  type SystemSettingsForm,
} from "@/actions/system-settings";
import { AdminPageHeader } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { displayText } from "@/lib/text";

import { SecuritySettingsForm } from "./security-settings-form";
import { isGroupDirty, pickGroup, type SystemSettingsGroup } from "./settings-groups";
import { SiteSettingsForm } from "./site-settings-form";
import { StorageSettings } from "./storage-settings";

/** 单组本地的提交状态（pending 与错误互不串组） */
interface GroupState {
  pending: boolean;
  error: string | null;
}

/** 空闲状态（各分组共用同一只读常量） */
const IDLE_GROUP_STATE: GroupState = { pending: false, error: null };

/** 分组初始状态 */
const INITIAL_GROUP_STATES: Record<SystemSettingsGroup, GroupState> = {
  site: IDLE_GROUP_STATE,
  security: IDLE_GROUP_STATE,
};

/** 单组保存函数签名（组 action 只接收本组载荷） */
type GroupSave = (input: unknown) => Promise<ActionResult<Partial<SystemSettingsForm>>>;

/** 系统设置 Tab（URL `?tab=` 深链；对象存储在各增量就绪后加入） */
const ADMIN_SETTINGS_TABS = ["site", "security", "storage", "advanced"] as const;
type AdminSettingsTab = (typeof ADMIN_SETTINGS_TABS)[number];

/**
 * 判断 URL tab 是否为已知值。
 *
 * @param value - query 值
 * @returns 合法 tab 时收窄类型
 */
function isAdminSettingsTab(value: string | null): value is AdminSettingsTab {
  return value !== null && (ADMIN_SETTINGS_TABS as readonly string[]).includes(value);
}

/**
 * 系统设置页：按现有字段分组拆成站点信息 / 安全策略 / 邮件模板三组独立表单，
 * 每组独立校验、独立提交、独立保存按钮；一组失败不清空其它组输入（A09）。
 *
 * @returns 系统设置页 JSX
 */
function AdminSystemSettingsPage() {
  const content = useIntlayer("admin-system");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: AdminSettingsTab = isAdminSettingsTab(rawTab) ? rawTab : "site";
  const [form, setForm] = useState<SystemSettingsForm | null>(null);
  const [baseline, setBaseline] = useState<SystemSettingsForm | null>(null);
  const [groups, setGroups] =
    useState<Record<SystemSettingsGroup, GroupState>>(INITIAL_GROUP_STATES);
  const [loadFailed, setLoadFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await adminGetSystemSettings();
      if (!result.ok || !result.data) {
        setForbidden(result.error?.code === "FORBIDDEN");
        throw new Error(result.error?.message ?? "load failed");
      }
      setForm(result.data);
      setBaseline(result.data);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 首屏异步加载；setState 发生在 await 之后
    void load();
  }, [load]);

  const patchForm = useCallback((patch: Partial<SystemSettingsForm>) => {
    setForm((current) => (current ? { ...current, ...patch } : current));
  }, []);

  /** logo 上传/删除已即时落库：同步表单与基线，避免本组被误判为未保存 */
  const commitLogo = useCallback((siteLogo: string) => {
    setForm((current) => (current ? { ...current, siteLogo } : current));
    setBaseline((current) => (current ? { ...current, siteLogo } : current));
  }, []);

  /** 切换 Tab：写入 URL query，保持刷新/深链/前进后退一致 */
  const setTab = useCallback(
    (next: string) => {
      if (!isAdminSettingsTab(next)) return;
      router.replace(`${pathname}?tab=${next}`, { scroll: false });
    },
    [pathname, router],
  );

  const submitGroup = useCallback(
    async (group: SystemSettingsGroup, save: GroupSave, successMessage: string) => {
      if (!form || !baseline || groups[group].pending || !isGroupDirty(group, form, baseline)) {
        return;
      }
      setGroups((prev) => ({ ...prev, [group]: { pending: true, error: null } }));
      try {
        const result = await save(pickGroup(group, form));
        if (!result.ok || !result.data) {
          setGroups((prev) => ({
            ...prev,
            [group]: { pending: false, error: result.error?.message ?? content.msgSaveFailed },
          }));
        } else {
          // 服务端回传本组规范化后的值（trim / secret 清空），只合并本组字段
          const saved = result.data;
          setForm((current) => (current ? { ...current, ...saved } : current));
          setBaseline((current) => (current ? { ...current, ...saved } : current));
          setGroups((prev) => ({ ...prev, [group]: IDLE_GROUP_STATE }));
          toast.success(successMessage);
        }
      } catch {
        setGroups((prev) => ({
          ...prev,
          [group]: { pending: false, error: content.msgSaveFailed },
        }));
      }
    },
    [baseline, content.msgSaveFailed, form, groups],
  );

  if (!form) {
    return (
      <div className="flex flex-col gap-4">
        <AdminPageHeader title={content.title} description={content.description} />
        {forbidden ? (
          <EmptyState type="forbidden" />
        ) : loadFailed ? (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-destructive text-sm">
              {content.msgLoadFailed}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setLoadFailed(false);
                void load();
              }}
            >
              {content.retry}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3" data-testid="settings-loading">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
      </div>
    );
  }

  const isDirty = (group: SystemSettingsGroup) =>
    baseline !== null && isGroupDirty(group, form, baseline);

  return (
    <div className="flex flex-col gap-4">
      <AdminPageHeader title={content.title} description={content.description} />
      <Tabs value={activeTab} onValueChange={setTab}>
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="site">
            {content.tabSite}
            {isDirty("site") ? <span aria-hidden="true">•</span> : null}
          </TabsTrigger>
          <TabsTrigger value="security">
            {content.tabSecurity}
            {isDirty("security") ? <span aria-hidden="true">•</span> : null}
          </TabsTrigger>
          <TabsTrigger value="storage">{content.tabStorage}</TabsTrigger>
          <TabsTrigger value="advanced">{content.tabAdvanced}</TabsTrigger>
        </TabsList>

        {/* forceMount：切换 Tab 不卸载表单，避免未保存输入丢失 */}
        <TabsContent value="site" forceMount className={activeTab === "site" ? "" : "hidden"}>
          <SiteSettingsForm
            values={pickGroup("site", form)}
            disabled={groups.site.pending}
            pending={groups.site.pending}
            dirty={isDirty("site")}
            error={groups.site.error}
            onSubmit={(event) => {
              event.preventDefault();
              void submitGroup("site", adminUpdateSiteSettings, content.msgSiteSaved);
            }}
            onChange={patchForm}
            onLogoCommitted={commitLogo}
          />
        </TabsContent>
        <TabsContent
          value="security"
          forceMount
          className={activeTab === "security" ? "" : "hidden"}
        >
          <SecuritySettingsForm
            values={pickGroup("security", form)}
            disabled={groups.security.pending}
            pending={groups.security.pending}
            dirty={isDirty("security")}
            error={groups.security.error}
            onSubmit={(event) => {
              event.preventDefault();
              void submitGroup("security", adminUpdateSecuritySettings, content.msgSecuritySaved);
            }}
            onChange={patchForm}
          />
        </TabsContent>
        <TabsContent value="storage" forceMount className={activeTab === "storage" ? "" : "hidden"}>
          <StorageSettings />
        </TabsContent>
        <TabsContent
          value="advanced"
          forceMount
          className={activeTab === "advanced" ? "" : "hidden"}
        >
          <div className="flex flex-col gap-4">
            <section
              aria-labelledby="maintenance-mode-title"
              className="rounded-lg border border-dashed p-4 text-sm"
            >
              <h2 id="maintenance-mode-title" className="font-medium">
                {content.maintenanceTitle}
              </h2>
              <p className="mt-1 text-muted-foreground">{content.maintenanceDisabledNote}</p>
            </section>
            <section className="rounded-lg border p-4 text-sm">
              <h2 className="font-medium">{content.advancedTitle}</h2>
              <p className="mt-1 text-muted-foreground">{content.advancedDescription}</p>
              <ul className="mt-3 flex flex-col gap-1">
                <li>
                  <Link
                    className="text-primary underline-offset-4 hover:underline"
                    href={`/${displayText(locale)}/admin/email`}
                  >
                    {content.linkEmail}
                  </Link>
                </li>
                <li>
                  <Link
                    className="text-primary underline-offset-4 hover:underline"
                    href={`/${displayText(locale)}/admin/system/sms`}
                  >
                    {content.linkSms}
                  </Link>
                </li>
                <li>
                  <Link
                    className="text-primary underline-offset-4 hover:underline"
                    href={`/${displayText(locale)}/admin/status`}
                  >
                    {content.linkStatus}
                  </Link>
                </li>
              </ul>
            </section>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * 页面默认导出（useSearchParams 需要 Suspense 边界——react-doctor）。
 *
 * @returns 带 Suspense 边界的系统设置页
 */
export default function AdminSystemSettingsRoute() {
  return (
    <Suspense fallback={null}>
      <AdminSystemSettingsPage />
    </Suspense>
  );
}
