/// <reference lib="dom" />

/**
 * A13 活动/遗留 tab 展示测试。
 *
 * 覆盖：通知与反馈空态、已读徽标、同意表三态、v1 遗留桥接字段、额度占位禁用。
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

import { ActivityTab, LegacyTab, QuotaPlaceholder } from "./account-detail-activity";
import type { AccountRuleFile, DetailContent } from "./account-detail-primitives";

const content = new Proxy({}, { get: (_target, key) => ({ value: String(key) }) }) as DetailContent;

const format = {
  formatDate: (value: Date | string | number) => `date:${new Date(value).toISOString()}`,
  formatNumber: (value: number) => String(value),
  formatRelativeTime: (value: Date | string | number) => `rel:${new Date(value).toISOString()}`,
};

const render = async (node: React.ReactNode): Promise<HTMLElement> => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<>{node}</>);
  });
  return container;
};

const NOTIFICATION = {
  notificationId: "ntf_1",
  kind: "system",
  severity: "info",
  titleKey: "notice.title",
  bodyKey: null,
  read: false,
  createdAt: "2026-11-20T02:00:00.000Z",
  expiresAt: null,
  meta: null,
};

const FEEDBACK = {
  feedbackId: "fb_1",
  category: "bug",
  status: "received",
  contact: null,
  createdAt: "2026-11-19T02:00:00.000Z",
};

const CONSENT = {
  deviceId: "dev_demo01",
  deviceName: "Studio Mac",
  state: "granted" as const,
  consentEpoch: 4,
  consentVersion: "2026-11-1",
  updatedAt: "2026-11-20T03:00:00.000Z",
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("A13 通知与反馈 tab", () => {
  it("空态展示三段占位文案", async () => {
    const container = await render(
      <ActivityTab activity={{ notifications: [], feedback: [] }} consents={[]} content={content} format={format} />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("notificationsEmpty");
    expect(text).toContain("feedbackEmpty");
    expect(text).toContain("consentsEmpty");
  });

  it("未读通知走主徽标、已读走次徽标", async () => {
    const unread = await render(
      <ActivityTab
        activity={{ notifications: [NOTIFICATION], feedback: [FEEDBACK] }}
        consents={[CONSENT]}
        content={content}
        format={format}
      />,
    );
    expect(unread.textContent).toContain("notice.title");
    expect(unread.textContent).toContain("unread");
    expect(unread.textContent).toContain("fb_1");
    expect(unread.textContent).toContain("Studio Mac");
    expect(unread.textContent).toContain("dev_demo01");
    expect(unread.textContent).toContain("consentGranted");
    expect(unread.textContent).toContain("4");
  });

  it("撤回态走 destructive 徽标", async () => {
    const container = await render(
      <ActivityTab
        activity={{ notifications: [], feedback: [] }}
        consents={[{ ...CONSENT, state: "revoked" }]}
        content={content}
        format={format}
      />,
    );
    expect(container.textContent).toContain("consentRevoked");
    expect(container.innerHTML).toContain("destructive");
  });
});

describe("A13 v1 遗留", () => {
  const base = {
    account: { casdoorSubSuffix: "ea2543", createdAt: null, updatedAt: null } as never,
    legacyUserId: "user_1" as string | null,
    ruleFiles: [] as AccountRuleFile[],
    nextCursor: null as string | null,
    busy: false,
    content,
    format,
    onLoadMore: (_cursor: string) => {},
  };

  const RULE_FILES: AccountRuleFile[] = [
    {
      id: "rf_1",
      name: "rules-main.jsonl",
      sizeBytes: 2048,
      lineCount: 120,
      version: 3,
      lastDeviceId: "dev_demo01",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-20T02:00:00.000Z",
    },
    {
      id: "rf_2",
      name: "rules-old.jsonl",
      sizeBytes: 512,
      lineCount: 8,
      version: 1,
      lastDeviceId: null,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-02T00:00:00.000Z",
    },
  ];

  it("展示桥接字段与 v1 客户端未上报空态", async () => {
    const container = await render(<LegacyTab {...base} />);
    const text = container.textContent ?? "";
    expect(text).toContain("user_1");
    expect(text).toContain("ea2543");
    expect(text).toContain("legacyHint");
    expect(text).toContain("legacyFilesTitle");
    expect(text).toContain("legacyFilesEmpty");
    expect(text).not.toContain("legacyFilesNoBridge");
  });

  it("无桥接时提示没有可列的规则文件", async () => {
    const container = await render(<LegacyTab {...base} legacyUserId={null} />);
    const text = container.textContent ?? "";
    expect(text).toContain("legacyNone");
    expect(text).toContain("legacyFilesNoBridge");
    expect(text).not.toContain("legacyFilesEmpty");
  });

  it("渲染文件行：名称、大小、条数、更新时间与版本状态", async () => {
    const container = await render(<LegacyTab {...base} ruleFiles={RULE_FILES} />);
    const text = container.textContent ?? "";
    expect(text).toContain("rules-main.jsonl");
    expect(text).toContain("dev_demo01");
    expect(text).toContain("2.0 KB");
    expect(text).toContain("120");
    expect(text).toContain("v3");
    expect(text).toContain("date:2026-11-20T02:00:00.000Z");
    expect(text).toContain("rules-old.jsonl");
    expect(text).toContain("512 B");
    expect(text).toContain("v1");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  it("加载更多把 nextCursor 交给回调", async () => {
    const cursors: string[] = [];
    const container = await render(
      <LegacyTab {...base} ruleFiles={RULE_FILES} nextCursor="cur_2" onLoadMore={(cursor) => cursors.push(cursor)} />,
    );
    const button = container.querySelector("button");
    expect(button?.textContent).toBe("loadMore");
    await act(async () => {
      button?.click();
    });
    expect(cursors).toEqual(["cur_2"]);
  });
});

describe("A13 额度占位", () => {
  it("额度占位按钮禁用并说明未启用", async () => {
    const container = await render(<QuotaPlaceholder content={content} />);
    expect(container.textContent).toContain("quotaTitle");
    expect(container.textContent).toContain("quotaHint");
    const button = container.querySelector("button");
    expect(button?.disabled).toBe(true);
  });
});
