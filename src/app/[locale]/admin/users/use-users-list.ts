"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getLocalizedUrl } from "intlayer";
import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import { adminListOAuthProviders } from "@/actions/oauth-providers";
import { adminListRoleOptions } from "@/actions/roles";
import { adminListUsers } from "@/actions/users";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { downloadCsv, toCsv } from "@/lib/utils/csv";

import { filtersFromSearchParams, filtersToSearchParams, type ListFilters } from "./list-filters";
import type { RoleOption } from "./user-dialogs";
import { buildUserListQuery, emptyUserListFilters } from "./user-list-query";
import type { UserItem } from "./user-table";

/**
 * 用户列表数据层：筛选状态 ⇄ URL、列表请求、角色 / 登录方式候选与 CSV 导出。
 *
 * 用户故事：作为平台管理员，我需要检索并维护系统用户，且筛选条件可刷新保持、
 * 可深链分享；快速翻页 / 搜索时旧响应不得覆盖新数据。
 *
 * @returns 列表状态、筛选操作、数据加载与候选项
 */
// oxlint-disable-next-line max-lines-per-function -- 列表数据层 hook：筛选 ⇄ URL、列表请求、候选项与 CSV 导出共享同一组 ref/state，拆分会拆散请求竞态守卫
export function useUsersList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useLocale();
  const content = useIntlayer("admin-users");
  const shared = useIntlayer("admin-pages");
  const { formatDate } = useAppFormatter();
  const queryFailed = String(shared["admin-pages.queryFailed"]);

  const [users, setUsers] = useState<UserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** 权限不足（FORBIDDEN）：页面渲染禁止访问空态而非可重试错误 */
  const [forbidden, setForbidden] = useState(false);
  // 列表状态与 URL query 双向同步（规划 A02-006）：初值从 URL 读取，变更写回 URL
  const [filters, setFilters] = useState<ListFilters>(() => filtersFromSearchParams(searchParams));
  const {
    page,
    search,
    searchDraft,
    role,
    loginMethod,
    status,
    kind,
    devices,
    policy,
    consent,
    createdFrom,
    createdTo,
    phoneBound,
    phoneVerified,
  } = filters;

  /** 将筛选状态写回 URL（可刷新保持 / 可深链分享） */
  const syncUrl = useCallback(
    (next: ListFilters) => {
      const query = filtersToSearchParams(next);
      router.replace(getLocalizedUrl(`/admin/users${query ? `?${query}` : ""}`, locale), {
        scroll: false,
      });
    },
    [router, locale],
  );

  /** 应用筛选变更：更新状态并写回 URL（事件回调中执行，非渲染期） */
  const applyFilters = (patch: Partial<ListFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    syncUrl(next);
  };

  /** 浏览器前进/后退时 URL 变化 → 同步状态（OCR-B3：统一 parseFilters）——外部系统（URL）同步 */
  useEffect(() => {
    // oxlint-disable-next-line
    setFilters(filtersFromSearchParams(searchParams));
  }, [searchParams]);

  // #1 体验审查：编辑角色可选列表读系统角色目录（全部角色含禁用，与 /admin/roles 一致）
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);
  // A-72：登录方式候选来自 oauth_providers 表（+ email 凭证），不再硬编码 provider 名单
  const emailLoginLabel = String(content.optionLoginEmail);
  // ref 稳定引用：字典标签不参与 effect 依赖（locale 切换会重挂载本页）
  const emailLoginLabelRef = useRef(emailLoginLabel);
  const [loginMethodOptions, setLoginMethodOptions] = useState<
    Array<{ id: string; label: string }>
  >([{ id: "email", label: emailLoginLabel }]);

  /** 请求序号：丢弃过期响应（快速翻页/搜索时防旧响应覆盖新数据） */
  const requestSeq = useRef(0);

  /** 查询相关筛选（排除 searchDraft；输入草稿不触发请求） */
  const queryFilters = useMemo(
    () => ({
      page,
      search,
      searchDraft: "",
      role,
      loginMethod,
      status,
      kind,
      devices,
      policy,
      consent,
      createdFrom,
      createdTo,
      phoneBound,
      phoneVerified,
    }),
    [
      page,
      search,
      role,
      loginMethod,
      status,
      kind,
      devices,
      policy,
      consent,
      createdFrom,
      createdTo,
      phoneBound,
      phoneVerified,
    ],
  );

  /** 拉取用户列表（search 条件化传参，避免 undefined 键进 action 日志） */
  // oxlint-disable-next-line complexity -- 列表拉取：五路筛选 + 分页 + 角色目录旁加载 + stale 响应丢弃集中在一处
  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const [res, rolesRes] = await Promise.all([
        adminListUsers(buildUserListQuery(queryFilters)),
        adminListRoleOptions(),
      ]);
      if (rolesRes.ok && rolesRes.data) {
        setRoleOptions(contractInput<RoleOption[]>(rolesRes.data));
      }
      if (seq !== requestSeq.current) return; // 过期响应丢弃
      if (res.ok) {
        const data = contractInput<{ items: UserItem[]; total: number }>(res.data);
        setUsers(data.items);
        setTotal(data.total);
      } else {
        setError(res.error?.message ?? queryFailed);
        setForbidden(res.error?.code === "FORBIDDEN");
      }
    } catch {
      // 传输异常同样收敛为错误态，避免 loading 永久卡死（react-doctor）
      setError(queryFailed);
    } finally {
      // Loading flag 重置收敛在 finally（异常时避免永久 loading——react-doctor）
      setLoading(false);
    }
  }, [queryFilters, queryFailed]);

  /** A-72：登录方式筛选项一次加载（oauth_providers 表 + email 凭证；失败保留默认项） */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const providersRes = await adminListOAuthProviders();
      if (cancelled || !providersRes.ok || !Array.isArray(providersRes.data)) return;
      const providers = contractInput<Array<{ providerId?: unknown; name?: unknown }>>(
        providersRes.data,
      );
      setLoginMethodOptions([
        { id: "email", label: emailLoginLabelRef.current },
        ...providers
          .filter(
            (p): p is { providerId: string; name?: string } => typeof p.providerId === "string",
          )
          .map((p) => ({ id: p.providerId, label: p.name ?? p.providerId })),
      ]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  /** 搜索草稿变更（受控输入；提交时才写回 URL） */
  const setSearchDraft = (value: string) => setFilters((prev) => ({ ...prev, searchDraft: value }));

  /** 提交搜索：重置到第一页并写回 URL */
  const handleSearchSubmit = () => {
    applyFilters({ search: searchDraft.trim(), page: 1 });
  };

  /** 重置筛选：清空全部筛选并回到第 1 页 */
  const handleResetFilters = () => {
    applyFilters(emptyUserListFilters());
  };

  /**
   * 导出当前页用户为 CSV（含手机号与验证状态；管理员专用数据出口）。
   *
   * 仅导出已加载的当前页，避免为导出打满全表分页请求；文件名带 locale 日期。
   */
  const handleExportCsv = () => {
    if (users.length === 0) {
      toast.error(content.exportEmpty);
      return;
    }
    const header = [
      String(content.colName),
      String(content.colEmail),
      String(content.colPhone),
      String(content.phoneVerified),
      String(content.colRole),
      String(content.colStatus),
      String(content.colCreatedAt),
    ];
    const rows = users.map((user) => [
      user.name,
      user.email,
      user.phoneNumber,
      user.phoneNumber ? (user.phoneNumberVerified ? "true" : "false") : "",
      user.role,
      user.banned ? "banned" : user.emailVerified === false ? "pending_email" : "active",
      user.createdAt,
    ]);
    downloadCsv(`users-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([header, ...rows]));
    toast.success(content.exportCsvDone.replace("{count}", String(users.length)));
  };

  /** 分页跳转：写回 URL */
  const handlePageChange = (next: number) => {
    applyFilters({ page: next });
  };

  return {
    users,
    total,
    loading,
    error,
    forbidden,
    filters,
    roleOptions,
    loginMethodOptions,
    applyFilters,
    setSearchDraft,
    handleSearchSubmit,
    handleResetFilters,
    handleExportCsv,
    handlePageChange,
    load,
    content,
    shared,
    formatDate,
    router,
    locale,
  };
}
