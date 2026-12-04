import React from "react";

/** 被桩住的 Select props（测试直接调用 onValueChange 驱动）。 */
export const selectProps: Record<string, unknown>[] = [];

const stub =
  (slot: string) =>
  ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);

/**
 * 生成 shadcn Select 的 mock.module 返回值。
 *
 * @returns Select 桩模块
 */
export function createSelectMock() {
  return {
    Select: (props: Record<string, unknown>) => {
      selectProps.push(props);
      const rest = { ...props };
      delete rest.onValueChange;
      delete rest.value;
      return stub("select")(rest);
    },
    SelectTrigger: stub("select-trigger"),
    SelectValue: stub("select-value"),
    SelectContent: stub("select-content"),
    SelectItem: stub("select-item"),
  };
}
