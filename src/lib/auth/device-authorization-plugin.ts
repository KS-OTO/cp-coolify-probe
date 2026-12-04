/**
 * better-auth-ui 设备授权插件（registry 定制层）。
 *
 * 官方核心插件 `@better-auth-ui/core/plugins/device-authorization` 只提供
 * mutation hooks（verify/approve/deny）与 16 个本地化键，**没有视图组件**；
 * 本项目在同 ID 工厂上叠加：
 * - `views.auth.deviceAuthorization` → 站内审批视图 `DeviceApproval`；
 * - `userCodeLength` 固定 8（与服务端
 *   `buildDeviceAuthorizationOptions().userCodeLength` 强绑定，禁止单独覆盖）；
 * - `viewPaths.auth.deviceAuthorization = "device"`（路由 `/[locale]/auth/device`）。
 *
 * 三语策略与其余插件一致：zh-CN / zh-HK 由此处导出，`en` 回退官方英文默认，
 * 由装配方（`auth-data-provider.tsx`）按当前 locale 注入 `localization`。
 */
import { createAuthPlugin } from "@better-auth-ui/core";
import {
  type DeviceAuthorizationLocalization,
  type DeviceAuthorizationPluginOptions,
  deviceAuthorizationPlugin as coreDeviceAuthorizationPlugin,
} from "@better-auth-ui/core/plugins/device-authorization";

import { DeviceApproval } from "@/components/auth/device/device-approval";
import {
  DEVICE_AUTHORIZATION_PATH,
  DEVICE_AUTHORIZATION_USER_CODE_LENGTH,
} from "@/lib/auth/device-authorization-config";

/** 官方视图段键（`viewPaths.auth.deviceAuthorization`） */
const DEVICE_AUTHORIZATION_VIEW = "deviceAuthorization";

/** zh-CN 插件文案（key 与官方 `deviceAuthorizationLocalization` 完全一致） */
const ZH_CN: DeviceAuthorizationLocalization = {
  deviceAuthorization: "设备授权",
  deviceAuthorizationDescription: "输入设备上显示的验证码。",
  deviceCode: "设备验证码",
  invalidDeviceCode: "验证码无效或已过期。",
  continue: "继续",
  approveDevice: "批准设备",
  approveDeviceDescription: "有设备请求访问你的账号。",
  signedInAs: "当前登录",
  approve: "批准",
  deny: "拒绝",
  deviceApproved: "设备已批准",
  deviceApprovedDescription: "该设备现在可以访问你的账号，你可以返回设备继续操作。",
  deviceDenied: "设备已拒绝",
  deviceDeniedDescription: "该设备未获得访问你账号的权限。",
  returnToApplication: "返回应用",
};

/** zh-HK 插件文案（繁简字形差异，key 集合与 zh-CN 一致） */
const ZH_HK: DeviceAuthorizationLocalization = {
  deviceAuthorization: "裝置授權",
  deviceAuthorizationDescription: "輸入裝置上顯示的驗證碼。",
  deviceCode: "裝置驗證碼",
  invalidDeviceCode: "驗證碼無效或已過期。",
  continue: "繼續",
  approveDevice: "批准裝置",
  approveDeviceDescription: "有裝置請求存取你的帳號。",
  signedInAs: "目前登入",
  approve: "批准",
  deny: "拒絕",
  deviceApproved: "裝置已批准",
  deviceApprovedDescription: "該裝置現在可以存取你的帳號，你可以返回裝置繼續操作。",
  deviceDenied: "裝置已拒絕",
  deviceDeniedDescription: "該裝置未獲得存取你帳號的權限。",
  returnToApplication: "返回應用",
};

/**
 * 按 locale 取设备授权插件文案（三语）。
 *
 * @param locale - 应用 locale（zh-CN / zh-HK / en）
 * @returns 中文文案；`en` 返回 undefined（使用官方英文默认）
 */
export function getDeviceAuthorizationLocalization(
  locale: string,
): DeviceAuthorizationLocalization | undefined {
  switch (locale) {
    case "zh-CN":
      return ZH_CN;
    case "zh-HK":
      return ZH_HK;
    default:
      return undefined;
  }
}

/**
 * 设备授权 UI 插件工厂。
 *
 * @param options - 官方插件选项（localization 由装配方按 locale 注入）
 * @returns 叠加审批视图与固定短码长度的插件对象
 */
export const deviceAuthorizationPlugin = createAuthPlugin(
  coreDeviceAuthorizationPlugin.id,
  (options: DeviceAuthorizationPluginOptions = {}) => ({
    ...coreDeviceAuthorizationPlugin({ ...options, path: DEVICE_AUTHORIZATION_PATH }),
    // 服务端固定生成 8 位短码：UI 输入长度不得单独覆盖（两侧漂移即无法认领）
    userCodeLength: DEVICE_AUTHORIZATION_USER_CODE_LENGTH,
    views: { auth: { [DEVICE_AUTHORIZATION_VIEW]: DeviceApproval } },
  }),
);
