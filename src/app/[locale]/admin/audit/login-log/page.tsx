"use client";

import { useCallback, useState } from "react";

import { useIntlayer } from "next-intlayer";

import {
  AuditLogPage,
  FilterSelect,
  UserFilterField,
} from "@/app/[locale]/admin/audit/audit-log-page";
import {
  buildLoginLogColumns,
  fetchLoginLogs,
  type LoginLogItem,
} from "@/app/[locale]/admin/audit/log-columns";
import { LoginLogDetailDrawer } from "@/app/[locale]/admin/audit/log-detail-drawers";
import { asEnum } from "@/db/rows";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

/** 登录结果筛选值 */
type ResultFilter = "all" | "success" | "failed";

/**
 * A10 登录日志审计页（shadcn 体系）。
 *
 * 用户故事：作为管理员，我需要审计账号登录情况——
 * - 按用户（userId 选择器）与登录结果（全部 / 成功 / 失败）筛选，变更后回到第 1 页；
 * - 列表展示用户 / 邮箱 / IP / User-Agent / 结果 / 失败原因 / 时间（结果以状态标签着色）；
 * - 详情抽屉展示账号 / 客户端 / 结果三组完整字段；
 * - 列定义与详情抽屉复用 `log-columns`（与用户详情页日志卡同一来源）；
 * - 加载中给出骨架屏，查询失败给出可重试错误态（不伪装成空数据），筛选项无命中展示无结果态。
 *
 * @returns 登录日志页面 JSX
 */
export default function LoginLogPage() {
  const content = useIntlayer("admin-login-log");
  const shared = useIntlayer("admin-pages");
  const queryFailed = String(shared["admin-pages.queryFailed"]);
  const fetchPage = useCallback(
    (page: number, userId: string) => fetchLoginLogs(page, userId, queryFailed),
    [queryFailed],
  );
  const { formatDate } = useAppFormatter();
  const [result, setResult] = useState<ResultFilter>("all");
  // #126：当前查看详情的行（null = 抽屉关闭）
  const [detailItem, setDetailItem] = useState<LoginLogItem | null>(null);

  const columns = buildLoginLogColumns({
    content,
    formatDate,
    detailLabel: shared["admin-pages.detail"],
    onDetail: setDetailItem,
  });

  return (
    <>
      <AuditLogPage<LoginLogItem>
        title={content.title}
        columns={columns}
        rowKey={(row) => row.id}
        fetchPage={fetchPage}
        basePath="/admin/audit/login-log"
        match={(log) => result === "all" || log.result === result}
        matchActive={result !== "all"}
        renderFilters={({ userId, onUserChange }) => (
          <>
            <UserFilterField
              id="login-user-filter"
              label={String(content.colUserId)}
              value={userId}
              onChange={onUserChange}
            />
            <FilterSelect
              label={content.colResult}
              value={result}
              onChange={(next) =>
                setResult(asEnum(next, ["all", "success", "failed"] as const, "all"))
              }
              triggerClassName="w-32"
              options={[
                { value: "all", label: shared["admin-pages.all"] },
                { value: "success", label: content.resultSuccess },
                { value: "failed", label: content.resultFailed },
              ]}
            />
          </>
        )}
      />
      <LoginLogDetailDrawer
        open={detailItem !== null}
        onOpenChange={(open) => {
          void (!open && setDetailItem(null));
        }}
        item={detailItem}
        content={content}
        formatDate={formatDate}
      />
    </>
  );
}
