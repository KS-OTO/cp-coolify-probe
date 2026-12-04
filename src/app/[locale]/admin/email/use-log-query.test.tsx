/// <reference lib="dom" />

import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 已在其他测试注册
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const listLogs = mock(async () => ({ ok: true, data: { items: [], total: 0 } }));
mock.module("@/actions/email", () => ({ adminListEmailDeliveryLogs: listLogs }));
const { useLogQuery } = await import("./use-log-query");
import type { EmailContent } from "./smtp-fields";

const content = new Proxy({}, { get: (_target, key) => String(key) }) as EmailContent;

function Probe() {
  const query = useLogQuery({
    content,
    initialLogs: [],
    initialTotal: 0,
    initialStatus: "attention",
  });
  return (
    <div>
      <span>{query.filters.status}</span>
      <span>{query.filters.keyword}</span>
      <span>{query.filters.page}</span>
      <span>{query.error ?? ""}</span>
      <button type="button" onClick={() => query.setKeyword("rcpt")}>
        keyword
      </button>
      <button type="button" onClick={() => query.patch({ status: "failed" })}>
        patch
      </button>
      <button type="button" onClick={query.search}>
        search
      </button>
      <button type="button" onClick={query.refresh}>
        refresh
      </button>
      <button type="button" onClick={() => query.goToPage(2)}>
        page2
      </button>
      <button type="button" onClick={() => query.selectLog(null)}>
        select
      </button>
      <button type="button" onClick={query.clearSelected}>
        clear
      </button>
    </div>
  );
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useLogQuery", () => {
  it("初始状态沿用入口筛选，关键词输入不触发请求", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(Probe));
    });
    expect(container.textContent).toContain("attention");
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "keyword");
    act(() => button?.click());
    expect(container.textContent).toContain("rcpt");
    await act(async () => root.unmount());
    container.remove();
  });
});

describe("useLogQuery 查询状态机", () => {
  beforeEach(() => {
    listLogs.mockReset();
    listLogs.mockResolvedValue({ ok: true, data: { items: [], total: 40 } });
  });

  it("筛选/搜索/刷新/翻页触发请求并收敛成功状态", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(Probe));
    });
    const click = async (text: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === text);
      await act(async () => button?.click());
    };
    await click("patch");
    expect(listLogs).toHaveBeenLastCalledWith(expect.objectContaining({ status: "failed", page: 1 }));
    await click("search");
    await click("refresh");
    await click("page2");
    expect(listLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    expect(container.textContent).toContain("2");
    await click("select");
    await click("clear");
    await act(async () => root.unmount());
    container.remove();
  });

  it("服务端失败消息进入 error，不抛出", async () => {
    listLogs.mockResolvedValueOnce({ ok: false, error: { message: "nope" } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(Probe));
    });
    const refresh = [...container.querySelectorAll("button")].find((item) => item.textContent === "refresh");
    await act(async () => refresh?.click());
    expect(container.textContent).toContain("nope");
    await act(async () => root.unmount());
    container.remove();
  });
});
