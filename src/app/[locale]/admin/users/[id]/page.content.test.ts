/**
 * admin-user-detail 字典内容测试
 *
 * 校验 default export、key 注册表值；递归检查每个叶子均为三语 translation 节点且奇偶一致。
 */
import { describe, it, expect } from "bun:test";

import adminUserDetailContent from "./page.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };
type ContentNode = TranslationNode | Record<string, ContentNode>;

/** 递归校验 content 结构：普通对象只允许嵌套对象或三语 translation 叶子 */
function assertContentShape(node: ContentNode, path: string) {
  if (
    node !== null &&
    typeof node === "object" &&
    "nodeType" in node &&
    (node as TranslationNode).nodeType === "translation"
  ) {
    const trans = (node as TranslationNode).translation;
    expect(Object.keys(trans).toSorted(), `${path} 缺少三语`).toEqual(["en", "zh-CN", "zh-HK"]);
    for (const locale of ["zh-CN", "zh-HK", "en"] as const) {
      expect(typeof trans[locale], `${path}[${locale}] 应为非空字符串`).toBe("string");
      expect((trans[locale] as string).length, `${path}[${locale}] 为空`).toBeGreaterThan(0);
    }
    return;
  }
  expect(node, `${path} 应为 translation 节点或嵌套对象`).toBeTypeOf("object");
  for (const [key, child] of Object.entries(node as Record<string, ContentNode>)) {
    assertContentShape(child, `${path}.${key}`);
  }
}

describe("admin-user-detail page.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminUserDetailContent).toBeDefined();
    expect(adminUserDetailContent.key).toBe("admin-user-detail");
  });

  it("content 为三语 translation 节点且 key 集合奇偶一致", () => {
    assertContentShape(adminUserDetailContent.content as ContentNode, "content");
  });

  it("顶层 key 集合与注册表一致", () => {
    const keys = [
      "userNotFound",
      "loadFailed",
      "actionFailed",
      "labelId",
      "labelName",
      "labelEmail",
      "labelEmailVerified",
      "labelAppAccount",
      "appAccountUnlinked",
      "labelPhone",
      "labelPhoneVerified",
      "phoneUnboundHint",
      "copyPhone",
      "phoneCopied",
      "copiedFailed",
      "verified",
      "unverified",
      "labelRole",
      "labelStatus",
      "statusBanned",
      "statusPendingEmail",
      "statusActive",
      "labelLastLogin",
      "labelCreatedAt",
      "labelUpdatedAt",
      "groupIdentity",
      "groupContact",
      "groupProfile",
      "groupSecurity",
      "groupTimeline",
      "groupExternal",
      "labelBio",
      "labelTimezone",
      "labelLocale",
      "labelTwoFactor",
      "twoFactorEnabled",
      "twoFactorDisabled",
      "labelMustChangePassword",
      "mustChangePasswordYes",
      "mustChangePasswordNo",
      "labelBanReason",
      "oauthTab",
      "sessionsTab",
      "oauthEmpty",
      "sessionsEmpty",
      "colProvider",
      "colAccountId",
      "colLinkedAt",
      "colIp",
      "colUserAgent",
      "colSessionCreatedAt",
      "colExpiresAt",
      // #138：账户操作区 + 会话口径 + 审计归集
      "roleSave",
      "roleUpdated",
      "banAction",
      "enableAction",
      "banConfirmDesc",
      "enableConfirmDesc",
      "statusUpdated",
      "resetPassword",
      "resetConfirmDesc",
      "passwordReset",
      "resetTwoFactor",
      "resetTwoFactorConfirmDesc",
      "twoFactorReset",
      "oneTimePassword",
      "copied",
      "copyFailed",
      "forceLogout",
      "forceLogoutConfirmDesc",
      "forceLoggedOut",
      "confirm",
      "cancel",
      "deleteUser",
      "deleteConfirmDesc",
      "roleDisabledSuffix",
      "loginLogsTab",
      "opLogsTab",
      "logsEmpty",
      "prevPage",
      "nextPage",
      "pageIndicator",
      // Phase 3
      "labelBanExpires",
      "labelExternalRole",
      "labelExternalRoleProvider",
      "banReasonLabel",
      "banReasonPlaceholder",
      "banDurationLabel",
      "banDurationPermanent",
      "banDurationDays",
      "colActions",
      "revokeSession",
      "revokeSessionConfirmDesc",
      "sessionRevoked",
      "sessionRevokeFailed",
      "sessionImpersonated",
      "sessionsLoadFailed",
      "permissionsTab",
      "colResource",
      "colPermission",
      "permissionsNone",
      "permissionsNoBuiltin",
      "permissionsReadOnlyNote",
    ];
    expect(Object.keys(adminUserDetailContent.content).toSorted()).toEqual([...keys].toSorted());
  });
});
