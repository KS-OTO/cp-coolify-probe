/**
 * deviceAuthorization 插件工厂契约测试。
 *
 * 契约：
 * - `id` 与官方 core 插件一致（"deviceAuthorization"），自身为可调用工厂；
 * - 默认 `userCodeLength=8`（与 `buildDeviceAuthorizationOptions` 强绑定）；
 * - `viewPaths.auth.deviceAuthorization="device"`，`views.auth.deviceAuthorization`
 *   指向站内审批视图；
 * - 三语文案 key 集合与官方 `deviceAuthorizationLocalization` 完全一致，
 *   `en` 回退官方默认；
 * - path / userCodeLength 不接受外部覆盖（审批页 URL 与短码长度固定）。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("@/components/auth/device/device-approval", () => ({
  DeviceApproval: "DeviceApprovalStub",
}));

// 动态导入是模块加载边界测试所需：`mock.module` 必须先于插件模块求值生效，
// 静态 import 会被提升到 mock 注册之前（与 two-factor-plugin.test.ts 同约定）。
const { deviceAuthorizationLocalization } = await import("@better-auth-ui/core/plugins/device-authorization");
const { deviceAuthorizationPlugin, getDeviceAuthorizationLocalization } = await import("./device-authorization-plugin");

describe("deviceAuthorizationPlugin（createAuthPlugin 工厂）", () => {
  it("id 与官方 core 插件一致，且为可调用工厂", () => {
    expect(deviceAuthorizationPlugin.id).toBe("deviceAuthorization");
    expect(typeof deviceAuthorizationPlugin).toBe("function");
  });

  it("默认短码长度 8 / 审批视图段 device / 注册站内审批视图", () => {
    const plugin = deviceAuthorizationPlugin();
    expect(plugin.id).toBe("deviceAuthorization");
    expect(plugin.userCodeLength).toBe(8);
    expect(plugin.viewPaths).toEqual({ auth: { deviceAuthorization: "device" } });
    expect(plugin.views).toEqual({ auth: { deviceAuthorization: "DeviceApprovalStub" } });
  });

  it("path / userCodeLength 不接受外部覆盖（URL 与短码长度固定）", () => {
    const plugin = deviceAuthorizationPlugin({ path: "custom", userCodeLength: 12 });
    expect(plugin.userCodeLength).toBe(8);
    expect(plugin.viewPaths.auth.deviceAuthorization).toBe("device");
  });

  it("localization 选项透传（装配方按 locale 注入）", () => {
    const plugin = deviceAuthorizationPlugin({
      localization: { approve: "允许", deny: "不允许" },
    });
    expect(plugin.localization.approve).toBe("允许");
    expect(plugin.localization.deny).toBe("不允许");
    // 未覆盖的 key 保留官方默认
    expect(plugin.localization.deviceAuthorization).toBe(deviceAuthorizationLocalization.deviceAuthorization);
  });
});

describe("getDeviceAuthorizationLocalization（三语）", () => {
  it("zh-CN / zh-HK key 集合与官方文案完全一致", () => {
    const officialKeys = Object.keys(deviceAuthorizationLocalization).toSorted();
    expect(Object.keys(getDeviceAuthorizationLocalization("zh-CN")!).toSorted()).toEqual(officialKeys);
    expect(Object.keys(getDeviceAuthorizationLocalization("zh-HK")!).toSorted()).toEqual(officialKeys);
  });

  it("中文关键文案可见", () => {
    expect(getDeviceAuthorizationLocalization("zh-CN")?.deviceAuthorization).toBe("设备授权");
    expect(getDeviceAuthorizationLocalization("zh-HK")?.deviceAuthorization).toBe("裝置授權");
    expect(getDeviceAuthorizationLocalization("zh-HK")?.deny).toBe("拒絕");
  });

  it("en / 未知 locale 返回 undefined（官方英文默认）", () => {
    expect(getDeviceAuthorizationLocalization("en")).toBeUndefined();
    expect(getDeviceAuthorizationLocalization("ja")).toBeUndefined();
  });
});
