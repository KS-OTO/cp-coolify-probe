/// <reference lib="dom" />

/**
 * RUM 会话绑定组件测试。
 *
 * 用户故事（#91）：会话建立 → uid 绑定用户 ID；登出（会话空）→ 解绑。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

const mockSetRumUser = mock(() => {});

mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useSession: () => ({ data: currentSession, isPending: false }),
}));
mock.module("@/lib/auth/client", () => ({
  authClient: { id: "client" },
}));
mock.module("@/lib/rum", () => ({
  setRumUser: (userId: string | null) => mockSetRumUser(userId),
}));

const { RumSessionBinding } = await import("./rum-session-binding");

let currentSession: { user: { id: string } } | null = null;

/** 渲染绑定组件并 flush effect */
async function renderBinding() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(RumSessionBinding));
    await Promise.resolve();
  });
  return {
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("RumSessionBinding", () => {
  beforeEach(() => {
    mockSetRumUser.mockClear();
    currentSession = null;
  });

  it("会话存在 → 绑定用户 ID", async () => {
    currentSession = { user: { id: "u9" } };
    await renderBinding();
    expect(mockSetRumUser).toHaveBeenCalledWith("u9");
  });

  it("会话为空（登出）→ 解绑传 null", async () => {
    await renderBinding();
    expect(mockSetRumUser).toHaveBeenCalledWith(null);
  });
});
