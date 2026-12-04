import React from "react";

import { describe, expect, it, mock } from "bun:test";

import { makeAttempt, registerDomCleanup, renderIntoBody } from "./test-utils";

registerDomCleanup();

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (date: Date) => date.toISOString() }),
}));

const adminGetEmailDeliveryTimeline = mock(async () => ({
  ok: true,
  data: [
    makeAttempt("l1", "Aliyun", {
      status: "failed",
      errorCode: "SMTP_CONNECT_FAILED",
      durationMs: 120,
    }),
    makeAttempt("l2", "Tencent", { priority: 2, createdAt: "2026-12-03T10:00:01.000Z" }),
  ],
}));
mock.module("@/actions/email", () => ({ adminGetEmailDeliveryTimeline }));

const { DeliveryTimeline } = await import("./delivery-timeline");

const content = new Proxy(
  {},
  { get: (_target, key) => String(key) },
) as unknown as import("./smtp-fields").EmailContent;

const log = {
  id: "log-1",
  source: "better_auth",
  sourceId: "event-1",
} as unknown as import("./log-panel-utils").LogRow;

function renderTimeline() {
  return renderIntoBody(React.createElement(DeliveryTimeline, { content, log }));
}

describe("DeliveryTimeline", () => {
  it("按来源 ID 拉取并展示多账号接力", async () => {
    const { container, unmount } = await renderTimeline();
    expect(adminGetEmailDeliveryTimeline).toHaveBeenCalledWith({
      source: "better_auth",
      sourceId: "event-1",
    });
    expect(container.textContent).toContain("Aliyun");
    expect(container.textContent).toContain("Tencent");
    expect(container.textContent).toContain("SMTP_CONNECT_FAILED");
    await unmount();
  });

  it("无记录时展示空态", async () => {
    adminGetEmailDeliveryTimeline.mockResolvedValueOnce({ ok: true, data: [] });
    const { container, unmount } = await renderTimeline();
    expect(container.textContent).toContain("timelineNoAttempts");
    await unmount();
  });

  it("请求失败按空态处理", async () => {
    adminGetEmailDeliveryTimeline.mockRejectedValueOnce(new Error("boom"));
    const { container, unmount } = await renderTimeline();
    expect(container.textContent).toContain("timelineNoAttempts");
    await unmount();
  });
});
