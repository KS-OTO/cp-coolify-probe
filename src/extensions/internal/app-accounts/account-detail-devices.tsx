/**
 * A13「设备成员」tab：筛选条 + 设备表 + 心跳离线判定。
 *
 * 设备的取数/筛选/游标状态集中在 `useAccountDevices`（容器只负责写动作），
 * 这样筛选变化只重取设备，不会连带重刷账号/同意/活动四个请求。
 */
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Copy } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { client } from "@/lib/api/client";

import {
  DeviceFilterBar,
  deviceFiltersFromParams,
  withDeviceFilters,
  type DeviceFilterState,
} from "./account-detail-device-filters";
import { readErrorCode } from "./account-detail-helpers";
import {
  stamp,
  text,
  type AccountDevice,
  type DetailContent,
  type Formatter,
} from "./account-detail-primitives";

export {
  EMPTY_DEVICE_FILTERS,
  deviceFiltersFromParams,
  withDeviceFilters,
} from "./account-detail-device-filters";

/** 一天毫秒数（心跳离线阈值） */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 设备 ID 展示长度（超出截断，完整值走复制） */
const DEVICE_ID_HEAD = 12;

/** 每页条数（契约上限 50） */
const PAGE_SIZE = 20;

/** 筛选条件 → `listDevices` 入参（空串与 `all` 不下发） */
export function toDeviceListInput(
  accountId: string,
  filters: DeviceFilterState,
  cursor?: string,
): {
  accountId: string;
  limit: number;
  q?: string;
  deviceId?: string;
  platform?: string;
  status?: "active" | "suspended" | "removed";
  role?: "master" | "member";
  cursor?: string;
} {
  const q = filters.q.trim();
  const deviceId = filters.deviceId.trim();
  const platform = filters.platform.trim();
  return {
    accountId,
    limit: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(deviceId ? { deviceId } : {}),
    ...(platform ? { platform } : {}),
    ...(filters.status === "all" ? {} : { status: filters.status }),
    ...(filters.role === "all" ? {} : { role: filters.role }),
    ...(cursor ? { cursor } : {}),
  };
}

/** 设备 ID 展示：前 12 位 + 省略号（短 ID 原样） */
export function shortDeviceId(deviceId: string): string {
  return deviceId.length > DEVICE_ID_HEAD ? `${deviceId.slice(0, DEVICE_ID_HEAD)}…` : deviceId;
}

/** 心跳列文案：超过 24h 记为「离线 · N 天」，否则相对时间 */
export function heartbeatLabel(
  device: AccountDevice,
  format: Formatter,
  content: DetailContent,
): { text: string; title: string | undefined } {
  const at = device.lastHeartbeatAt ?? device.lastSeenAt;
  if (!at) return { text: text(content.neverSeen), title: undefined };
  const date = new Date(at);
  const diff = Date.now() - date.getTime();
  const absolute = stamp(at, format, text(content.neverSeen));
  if (diff > DAY_MS) {
    const days = Math.floor(diff / DAY_MS);
    return {
      text: `${text(content.offline)} · ${String(days)}${text(content.daysUnit)}`,
      title: absolute,
    };
  }
  if (diff >= 0) return { text: format.formatRelativeTime(date), title: absolute };
  return { text: absolute, title: undefined };
}

/** 设备成员列表状态（取数 / 筛选 / 游标 / 局部刷新） */
export interface AccountDevicesApi {
  /** 当前已加载设备 */
  devices: AccountDevice[];
  /** 下一页游标 */
  nextCursor: string | null;
  /** 取数中 */
  busy: boolean;
  /** 最近一次错误码 */
  errorCode: string | null;
  /** 当前筛选 */
  filters: DeviceFilterState;
  /** 应用筛选（重取首页） */
  applyFilters: (next: DeviceFilterState) => void;
  /** 加载下一页 */
  loadMore: () => void;
  /** 重取当前筛选首页 */
  reload: () => void;
  /** 本地移除一行（解绑成功） */
  remove: (deviceId: string) => void;
}

/** 取一页设备（首屏与翻页共用） */
function fetchDevicePage(
  accountId: string,
  filters: DeviceFilterState,
  cursor?: string,
): Promise<{ items: AccountDevice[]; nextCursor: string | null }> {
  return client.appAccountsAdmin.listDevices(toDeviceListInput(accountId, filters, cursor));
}

/** 账号设备的取数与筛选状态机 */
export function useAccountDevices(accountId: string): AccountDevicesApi {
  const params = useSearchParams();
  const router = useRouter();
  const [filters, setFilters] = useState<DeviceFilterState>(() => deviceFiltersFromParams(params));
  const [devices, setDevices] = useState<AccountDevice[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const refresh = useCallback(
    async (isCancelled: () => boolean) => {
      setBusy(true);
      try {
        const page = await fetchDevicePage(accountId, filters);
        if (isCancelled()) return;
        setDevices(page.items);
        setNextCursor(page.nextCursor);
        setErrorCode(null);
      } catch (e) {
        if (!isCancelled()) setErrorCode(readErrorCode(e));
      } finally {
        setBusy(false);
      }
    },
    [accountId, filters],
  );

  useEffect(() => {
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- 筛选/账号变化即进入取数态
    void refresh(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  function loadMore(): void {
    if (!nextCursor) return;
    void (async () => {
      setBusy(true);
      try {
        const page = await fetchDevicePage(accountId, filters, nextCursor);
        setDevices((prev) => [...prev, ...page.items]);
        setNextCursor(page.nextCursor);
      } catch (e) {
        setErrorCode(readErrorCode(e));
      } finally {
        setBusy(false);
      }
    })();
  }
  function remove(deviceId: string): void {
    setDevices((prev) => prev.filter((item) => item.deviceId !== deviceId));
  }

  return {
    devices,
    nextCursor,
    busy,
    errorCode,
    filters,
    applyFilters: (next: DeviceFilterState) => {
      setFilters(next);
      router.replace(`?${withDeviceFilters(params, next)}`, { scroll: false });
    },
    loadMore,
    reload: () => void refresh(() => false),
    remove,
  };
}

/** 设备状态徽标 */
function StatusBadge({
  status,
  content,
}: {
  status: AccountDevice["status"];
  content: DetailContent;
}): React.ReactNode {
  if (status === "active") return <Badge variant="outline">{text(content.statusActive)}</Badge>;
  if (status === "suspended")
    return <Badge variant="secondary">{text(content.statusSuspended)}</Badge>;
  return <Badge variant="destructive">{text(content.statusRemoved)}</Badge>;
}

/** 入组方式文案（`null` 为历史数据缺口） */
function joinedLabel(joinedVia: AccountDevice["joinedVia"], content: DetailContent): string {
  if (joinedVia === null) return "—";
  if (joinedVia === "claim") return text(content.viaClaim);
  if (joinedVia === "invite") return text(content.viaInvite);
  return text(content.viaRegister);
}

/** 设备名列：名称 + 截断 ID + 复制按钮 */
function DeviceNameCell({
  device,
  content,
  onCopy,
}: {
  device: AccountDevice;
  content: DetailContent;
  onCopy: (value: string) => void;
}): React.ReactNode {
  return (
    <TableCell>
      <div className="space-y-0.5">
        <p className="text-sm">{device.name}</p>
        <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
          <span title={device.deviceId}>{shortDeviceId(device.deviceId)}</span>
          <button
            type="button"
            className="hover:text-foreground"
            aria-label={text(content.copyDeviceId)}
            title={text(content.copyDeviceId)}
            onClick={() => onCopy(device.deviceId)}
          >
            <Copy className="size-3" aria-hidden="true" />
          </button>
        </span>
      </div>
    </TableCell>
  );
}

/** 处置列：强制下线 + 解绑（主控设备与已移除设备禁解绑） */
function DeviceActionsCell({
  device,
  content,
  onUnbind,
  onForceLogout,
}: {
  device: AccountDevice;
  content: DetailContent;
  onUnbind: (device: AccountDevice) => void;
  onForceLogout: (device: AccountDevice) => void;
}): React.ReactNode {
  const isMaster = device.role === "master";
  return (
    <TableCell className="text-right">
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onForceLogout(device)}
          disabled={device.status === "removed"}
        >
          {text(content.actionForceLogout)}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive"
          onClick={() => onUnbind(device)}
          disabled={isMaster || device.status === "removed"}
          title={isMaster ? text(content.unbindMasterHint) : undefined}
        >
          {text(content.actionUnbind)}
        </Button>
      </div>
    </TableCell>
  );
}

/** 设备行（角色 / 状态 / 平台版本 / 心跳 / 入组方式 / 处置按钮） */
function DeviceRow({
  device,
  content,
  format,
  onCopy,
  onUnbind,
  onForceLogout,
}: {
  device: AccountDevice;
  content: DetailContent;
  format: Formatter;
  onCopy: (value: string) => void;
  onUnbind: (device: AccountDevice) => void;
  onForceLogout: (device: AccountDevice) => void;
}): React.ReactNode {
  const isMaster = device.role === "master";
  const heartbeat = heartbeatLabel(device, format, content);
  return (
    <TableRow>
      <DeviceNameCell device={device} content={content} onCopy={onCopy} />
      <TableCell>
        <Badge variant={isMaster ? "default" : "secondary"}>
          {isMaster ? text(content.roleMaster) : text(content.roleMember)}
        </Badge>
      </TableCell>
      <TableCell>
        <StatusBadge status={device.status} content={content} />
      </TableCell>
      <TableCell className="text-xs text-muted-foreground">
        {device.platform}
        {device.appVersion ? ` · ${device.appVersion}` : ""}
        {device.deviceModel ? ` · ${device.deviceModel}` : ""}
        {device.deviceType ? ` · ${device.deviceType}` : ""}
      </TableCell>
      <TableCell className="text-xs" title={heartbeat.title}>
        {heartbeat.text}
      </TableCell>
      <TableCell className="text-xs text-muted-foreground">
        {joinedLabel(device.joinedVia, content)}
      </TableCell>
      <DeviceActionsCell
        device={device}
        content={content}
        onUnbind={onUnbind}
        onForceLogout={onForceLogout}
      />
    </TableRow>
  );
}

/** 设备成员 tab（筛选条 + 表格 + 加载更多） */
export function DevicesTab({
  devicesApi,
  content,
  format,
  onCopy,
  onUnbind,
  onForceLogout,
}: {
  devicesApi: AccountDevicesApi;
  content: DetailContent;
  format: Formatter;
  onCopy: (value: string) => void;
  onUnbind: (device: AccountDevice) => void;
  onForceLogout: (device: AccountDevice) => void;
}): React.ReactNode {
  const { devices, nextCursor, busy, errorCode, filters, applyFilters, loadMore, reload } =
    devicesApi;
  return (
    <div className="space-y-3">
      <DeviceFilterBar filters={filters} busy={busy} content={content} onApply={applyFilters} />
      {errorCode ? (
        <div className="flex items-center gap-2 text-sm text-destructive" role="alert">
          <span>{text(content.devicesError)}</span>
          <Button variant="outline" size="sm" onClick={reload}>
            {text(content.retry)}
          </Button>
        </div>
      ) : null}
      {devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">{text(content.devicesEmpty)}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{text(content.dColName)}</TableHead>
              <TableHead>{text(content.dColRole)}</TableHead>
              <TableHead>{text(content.dColStatus)}</TableHead>
              <TableHead>{text(content.dColApp)}</TableHead>
              <TableHead>{text(content.dColLastSeen)}</TableHead>
              <TableHead>{text(content.dColJoined)}</TableHead>
              <TableHead className="text-right">{text(content.dColActions)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {devices.map((device) => (
              <DeviceRow
                key={device.deviceId}
                device={device}
                content={content}
                format={format}
                onCopy={onCopy}
                onUnbind={onUnbind}
                onForceLogout={onForceLogout}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {nextCursor ? (
        <div className="flex justify-center">
          <Button variant="outline" disabled={busy} onClick={loadMore}>
            {text(content.loadMore)}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
