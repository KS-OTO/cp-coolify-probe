import { describe, expect, it } from "bun:test";

import {
  buildDeviceAuthorizationOptions,
  DEVICE_AUTHORIZATION_EXPIRES_IN,
  DEVICE_AUTHORIZATION_INTERVAL,
  DEVICE_AUTHORIZATION_USER_CODE_LENGTH,
} from "./device-authorization-config";

/**
 * deviceAuthorization 服务端选项构建测试。
 *
 * 覆盖：默认时长/间隔/短码长度（与 UI 输入框同步）、verificationUri 指向站内
 * 审批页、基址尾部斜杠归一（避免 `//zh-CN` 双斜杠）。
 */
describe("buildDeviceAuthorizationOptions", () => {
  it("默认 30 分钟有效期 / 5 秒轮询 / 8 位短码（与 UI 输入框同步）", () => {
    const options = buildDeviceAuthorizationOptions("https://app.example.com");
    expect(options.expiresIn).toBe("30m");
    expect(options.interval).toBe("5s");
    expect(options.userCodeLength).toBe(8);
    expect(options.expiresIn).toBe(DEVICE_AUTHORIZATION_EXPIRES_IN);
    expect(options.interval).toBe(DEVICE_AUTHORIZATION_INTERVAL);
    expect(options.userCodeLength).toBe(DEVICE_AUTHORIZATION_USER_CODE_LENGTH);
  });

  it("verificationUri 指向站内审批页（默认语言前缀）", () => {
    const options = buildDeviceAuthorizationOptions("https://app.example.com");
    expect(options.verificationUri).toBe("https://app.example.com/zh-CN/auth/device");
  });

  it("基址尾部斜杠被归一（不产生双斜杠）", () => {
    expect(buildDeviceAuthorizationOptions("https://app.example.com/").verificationUri).toBe(
      "https://app.example.com/zh-CN/auth/device",
    );
    expect(buildDeviceAuthorizationOptions("https://app.example.com///").verificationUri).toBe(
      "https://app.example.com/zh-CN/auth/device",
    );
  });

  it("相对基址（反向代理根路径）同样可用", () => {
    expect(buildDeviceAuthorizationOptions("").verificationUri).toBe("/zh-CN/auth/device");
    expect(buildDeviceAuthorizationOptions("/").verificationUri).toBe("/zh-CN/auth/device");
  });
});
