"use client";

/**
 * 邮件网关面板状态层：草稿装配、配置拉取与保存编排。
 *
 * @remarks 从 `gateway-panel.tsx` 拆出（文件复杂度门禁）；组件层只负责渲染。
 */
import { useEffect, useState } from "react";

import { useIntlayer } from "next-intlayer";

import { adminGetEmailGateway, adminSaveEmailGateway } from "@/actions/email-gateway-actions";

import type { ProviderRow } from "./email-management-view";
import type { RouteDraft } from "./gateway-route-card";
import type { EmailContent } from "./smtp-fields";

const DEFAULT_LIMIT = 300;
const DEFAULT_RETRIES = 5;

/** 网关路由写入形状（DAL 入参子集）。 */
export type GatewayRouteInput = readonly {
  providerId: string;
  priority: number;
  dailyLimit: number;
  maxRetries: number;
  sentToday: number;
}[];

/** 拉取到的网关配置。 */
export type GatewaySettings = { timezone: string; routes: GatewayRouteInput };

/**
 * 账号列表 → 草稿（已接入的取路由参数，未接入的按序号/默认值）。
 *
 * @param providers - SMTP 账号列表
 * @param routes - 已保存的网关路由
 * @returns 草稿列表（保持 providers 顺序）
 */
export function toDraft(
  providers: readonly ProviderRow[],
  routes: GatewayRouteInput,
): RouteDraft[] {
  const byId = new Map(routes.map((route) => [route.providerId, route]));
  return providers.map((provider, index) => {
    const route = byId.get(provider.id);
    return {
      providerId: provider.id,
      providerName: provider.name,
      providerHost: provider.host,
      selected: Boolean(route),
      priority: route?.priority ?? index + 1,
      dailyLimit: route?.dailyLimit ?? DEFAULT_LIMIT,
      maxRetries: route?.maxRetries ?? DEFAULT_RETRIES,
      sentToday: route?.sentToday ?? 0,
    };
  });
}

/** 已接入账号按优先级展示，未接入账号排在其后。 */
export function sortDrafts(drafts: RouteDraft[]): RouteDraft[] {
  return drafts.toSorted((left, right) => {
    if (left.selected !== right.selected) return left.selected ? -1 : 1;
    return left.selected ? left.priority - right.priority : 0;
  });
}

/** 优先级是否重复（保存前阻断）。 */
export function hasPriorityConflict(routes: readonly RouteDraft[]): boolean {
  const seen = new Set<number>();
  for (const route of routes) {
    if (seen.has(route.priority)) return true;
    seen.add(route.priority);
  }
  return false;
}

/** 拉取并归一化网关配置；失败返回错误文案（空串表示静默降级）。 */
async function loadGatewaySettings(
  content: EmailContent,
): Promise<{ settings: GatewaySettings | null; error: string | null }> {
  try {
    const result = await adminGetEmailGateway();
    if (result.ok && result.data) return { settings: result.data, error: null };
    return {
      settings: null,
      error: result.ok ? null : (result.error?.message ?? String(content.gatewayLoadFailed)),
    };
  } catch {
    return { settings: null, error: null };
  }
}

/** 拉取网关配置并装配草稿；providers 变化仅首次装配需要。 */
export function useGatewayData(providers: readonly ProviderRow[]) {
  const content = useIntlayer("admin-email");
  const [timezone, setTimezone] = useState("UTC");
  const [drafts, setDrafts] = useState<RouteDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applySettings = (data: GatewaySettings) => {
    setTimezone(data.timezone);
    setDrafts(sortDrafts(toDraft(providers, data.routes)));
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { settings, error: loadError } = await loadGatewaySettings(content);
      if (!alive) return;
      if (settings) applySettings(settings);
      else setDrafts(toDraft(providers, []));
      setError(loadError);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
    // providers 变化仅首次装配需要；content 为 intlayer proxy，不入依赖
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [providers]);

  return { timezone, setTimezone, drafts, setDrafts, loading, error, setError, applySettings };
}

/** 保存草稿；成功返回 null，失败返回可展示的错误文案。 */
export async function persistGateway(
  timezone: string,
  selected: readonly RouteDraft[],
  content: EmailContent,
): Promise<string | null> {
  try {
    const result = await adminSaveEmailGateway({
      timezone,
      routes: selected.map((route) => ({
        providerId: route.providerId,
        priority: route.priority,
        dailyLimit: route.dailyLimit,
        maxRetries: route.maxRetries,
      })),
    });
    if (result.ok) return null;
    return result.error?.code === "PRIORITY_CONFLICT"
      ? String(content.gatewayPriorityConflict)
      : String(content.gatewaySaveFailed);
  } catch {
    // 网络/序列化异常也要复位保存态，避免按钮永久禁用
    return String(content.gatewaySaveFailed);
  }
}

/** 保存动作与状态；成功后回读最新配置。 */
export function useGatewaySave(args: {
  timezone: string;
  selected: readonly RouteDraft[];
  priorityConflict: boolean;
  content: EmailContent;
  setError(value: string | null): void;
  applySettings(data: GatewaySettings): void;
}) {
  const { timezone, selected, priorityConflict, content, setError, applySettings } = args;
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const onSave = async () => {
    if (selected.length === 0) {
      setError(String(content.gatewayNeedRoute));
      return;
    }
    if (priorityConflict) {
      setError(String(content.gatewayPriorityConflict));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const failure = await persistGateway(timezone, selected, content);
      if (failure) {
        setError(failure);
        return;
      }
      setSaved(true);
      const refreshed = await adminGetEmailGateway();
      if (refreshed.ok && refreshed.data) applySettings(refreshed.data);
    } catch {
      // 保存已成功时回读失败仅影响展示；未保存成功则提示并保持按钮可用
      setError(String(content.gatewaySaveFailed));
    } finally {
      setSaving(false);
    }
  };

  return { saving, saved, setSaved, onSave };
}
