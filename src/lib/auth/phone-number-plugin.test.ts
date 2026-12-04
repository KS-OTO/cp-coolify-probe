/**
 * `usePhoneNumberPlugin` 归一化包装。
 *
 * 覆盖：从 better-auth-ui hook 取回插件实例并按 phoneNumber 类型返回。
 */
import { describe, expect, it, mock } from "bun:test";

const pluginStub = { id: "phone-number", authButtons: [] };
mock.module("@better-auth-ui/react", () => ({
  useAuthPlugin: mock(() => pluginStub),
}));
for (const path of [
  "@/components/auth/phone-number/change-phone-number",
  "@/components/auth/phone-number/forgot-phone-number-password",
  "@/components/auth/phone-number/phone-number",
  "@/components/auth/phone-number/phone-number-button",
  "@/components/auth/phone-number/reset-phone-number-password",
]) {
  mock.module(path, () => ({
    [path
      .split("/")
      .pop()
      ?.replace(/(^|-)([a-z])/g, (_m, _d, c) => c.toUpperCase()) ?? "Stub"]: () => null,
    default: () => null,
  }));
}

const { usePhoneNumberPlugin } = await import("./phone-number-plugin");

describe("usePhoneNumberPlugin", () => {
  it("返回 useAuthPlugin 提供的 phoneNumber 实例", () => {
    expect(usePhoneNumberPlugin()).toBe(pluginStub);
  });
});
