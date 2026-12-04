/// <reference lib="dom" />

import { createElement } from "react";

/**
 * 向导文案钩子：校验消息必须是原始字符串（Intlayer 节点是 String 对象，
 * 直接传给 zod 会被当成对象而忽略），并返回四步标题。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { renderElement } from "./test-utils";
import { useWizardCopy } from "./use-wizard-messages";

/** 探针：把钩子输出投影到 DOM 属性，便于断言 */
function Probe() {
  const { messages, stepTitles } = useWizardCopy();
  return createElement("div", {
    "data-types": Object.values(messages)
      .map((value) => typeof value)
      .join(","),
    "data-titles": String(stepTitles.length),
    "data-provider-id": messages.providerIdRequired,
  });
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useWizardCopy", () => {
  it("校验消息为原始字符串，标题为 4 步", () => {
    const view = renderElement(createElement(Probe));
    const probe = view.container.firstElementChild;
    expect(probe?.getAttribute("data-types")).toBe(Array.from({ length: 9 }, () => "string").join(","));
    expect(probe?.getAttribute("data-titles")).toBe("4");
    expect(probe?.getAttribute("data-provider-id")).toBe("请填写 Provider ID");
    view.unmount();
  });
});
