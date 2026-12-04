/// <reference lib="dom" />

/**
 * A13 展示层测试：身份卡 / 概览 / 策略 / 设备 / 活动 / 遗留 六块。
 *
 * 断言的是「数据正确落到界面」与「危险动作的可用性门闸」，
 * 不校验样式类名。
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

import { createRoot, type Root } from "react-dom/client";

import {
  ActivityTab,
  type AccountActivity,
  type AccountConsent,
  type DetailContent,
  IdentityCard,
  LegacyTab,
  OverviewTab,
  PolicyTab,
  QuotaPlaceholder,
} from "./account-detail-sections";

/** 字典桩：断言「哪个键被渲染」 */
const content = new Proxy({} as DetailContent, {
  get: (_target, key: string) => ({ value: key }),
});

/** 格式化器桩：ISO 串直接回落为日期部分 */
const format = {
  formatDate: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
  formatNumber: (value: number) => String(value),
  formatRelativeTime: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
} as unknown as Parameters<typeof IdentityCard>[0]["format"];

const DETAIL = {
  account: {
    accountId: "acc_demo01",
    displayName: null,
    emailMasked: "a***@example.com",
    locale: "zh-CN",
    timezone: "Asia/Shanghai",
    idpIssuer: "https://auth.example.com",
    casdoorSubSuffix: "ea2543",
    lastAuthAt: "2026-11-20T02:00:00.000Z",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-11-20T02:00:00.000Z",
  },
  devices: { active: 2, total: 3 },
  policy: {
    policyId: "pol_demo01",
    name: "主策略",
    status: "active",
    policyRevision: 7,
    entriesRevision: 5,
    networkPolicyRevision: 2,
    mergeSpecVersion: "1",
    updatedAt: "2026-11-20T02:00:00.000Z",
  },
  consent: { granted: 2, revoked: 1 },
  counts: { notificationUnread: 2, feedbackOpen: 1, diagnostics: 1 },
  legacyUserId: null,
} as unknown as AccountDetail;

const ACTIVITY = {
  notifications: [
    {
      notificationId: "ntf_1",
      type: "policy-conflict",
      title: "策略冲突",
      body: null,
      read: false,
      createdAt: "2026-11-20T01:00:00.000Z",
    },
  ],
  feedback: [
    {
      feedbackId: "fb_1",
      category: "bug",
      status: "received",
      summary: "首页闪烁",
      createdAt: "2026-11-19T01:00:00.000Z",
    },
  ],
} as unknown as AccountActivity;

const CONSENTS = [
  {
    deviceId: "dev_demo01",
    state: "granted",
    consentEpoch: 3,
    consentVersion: "2026-09",
    policyVersion: "1.2",
    revokedAt: null,
    consentedAt: "2026-11-10T00:00:00.000Z",
    updatedAt: "2026-11-10T00:00:00.000Z",
  },
  {
    deviceId: "dev_demo03",
    state: "revoked",
    consentEpoch: 1,
    consentVersion: "2026-09",
    policyVersion: "1.2",
    revokedAt: "2026-11-11T00:00:00.000Z",
    consentedAt: null,
    updatedAt: "2026-11-11T00:00:00.000Z",
  },
] as unknown as AccountConsent[];

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** 渲染并返回容器 */
function render(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

describe("A13 展示层", () => {
  it("身份卡展示脱敏邮箱与 sub 后缀，未命名回落 unnamed，无 v1 关联时显式标注", () => {
    const view = render(
      <IdentityCard
        account={DETAIL.account}
        legacyUserId={null}
        locale="en"
        content={content}
        format={format}
        onCopy={() => {}}
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("a***@example.com");
    expect(text).toContain("ea2543");
    expect(text).toContain("unnamed");
    expect(text).toContain("noStaffLink");
  });

  it("身份卡复制按钮回传 accountId，v1 关联时给出用户详情链接", () => {
    let copied = "";
    const view = render(
      <IdentityCard
        account={DETAIL.account}
        legacyUserId="usr_legacy"
        locale="en"
        content={content}
        format={format}
        onCopy={(value) => {
          copied = value;
        }}
      />,
    );
    const link = view.querySelector("a[href='/en/admin/users/usr_legacy']");
    expect(link).not.toBeNull();
    const button = view.querySelector(`button[aria-label="copy"]`);
    act(() => (button as HTMLButtonElement).click());
    expect(copied).toBe("acc_demo01");
  });

  it("概览展示设备/同意/未读三个计数与三版本号", () => {
    const view = render(
      <OverviewTab detail={DETAIL} content={content} format={format} onOpenPolicy={() => {}} onGoDevices={() => {}} />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("r7");
    expect(text).toContain("e5");
    expect(text).toContain("n2");
    expect(text).toContain("mDevices");
    expect(text).toContain("mConsent");
  });

  it("身份卡无 sub 后缀时不渲染 subSuffixHint", () => {
    const view = render(
      <IdentityCard
        account={{ ...DETAIL.account, casdoorSubSuffix: null }}
        legacyUserId={null}
        locale="en"
        content={content}
        format={format}
        onCopy={() => {}}
      />,
    );
    expect(view.textContent).not.toContain("subSuffixHint");
  });

  it("概览无策略集时展示 policyNone 摘要并隐藏策略入口", () => {
    const opened: string[] = [];
    const view = render(
      <OverviewTab
        detail={{ ...DETAIL, policy: null } as unknown as AccountDetail}
        content={content}
        format={format}
        onOpenPolicy={(policyId) => opened.push(policyId)}
        onGoDevices={() => {}}
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("policyNone");
    expect(text).toContain("policyNoneHint");
    expect(view.textContent).not.toContain("openPolicy");
    expect(opened).toHaveLength(0);
  });

  it("概览的策略入口与设备入口各自回调", () => {
    let opened = "";
    let wentDevices = 0;
    const view = render(
      <OverviewTab
        detail={DETAIL}
        content={content}
        format={format}
        onOpenPolicy={(policyId) => {
          opened = policyId;
        }}
        onGoDevices={() => {
          wentDevices += 1;
        }}
      />,
    );

    const buttons = Array.from(view.querySelectorAll("button"));
    const devicesButton = buttons.find((button) => button.textContent === "goDevices");
    const policyButton = buttons.find((button) => button.textContent?.startsWith("openPolicy"));
    expect(devicesButton).not.toBeUndefined();
    expect(policyButton).not.toBeUndefined();

    act(() => devicesButton?.click());
    act(() => policyButton?.click());
    expect(wentDevices).toBe(1);
    expect(opened).toBe("pol_demo01");
  });

  it("策略 tab 展示版本号与状态，入口按钮回传 policyId", () => {
    let opened = "";
    const view = render(
      <PolicyTab
        policy={DETAIL.policy}
        content={content}
        format={format}
        onOpenPolicy={(policyId) => {
          opened = policyId;
        }}
      />,
    );
    const body = view.textContent ?? "";
    expect(body).toContain("主策略");
    expect(body).toContain("pol_demo01");
    expect(body).toContain("policyActive");
    expect(body).toContain("fPolicyRevision");
    expect(body).toContain("fMergeSpec");
    expect(body).toContain("2026-11-20");

    act(() => view.querySelector("button")?.click());
    expect(opened).toBe("pol_demo01");
  });

  it("策略 tab 的归档态展示 archived 徽标", () => {
    const view = render(
      <PolicyTab
        policy={{ ...DETAIL.policy, status: "archived" } as unknown as AccountDetail["policy"]}
        content={content}
        format={format}
        onOpenPolicy={() => {}}
      />,
    );
    expect(view.textContent).toContain("policyArchived");
    expect(view.textContent).not.toContain("policyActive");
  });

  it("策略 tab 在无策略集时给出提示，不做空渲染", () => {
    const view = render(<PolicyTab policy={null} content={content} format={format} onOpenPolicy={() => {}} />);
    expect(view.textContent).toBe("policyNoneHint");
  });

  it("活动 tab 区分已读/未读并渲染同意状态", () => {
    const view = render(<ActivityTab activity={ACTIVITY} consents={CONSENTS} content={content} format={format} />);
    const text = view.textContent ?? "";
    expect(text).toContain("unread");
    expect(text).toContain("cColConsentedAt");
    expect(text).toContain("cColRevokedAt");
    expect(text).toContain("consentRevoked");
    expect(text).toContain("2026-11-11");
  });

  it("遗留 tab 无 v1 关联时给出空提示，有则给出 userId 与文件列表", () => {
    const common = {
      ruleFiles: [],
      nextCursor: null,
      busy: false,
      content,
      format,
      onLoadMore: () => {},
    };
    const empty = render(<LegacyTab {...common} account={DETAIL.account} legacyUserId={null} />);
    expect(empty.textContent).toContain("legacyNone");
    expect(empty.textContent).toContain("legacyFilesNoBridge");

    const linked = render(
      <LegacyTab
        {...common}
        account={DETAIL.account}
        legacyUserId="usr_legacy"
        ruleFiles={[
          {
            id: "rf_1",
            name: "rules.jsonl",
            sizeBytes: 1024,
            lineCount: 5,
            version: 2,
            lastDeviceId: null,
            createdAt: "2026-11-01T00:00:00.000Z",
            updatedAt: "2026-11-02T00:00:00.000Z",
          },
        ]}
      />,
    );
    expect(linked.textContent).toContain("usr_legacy");
    expect(linked.textContent).toContain("rules.jsonl");
    expect(linked.textContent).toContain("v2");
  });

  it("额度占位说明未启用，不伪装成可用开关", () => {
    const view = render(<QuotaPlaceholder content={content} />);
    expect(view.textContent).toContain("quotaTitle");
    expect(view.querySelector("button")?.disabled).toBe(true);
  });
});
