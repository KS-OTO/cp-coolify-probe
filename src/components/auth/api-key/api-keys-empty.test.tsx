/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";
const localizationStub = new Proxy({}, { get: (_t, p) => String(p) });
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: {}, localization: localizationStub }),
  useAuthPlugin: () => ({ localization: localizationStub }),
}));
import { ApiKeysEmpty } from "./api-keys-empty";
afterEach(() => {
  document.body.innerHTML = "";
});
describe("ApiKeysEmpty（空态）", () => {
  it("渲染空态与创建入口（点击回调）", () => {
    const onCreatePress = mock(() => {});
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(<ApiKeysEmpty onCreatePress={onCreatePress} />);
    });
    const buttons = Array.from(c.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(0);
    act(() => {
      buttons[0].click();
    });
    expect(onCreatePress).toHaveBeenCalledTimes(1);
    act(() => {
      root.unmount();
    });
  });
});
