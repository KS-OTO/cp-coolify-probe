"use client";

import { useState } from "react";

import { adminListEmailDeliveryLogs } from "@/actions/email";
import { contractInput } from "@/lib/contract/input";

import {
  INITIAL_FILTERS,
  PAGE_SIZE,
  type LogFilters,
  type LogRow,
  type LogStatusFilter,
} from "./log-panel-utils";
import type { EmailContent } from "./smtp-fields";

interface UseLogQueryInput {
  content: EmailContent;
  initialLogs: LogRow[];
  initialTotal: number;
  initialStatus?: LogStatusFilter | undefined;
}

interface UseLogQueryResult {
  logs: LogRow[];
  total: number;
  filters: LogFilters;
  loading: boolean;
  error: string | null;
  lastUpdatedAt: Date | null;
  totalPages: number;
  selected: LogRow | null;
  selectLog: (log: LogRow | null) => void;
  clearSelected: () => void;
  patch: (update: Partial<LogFilters>) => void;
  setKeyword: (keyword: string) => void;
  search: () => void;
  refresh: () => void;
  goToPage: (page: number) => void;
}

function queryInput(next: LogFilters) {
  return {
    page: next.page,
    pageSize: PAGE_SIZE,
    ...(next.status !== "all" ? { status: next.status } : {}),
    ...(next.scenario !== "all" ? { scenario: next.scenario } : {}),
    ...(next.providerId !== "all" ? { providerId: next.providerId } : {}),
    ...(next.keyword.trim() ? { keyword: next.keyword.trim() } : {}),
  };
}

async function fetchLogPage(next: LogFilters, content: EmailContent) {
  const result = await adminListEmailDeliveryLogs(queryInput(next));
  if (!result.ok) {
    throw new Error(result.error?.message ?? String(content.logsLoadFailed));
  }
  const data = contractInput<{ items?: LogRow[]; total?: number } | null>(result.data);
  return { logs: data?.items ?? [], total: data?.total ?? 0 };
}

/** 投递日志查询状态机：筛选、分页、刷新与错误收敛在一处。 */
export function useLogQuery(input: UseLogQueryInput): UseLogQueryResult {
  const { content, initialLogs, initialTotal, initialStatus } = input;
  const [logs, setLogs] = useState<LogRow[]>(initialLogs);
  const [total, setTotal] = useState(initialTotal);
  const [filters, setFilters] = useState<LogFilters>({
    ...INITIAL_FILTERS,
    status: initialStatus ?? "all",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [selected, setSelected] = useState<LogRow | null>(null);

  const query = async (next: LogFilters) => {
    setFilters(next);
    setLoading(true);
    setError(null);
    try {
      const page = await fetchLogPage(next, content);
      setLogs(page.logs);
      setTotal(page.total);
      setLastUpdatedAt(new Date());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(content.logsLoadFailed));
    } finally {
      setLoading(false);
    }
  };

  const patch = (update: Partial<LogFilters>) => {
    void query({ ...filters, ...update, page: 1 });
  };

  return {
    logs,
    total,
    filters,
    loading,
    error,
    lastUpdatedAt,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    selected,
    selectLog: setSelected,
    clearSelected: () => setSelected(null),
    patch,
    setKeyword: (keyword) => setFilters((prev) => ({ ...prev, keyword })),
    search: () => void query({ ...filters, page: 1 }),
    refresh: () => void query(filters),
    goToPage: (page) => void query({ ...filters, page }),
  };
}
