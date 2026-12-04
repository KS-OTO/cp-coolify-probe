import { asRecord } from "@/lib/json";
import { displayText } from "@/lib/text";
/**
 * 审计动作标签解析（P2-16）。
 *
 * 审计动作串由 `normalizeAuditAction` 归一为 `<资源>.<动词>`（例如
 * `user.update`、`device.force-logout`）。本模块把归一后的串翻译成
 * 「资源 · 动词」；资源支持复数回退（`users` → `user`、`banners` → `banner`），
 * 任一环节缺失（含历史 `legacy.*` 与未知新动作）都回退原始动作串，
 * 保证审计信息永不丢失。
 */

/** 词表读取面：结构上等同 intlayer 字典的 `resource` / `verb` 分组。 */
export interface AuditActionLabels {
  /** 资源词表（键为动作串点号前段） */
  readonly resource: unknown;
  /** 动词词表（键为动作串点号后段） */
  readonly verb: unknown;
}

/** 标签分隔符：中英文都以「资源 · 动词」呈现，避免额外字典项。 */
const LABEL_SEPARATOR = " · ";

/**
 * 读取词表分组里的标签文本。
 *
 * intlayer 未命中的 key 返回空串，这里统一按缺失处理。
 */
function readLabel(group: unknown, key: string): string | undefined {
  if (typeof group !== "object" || group === null) return undefined;
  const node = asRecord(group)[key];
  if (node === null || node === undefined) return undefined;
  const text = displayText(node).trim();
  return text.length > 0 ? text : undefined;
}

/** 读取资源标签，先精确匹配再做去处复数 `s` 的回退。 */
function readResourceLabel(labels: AuditActionLabels, resource: string): string | undefined {
  const direct = readLabel(labels.resource, resource);
  if (direct) return direct;
  if (resource.endsWith("s")) return readLabel(labels.resource, resource.slice(0, -1));
  return undefined;
}

/**
 * 解析审计动作展示标签。
 *
 * @param action 归一后的动作串（未知值原样返回）
 * @param labels 动作词表（`admin-audit-action-labels` 字典内容）
 * @returns 「资源 · 动词」标签；解析失败时返回原始 `action`
 */
export function resolveAuditActionLabel(action: string, labels: AuditActionLabels): string {
  const separatorIndex = action.indexOf(".");
  if (separatorIndex <= 0 || separatorIndex === action.length - 1) return action;
  const resourceLabel = readResourceLabel(labels, action.slice(0, separatorIndex));
  const verbLabel = readLabel(labels.verb, action.slice(separatorIndex + 1));
  if (!resourceLabel || !verbLabel) return action;
  return `${resourceLabel}${LABEL_SEPARATOR}${verbLabel}`;
}

/**
 * 构造绑定词表的动作标签函数，供列表列定义与筛选下拉复用。
 */
export function createAuditActionLabeler(labels: AuditActionLabels): (action: string) => string {
  return (action) => resolveAuditActionLabel(action, labels);
}
