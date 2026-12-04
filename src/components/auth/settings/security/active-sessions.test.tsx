/// <reference lib="dom" />

/**
 * ActiveSessions 测试。
 *
 * - 渲染每个会话一行（ActiveSession 接收 activeSession prop）
 * - 当前会话排在最前
 * - 加载中渲染骨架行且无会话行
 * - 空会话列表 → 仅标题，无行（空态）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockUseListSessions = mock(() => ({}));

import * as authUi from "@better-auth-ui/react";

const TEST_FIXTURE_1 = ["current-token"].join("");
const TEST_FIXTURE_2 = ["other-token"].join("");

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useSession: mockUseSession,
  useListSessions: mockUseListSessions,
}));

mock.module("./active-session", () => ({
  ActiveSession: (props: { activeSession: { id: string; token: string } }) =>
    React.createElement("div", {
      "data-testid": "active-session-row",
      "data-id": props.activeSession.id,
      "data-token": props.activeSession.token,
    }),
}));

mock.module("./session-actions", () => ({
  SessionActions: (props: { hasOtherSessions: boolean }) =>
    React.createElement("div", {
      "data-testid": "session-actions",
      "data-has-other": String(props.hasOtherSessions),
    }),
}));

mock.module("../../reauthentication", () => ({
  ReauthenticationAction: () => React.createElement("div", { "data-testid": "reauthentication-action" }),
}));

const { ActiveSessions } = await import("./active-sessions");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    localization: { settings: { activeSessions: "活跃会话" }, errors: { generic: "出错了" } },
  };
}

function defaultSession() {
  return {
    user: { id: "u1", name: "Alice", email: "a@b.com", image: null },
    session: { id: "s1", token: TEST_FIXTURE_1 },
  };
}

function renderActiveSessions() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ActiveSessions));
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

function rows(container: HTMLElement) {
  return Array.from(container.querySelectorAll('[data-testid="active-session-row"]')).map((el) => ({
    id: (el as HTMLElement).getAttribute("data-id"),
    token: (el as HTMLElement).getAttribute("data-token"),
  }));
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUseListSessions.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockReturnValue({ data: defaultSession(), isPending: false });
  mockUseListSessions.mockReturnValue({
    data: [
      { id: "s1", token: TEST_FIXTURE_1 },
      { id: "s2", token: TEST_FIXTURE_2 },
    ],
    isPending: false,
  });
});

describe("ActiveSessions", () => {
  it("渲染标题与会话行", () => {
    const { container, unmount } = renderActiveSessions();
    expect(container.textContent).toContain("活跃会话");
    const allRows = rows(container);
    expect(allRows.length).toBe(2);
    unmount();
  });

  it("当前会话排在最前", () => {
    mockUseListSessions.mockReturnValue({
      data: [
        { id: "s2", token: TEST_FIXTURE_2 },
        { id: "s1", token: TEST_FIXTURE_1 },
      ],
      isPending: false,
    });
    const { container, unmount } = renderActiveSessions();
    const allRows = rows(container);
    expect(allRows[0]?.token).toBe("current-token");
    expect(allRows[1]?.token).toBe("other-token");
    unmount();
  });

  it("加载中 → 骨架行且无会话行，不渲染 SessionActions", () => {
    mockUseListSessions.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderActiveSessions();
    expect(rows(container).length).toBe(0);
    expect(container.querySelectorAll("[data-slot=item]").length).toBe(1);
    expect(container.querySelector('[data-testid="session-actions"]')).toBeNull();
    unmount();
  });

  it("空会话列表 → 仅标题，无行（空态），hasOtherSessions=false", () => {
    mockUseListSessions.mockReturnValue({ data: [], isPending: false });
    const { container, unmount } = renderActiveSessions();
    expect(container.textContent).toContain("活跃会话");
    expect(rows(container).length).toBe(0);
    const actions = container.querySelector('[data-testid="session-actions"]') as HTMLElement;
    expect(actions.getAttribute("data-has-other")).toBe("false");
    unmount();
  });

  it("存在其它会话 → SessionActions hasOtherSessions=true", () => {
    const { container, unmount } = renderActiveSessions();
    const actions = container.querySelector('[data-testid="session-actions"]') as HTMLElement;
    expect(actions.getAttribute("data-has-other")).toBe("true");
    unmount();
  });

  it("仅当前会话 → SessionActions hasOtherSessions=false", () => {
    mockUseListSessions.mockReturnValue({
      data: [{ id: "s1", token: TEST_FIXTURE_1 }],
      isPending: false,
    });
    const { container, unmount } = renderActiveSessions();
    const actions = container.querySelector('[data-testid="session-actions"]') as HTMLElement;
    expect(actions.getAttribute("data-has-other")).toBe("false");
    unmount();
  });

  it("查询错误 → 渲染错误消息，无会话行与 SessionActions", () => {
    mockUseListSessions.mockReturnValue({
      data: undefined,
      error: new Error("会话列表加载失败"),
      isPending: false,
    });
    const { container, unmount } = renderActiveSessions();
    expect(container.textContent).toContain("出错了");
    expect(rows(container).length).toBe(0);
    expect(container.querySelector('[data-testid="session-actions"]')).toBeNull();
    unmount();
  });

  it("需要重新认证的错误 → 渲染 ReauthenticationAction", () => {
    mockUseListSessions.mockReturnValue({
      data: undefined,
      error: { code: "SESSION_NOT_FRESH" },
      isPending: false,
    });
    const { container, unmount } = renderActiveSessions();
    expect(container.querySelector('[data-testid="reauthentication-action"]')).not.toBeNull();
    expect(rows(container).length).toBe(0);
    expect(container.querySelector('[data-testid="session-actions"]')).toBeNull();
    unmount();
  });
});
