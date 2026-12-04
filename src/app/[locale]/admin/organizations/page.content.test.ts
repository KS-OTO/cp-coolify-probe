/**
 * admin-organizations 字典内容测试
 *
 * 校验 default export、key 注册表值；递归检查每个叶子均为三语 translation 节点且奇偶一致。
 */
import { describe, it, expect } from "bun:test";

import adminOrganizationsContent from "./page.content";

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

describe("admin-organizations page.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminOrganizationsContent).toBeDefined();
    expect(adminOrganizationsContent.key).toBe("admin-organizations");
  });

  it("content 为三语 translation 节点且 key 集合奇偶一致", () => {
    assertContentShape(adminOrganizationsContent.content as ContentNode, "content");
  });

  it("顶层 key 集合与注册表一致", () => {
    const keys = [
      "title",
      "colName",
      "colDescription",
      "colParent",
      "colMemberCount",
      "colCreatedAt",
      "colActions",
      "actionEdit",
      "actionDelete",
      "confirmDelete",
      "msgDeleted",
      "msgDeleteFailed",
      "newOrg",
      "drawerEditTitle",
      "drawerNewTitle",
      "save",
      "msgUpdated",
      "msgCreated",
      "msgSaveFailed",
      "formName",
      "formParent",
      "parentPlaceholder",
      "formDescription",
      // A-02 建组织「指定初始管理员」+ A-19/A-31 管理端成员与邀请面板
      "actionMembers",
      "formInitialAdmin",
      "initialAdminPlaceholder",
      "initialAdminHint",
      "membersTitle",
      "membersSubtitle",
      "loading",
      "tabMembers",
      "tabInvitations",
      "colMembers",
      "colInvitations",
      "colUser",
      "colEmail",
      "colRole",
      "colStatus",
      "colExpiresAt",
      "expiresNever",
      "membersEmpty",
      "membersEmptyHint",
      "invitationsEmpty",
      "invitationsEmptyHint",
      "confirmRemoveTitle",
      "confirmRemoveDesc",
      "confirmCancelInviteTitle",
      "confirmCancelInviteDesc",
      "cancel",
      "actionRemove",
      "actionResend",
      "actionCancel",
      "actionAdd",
      "actionInvite",
      "actionInviteResend",
      "addMember",
      "memberEmailPlaceholder",
      "inviteMember",
      "inviteEmailPlaceholder",
      "emailRequired",
      "close",
      "msgMembersFailed",
      "msgActionFailed",
      "msgMemberAdded",
      "msgMemberRemoved",
      "msgRoleUpdated",
      "msgInvited",
      "msgInviteResent",
      "msgInvitationCancelled",
    ];
    expect(Object.keys(adminOrganizationsContent.content).toSorted()).toEqual([...keys].toSorted());
  });
});
