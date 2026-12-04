/**
 * JSON 结构收窄（issue #210：typescript/no-unsafe-type-assertion）。
 *
 * @remarks
 * OpenAPI 文档、脚本 JSON 与插件返回值都是 `unknown`；此模块用运行期
 * 结构检查生成纯对象/数组视图，避免调用点散落 `as`。
 */

/** 纯 JSON 对象视图 */
export type JsonObject = Record<string, unknown>;

/**
 * 将未知值收窄为纯对象（数组、null、原始值返回 null）。
 *
 * @param value - 原始值
 * @returns 对象视图；非纯对象返回 null
 */
export function jsonObject(value: unknown): JsonObject | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 已通过 typeof/Array.isArray 守卫；保留原对象引用，调用点可能原地修改 spec/媒体对象
  return value as JsonObject;
}

/**
 * 将未知值收窄为纯对象；非对象返回空对象。
 *
 * @param value - 原始值
 * @returns 对象视图；非纯对象返回空对象
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- 泛型用于调用点声明已知结构，运行期由 jsonObject 守卫
export function asRecord<T extends JsonObject = JsonObject>(value: unknown): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 已通过 jsonObject 结构守卫；泛型仅用于已知对象形状
  return (jsonObject(value) ?? {}) as T;
}

/**
 * 将未知值收窄为数组。
 *
 * @param value - 原始值
 * @returns 数组视图；非数组返回 null
 */
export function jsonArray(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null;
  const result: unknown[] = [];
  for (const item of value) result.push(item);
  return result;
}

/**
 * 读取对象字段（对象不存在时返回 undefined）。
 *
 * @param value - 原始值
 * @param key - 字段名
 * @returns 字段值
 */
export function jsonField(value: unknown, key: string): unknown {
  return jsonObject(value)?.[key];
}
