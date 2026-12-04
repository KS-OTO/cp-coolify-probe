"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** 消费渠道值 */
export type ChannelValue = "web" | "api";

/** 消费范围表单值 */
export interface ConsumptionScopeValue {
  channels: ChannelValue[];
  /** null=全部角色可见 */
  visibleToRoles: string[] | null;
}

/** 渠道勾选 → 下一状态（至少保留一项，避免清空渠道） */
function nextChannelValue(
  value: ConsumptionScopeValue,
  channel: ChannelValue,
  checked: boolean,
): ConsumptionScopeValue {
  const next = checked ? [...value.channels, channel] : value.channels.filter((c) => c !== channel);
  return { ...value, channels: next.length > 0 ? next : value.channels };
}

/** 角色勾选 → 下一状态（取消最后一个角色 → 回到全部可见 null） */
function nextRoleValue(
  value: ConsumptionScopeValue,
  role: string,
  checked: boolean,
): ConsumptionScopeValue {
  const current = value.visibleToRoles ?? [];
  const next = checked ? [...current, role] : current.filter((r) => r !== role);
  // 勾选或仍有角色 → 指定列表；取消最后一个角色 → 回到全部可见（null）
  const nextRoles: string[] | null = checked || next.length > 0 ? next : null;
  return { ...value, visibleToRoles: nextRoles };
}

/** 消费范围表单 labels（页面字典注入） */
interface ConsumptionScopeLabels {
  channels: string;
  channelWeb: string;
  channelApi: string;
  roles: string;
  allRoles: string;
  roleHint: string;
}

/** 渠道多选块 */
function renderChannels(
  value: ConsumptionScopeValue,
  labels: ConsumptionScopeLabels,
  onChannelChange: (channel: ChannelValue, checked: boolean) => void,
) {
  return (
    <div className="space-y-1.5">
      <Label>{labels.channels}</Label>
      <div className="flex gap-4">
        {(["web", "api"] as const).map((channel) => (
          <label key={channel} className="flex items-center gap-1.5 text-sm">
            <Checkbox
              checked={value.channels.includes(channel)}
              onCheckedChange={(checked) => onChannelChange(channel, checked === true)}
            />
            {channel === "web" ? labels.channelWeb : labels.channelApi}
          </label>
        ))}
      </div>
    </div>
  );
}

/** 可见角色块（全部可见 / 指定角色多选） */
function renderRoles(
  value: ConsumptionScopeValue,
  roleOptions: Array<{ name: string; label: string }>,
  visibleRoleSet: Set<string>,
  labels: ConsumptionScopeLabels,
  onChange: (next: ConsumptionScopeValue) => void,
  onRoleChange: (role: string, checked: boolean) => void,
) {
  return (
    <div className="space-y-1.5">
      <Label>{labels.roles}</Label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={value.visibleToRoles === null}
          onCheckedChange={(checked) =>
            onChange({ ...value, visibleToRoles: checked === true ? null : [] })
          }
        />
        {labels.allRoles}
      </label>
      {value.visibleToRoles !== null && (
        <div className="flex flex-wrap gap-2 pt-1">
          {roleOptions.map((role) => (
            <label key={role.name} className="flex items-center gap-1.5 text-sm">
              <Checkbox
                checked={visibleRoleSet.has(role.name)}
                onCheckedChange={(checked) => onRoleChange(role.name, checked === true)}
              />
              {role.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 消费范围表单块（Banner 与公告共用，§4.1 统一模型）。
 *
 * 用户故事：US-08（消费渠道与角色可见范围配置）。
 *
 * - 渠道多选（web/api，至少一项）
 * - 可见角色：不限制（null）或仅指定角色（MVP 仅内置 admin/user）
 */
export function ConsumptionScopeFields({
  value,
  onChange,
  roleOptions,
  labels,
}: {
  value: ConsumptionScopeValue;
  onChange: (next: ConsumptionScopeValue) => void;
  /** 可选的可见角色（roles.name；MVP 仅内置 admin/user） */
  roleOptions: Array<{ name: string; label: string }>;
  labels: ConsumptionScopeLabels;
}) {
  // 每次渲染构建一次查找表（react-doctor：避免 map 内反复 includes 扫描）
  const visibleRoleSet = new Set(value.visibleToRoles ?? []);

  return (
    <div className="space-y-3">
      {renderChannels(value, labels, (channel, checked) =>
        onChange(nextChannelValue(value, channel, checked)),
      )}
      {renderRoles(value, roleOptions, visibleRoleSet, labels, onChange, (role, checked) =>
        onChange(nextRoleValue(value, role, checked)),
      )}
    </div>
  );
}
