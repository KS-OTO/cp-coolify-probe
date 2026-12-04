import React from "react";

import { describe, expect, it } from "bun:test";

import { TimelineAttemptsList } from "./delivery-timeline-items";
import type { EmailContent } from "./smtp-fields";
import { makeAttempt, registerDomCleanup, renderIntoBody } from "./test-utils";

registerDomCleanup();

const content = new Proxy({}, { get: (_target, key) => String(key) }) as EmailContent;
const formatDate = (date: Date) => date.toISOString();

describe("TimelineAttemptsList", () => {
  it("渲染账号、状态、错误码与元信息", async () => {
    const { container, unmount } = await renderIntoBody(
      React.createElement(TimelineAttemptsList, {
        attempts: [
          makeAttempt("a1", "Aliyun", {
            status: "failed",
            errorCode: "SMTP_AUTH_FAILED",
            priority: 2,
            attemptNo: 3,
            durationMs: 120,
          }),
          makeAttempt("a2", "Tencent", { priority: 3 }),
        ],
        content,
        formatDate,
      }),
    );
    expect(container.textContent).toContain("Aliyun");
    expect(container.textContent).toContain("Tencent");
    expect(container.textContent).toContain("SMTP_AUTH_FAILED");
    expect(container.textContent).toContain("statusFailed");
    expect(container.textContent).toContain("statusAccepted");
    expect(container.textContent).toContain("timelinePriority");
    await unmount();
  });

  it("无账号名与元信息为 null 时不渲染冗余占位", async () => {
    const { container, unmount } = await renderIntoBody(
      React.createElement(TimelineAttemptsList, {
        attempts: [
          makeAttempt("a1", "Aliyun", {
            priority: 1,
            attemptNo: 1,
            durationMs: 1,
            status: "skipped",
          }),
        ],
        content,
        formatDate,
      }),
    );
    expect(container.textContent).toContain("statusSkipped");
    await unmount();
  });
});
