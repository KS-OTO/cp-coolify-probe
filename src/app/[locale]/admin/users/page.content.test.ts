/**
 * admin-users 字典内容测试
 *
 * 校验 default export、key 注册表值；递归检查每个叶子均为三语 translation 节点且奇偶一致。
 */
import { describe, it, expect } from "bun:test";

import adminUsersContent from "./page.content";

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

describe("admin-users page.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminUsersContent).toBeDefined();
    expect(adminUsersContent.key).toBe("admin-users");
  });

  it("content 为三语 translation 节点且 key 集合奇偶一致", () => {
    assertContentShape(adminUsersContent.content as ContentNode, "content");
  });

  it("顶层 key 集合与注册表一致", () => {
    const keys = [
      "title",
      "colName",
      "colEmail",
      "colPhone",
      "phoneVerified",
      "phoneUnverified",
      "filterPhoneBound",
      "filterAllPhoneBound",
      "optionPhoneBound",
      "optionPhoneUnbound",
      "filterPhoneVerified",
      "filterAllPhoneVerified",
      "exportCsv",
      "exportCsvDone",
      "exportEmpty",
      "colRole",
      "colKind",
      "kindStaff",
      "kindApp",
      "kindBoth",
      "filterAllKind",
      "filterDevices",
      "filterAllDevices",
      "deviceActive",
      "deviceNone",
      "filterPolicy",
      "filterAllPolicy",
      "filterConsent",
      "filterAllConsent",
      "consentGrantedOption",
      "consentRevokedOption",
      "consentNoneOption",
      "colDevices",
      "colPolicy",
      "colConsent",
      "policyActive",
      "policyArchived",
      "policyNone",
      "consentSummary",
      "colStatus",
      "colLastLogin",
      "colCreatedAt",
      "colActions",
      "statusBanned",
      "statusPendingEmail",
      "statusActive",
      "actionDetail",
      "actionEdit",
      "actionResetPassword",
      "actionEnable",
      "actionDisable",
      "confirmEnable",
      "msgEnabled",
      "msgDisabled",
      "msgOpFailed",
      "resetPasswordTitle",
      "msgPasswordReset",
      "msgResetFailed",
      "newPasswordPlaceholder",
      "generatingPassword",
      "generatedPasswordLabel",
      "copyPassword",
      "copied",
      "copyFailed",
      "drawerEditUser",
      "msgUserUpdated",
      "msgUpdateFailed",
      "save",
      "optionDisabled",
      "colLoginMethod",
      "filterAllLoginMethods",
      "optionLoginEmail",
      "filterAllStatus",
      "optionStatusActive",
      "optionStatusPending",
      "optionStatusBanned",
      "resetPasswordConfirm",
      "resetPasswordConfirmDesc",
      "actionCreateUser",
      "createUserTitle",
      "createUserDesc",
      "createPasswordLabel",
      "createNotifyNotSent",
      "msgUserCreated",
      "msgCreateFailed",
      "creating",
      "badgeMustChangePassword",
      "nameRequired",
      "actionDeleteUser",
      "confirmDeleteDesc",
      "msgUserDeleted",
      "actionImpersonate",
      "impersonateDesc",
      "impersonateEntering",
      "msgImpersonateFailed",
      "colSelect",
      "selectAll",
      "selectedCount",
      "batchClear",
      "batchStatus",
      "batchRole",
      "batchDelete",
      "batchDeleteDesc",
      "batchStatusLabel",
      "batchRoleLabel",
      "batchStatusEnable",
      "batchStatusDisable",
      "batchLimitExceeded",
      "msgBatchDone",
      "batchConfirm",
      "pageSelectionCleared",
    ];
    expect(Object.keys(adminUsersContent.content).toSorted()).toEqual([...keys].toSorted());
  });
});
