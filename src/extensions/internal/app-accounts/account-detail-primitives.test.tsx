/// <reference lib="dom" />

/**
 * A13 共用零件测试：取值回退、时间占位、键值行与指标卡渲染。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Field, Metric, stamp, text } from "./account-detail-primitives";
import type { Formatter } from "./account-detail-primitives";

const format: Formatter = {
  formatDate: (value: Date | string | number) => `date:${new Date(value).toISOString()}`,
  formatNumber: (value: number) => String(value),
  formatRelativeTime: (value: Date | string | number) => `rel:${new Date(value).toISOString()}`,
};

const render = async (node: React.ReactNode): Promise<{ text: string; html: string }> => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<>{node}</>);
  });
  const out = { text: container.textContent ?? "", html: container.innerHTML };
  await act(async () => root.unmount());
  container.remove();
  return out;
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("A13 共用零件", () => {
  it("取值缺键回退空串", () => {
    expect(text({ value: "标题" })).toBe("标题");
    expect(text(undefined)).toBe("");
  });

  it("时间展示空值走占位、非空按格式化器", () => {
    expect(stamp(null, format, "—")).toBe("—");
    expect(stamp("2026-10-01T00:00:00.000Z", format, "—")).toBe("date:2026-10-01T00:00:00.000Z");
  });

  it("键值行渲染 label 与内容", async () => {
    const cell = await render(
      <dl>
        <Field label="账号 ID">
          <span>acc_demo01</span>
        </Field>
      </dl>,
    );
    expect(cell.text).toContain("账号 ID");
    expect(cell.text).toContain("acc_demo01");
    expect(cell.html).toContain("<dt");
    expect(cell.html).toContain("<dd");
  });

  it("指标卡渲染数值与提示，warning 语气带 text-warning", async () => {
    const cell = await render(<Metric label="未读通知" value="3" hint="近 30 天" tone="warning" />);
    expect(cell.text).toContain("未读通知");
    expect(cell.text).toContain("3");
    expect(cell.text).toContain("近 30 天");
    expect(cell.html).toContain("text-warning");
  });
});
