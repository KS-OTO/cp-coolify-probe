"use client";

import { useCallback, useState } from "react";

import { useIntlayer } from "next-intlayer";

import { createAuditActionLabeler } from "@/app/[locale]/admin/audit/action-labels";
import {
  AuditLogPage,
  FilterSelect,
  UserFilterField,
} from "@/app/[locale]/admin/audit/audit-log-page";
import {
  LEGACY_OPERATION_TYPES,
  buildOperationLogColumns,
  fetchOperationLogs,
  type OperationLogItem,
} from "@/app/[locale]/admin/audit/log-columns";
import { OperationLogDetailDrawer } from "@/app/[locale]/admin/audit/log-detail-drawers";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

/**
 * A09 操作日志审计页（shadcn 体系）。
 *
 * 用户故事：作为管理员，我需要审计平台写操作——
 * - 按用户（userId 选择器）与操作类型筛选；类型选项来自接口 `distinctTypes`
 *   （库内实际词表，兼容历史 CRUD 值；接口未返回时回退历史词表）；
 * - 列表展示用户 / 操作人 / 类型 / 状态 / 目标资源 / 摘要 / IP / 时间；
 *   失败行以 destructive 徽章显式可见；
 * - 详情抽屉补充目标 ID / 错误码 / metadata / 请求 ID / 角色 / 来源；
 * - 列定义与详情抽屉复用 `log-columns`（与用户详情页日志卡同一来源）；
 * - 加载中给出骨架屏，查询失败给出可重试错误态（不伪装成空数据），筛选项无命中展示无结果态。
 *
 * @returns 操作日志页面 JSX
 */
export default function OperationLogPage() {
  const content = useIntlayer("admin-operation-log");
  const actionLabels = useIntlayer("admin-audit-action-labels");
  const shared = useIntlayer("admin-pages");
  const { formatDate } = useAppFormatter();
  const queryFailed = String(shared["admin-pages.queryFailed"]);
  const fetchPage = useCallback(
    (page: number, userId: string) => fetchOperationLogs(page, userId, queryFailed),
    [queryFailed],
  );
  const [typeFilter, setTypeFilter] = useState<string>("all");
  // #126：当前查看详情的行（null = 抽屉关闭）
  const [detailItem, setDetailItem] = useState<OperationLogItem | null>(null);

  // P2-16：动作串 → 「资源 · 动词」；未知动作回退原始串
  const labelAction = createAuditActionLabeler(actionLabels);

  const columns = buildOperationLogColumns({
    content,
    formatDate,
    detailLabel: shared["admin-pages.detail"],
    onDetail: setDetailItem,
    actionLabel: labelAction,
  });

  return (
    <>
      <AuditLogPage<OperationLogItem>
        title={content.title}
        columns={columns}
        rowKey={(row) => row.id}
        fetchPage={fetchPage}
        basePath="/admin/audit/operation-log"
        match={(log) => typeFilter === "all" || log.operationType === typeFilter}
        matchActive={typeFilter !== "all"}
        renderFilters={({ userId, onUserChange, data }) => {
          const typeOptions = data?.distinctTypes?.length
            ? data.distinctTypes
            : LEGACY_OPERATION_TYPES;
          return (
            <>
              <UserFilterField
                id="op-user-filter"
                label={String(content.colUserId)}
                value={userId}
                onChange={onUserChange}
              />
              <FilterSelect
                label={content.colType}
                value={typeFilter}
                onChange={setTypeFilter}
                triggerClassName="w-44"
                options={[
                  { value: "all", label: shared["admin-pages.all"] },
                  ...typeOptions.map((type) => ({
                    value: type,
                    label: labelAction(type),
                  })),
                ]}
              />
            </>
          );
        }}
      />
      <OperationLogDetailDrawer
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
