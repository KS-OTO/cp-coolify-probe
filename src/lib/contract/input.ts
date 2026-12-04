/**
 * Server Action 入参边界收窄（issue #210）。
 *
 * @remarks
 * 薄壳 action 的入参在 UI 侧是 `unknown`；真正的形状/权限/业务校验由
 * `serverClient` 对应的 oRPC procedure（contract schema + middleware）完成。
 * 此函数只承担 action 边界的一次性收窄，避免每个 action 散落 `as`。
 */

/**
 * 将 action 入参收窄为契约类型。
 *
 * @param input - UI 传入的未知形状入参
 * @returns 契约类型；运行期校验由 procedure 负责
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- action 边界唯一收窄入口
export function contractInput<T>(input: unknown): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- action 薄壳边界；contract schema 在 procedure 中校验
  return input as T;
}
