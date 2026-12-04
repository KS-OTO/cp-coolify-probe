import { t, type Dictionary } from "intlayer";

/**
 * 组织管理页字典（admin-organizations）。
 *
 * 覆盖列表列名、新增/编辑抽屉表单、TreeSelect 提示与消息文案。
 */
const adminOrganizationsContent = {
  key: "admin-organizations",
  content: {
    title: t({ "zh-CN": "组织管理", "zh-HK": "組織管理", en: "Organizations" }),
    colName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    colDescription: t({ "zh-CN": "描述", "zh-HK": "描述", en: "Description" }),
    colParent: t({ "zh-CN": "父组织", "zh-HK": "父組織", en: "Parent Organization" }),
    colMemberCount: t({ "zh-CN": "成员数", "zh-HK": "成員數", en: "Members" }),
    colCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "建立時間", en: "Created At" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    actionEdit: t({ "zh-CN": "编辑", "zh-HK": "編輯", en: "Edit" }),
    actionDelete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    confirmDelete: t({
      "zh-CN": "确定删除此组织？",
      "zh-HK": "確定刪除此組織？",
      en: "Delete this organization?",
    }),
    msgDeleted: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    msgDeleteFailed: t({ "zh-CN": "删除失败", "zh-HK": "刪除失敗", en: "Delete failed" }),
    newOrg: t({ "zh-CN": "新增组织", "zh-HK": "新增組織", en: "New Organization" }),
    drawerEditTitle: t({ "zh-CN": "编辑组织", "zh-HK": "編輯組織", en: "Edit Organization" }),
    drawerNewTitle: t({ "zh-CN": "新增组织", "zh-HK": "新增組織", en: "New Organization" }),
    save: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    msgUpdated: t({ "zh-CN": "已更新", "zh-HK": "已更新", en: "Updated" }),
    msgCreated: t({ "zh-CN": "已创建", "zh-HK": "已建立", en: "Created" }),
    msgSaveFailed: t({ "zh-CN": "保存失败", "zh-HK": "儲存失敗", en: "Save failed" }),
    formName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    formParent: t({ "zh-CN": "上级组织", "zh-HK": "上級組織", en: "Parent Organization" }),
    parentPlaceholder: t({
      "zh-CN": "选择上级组织（顶层组织留空）",
      "zh-HK": "選擇上級組織（頂層組織留空）",
      en: "Select parent organization (leave blank for root)",
    }),
    formDescription: t({ "zh-CN": "描述", "zh-HK": "描述", en: "Description" }),
    actionMembers: t({ "zh-CN": "成员", "zh-HK": "成員", en: "Members" }),
    formInitialAdmin: t({
      "zh-CN": "初始管理员邮箱（可选）",
      "zh-HK": "初始管理員郵箱（選定）",
      en: "Initial admin email (optional)",
    }),
    initialAdminPlaceholder: t({
      "zh-CN": "admin@acme.test",
      "zh-HK": "admin@acme.test",
      en: "admin@acme.test",
    }),
    initialAdminHint: t({
      "zh-CN":
        "留空时创建者（当前管理员）即为组织 owner；填写后该已注册用户会以 admin 身份一并加入",
      "zh-HK":
        "留空時建立者（目前管理員）即為組織 owner；填寫後該已註冊使用者會以 admin 身分一併加入",
      en: "Leave blank to make the creator (current admin) the organization owner; a registered user stays as admin",
    }),
    membersTitle: t({
      "zh-CN": "组织成员与邀请",
      "zh-HK": "組織成員與邀請",
      en: "Organization members and invitations",
    }),
    membersSubtitle: t({
      "zh-CN": "全部写操作走 better-auth 官方组织端点",
      "zh-HK": "全部寫入操作走 better-auth 官方組織端點",
      en: "All writes go through the official better-auth organization endpoints",
    }),
    loading: t({ "zh-CN": "加载中…", "zh-HK": "載入中…", en: "Loading…" }),
    tabMembers: t({ "zh-CN": "成员", "zh-HK": "成員", en: "Members" }),
    tabInvitations: t({ "zh-CN": "邀请", "zh-HK": "邀請", en: "Invitations" }),
    colMembers: t({ "zh-CN": "成员", "zh-HK": "成員", en: "Members" }),
    colInvitations: t({ "zh-CN": "邀请", "zh-HK": "邀請", en: "Invitations" }),
    colUser: t({ "zh-CN": "用户", "zh-HK": "使用者", en: "User" }),
    colEmail: t({ "zh-CN": "邮箱", "zh-HK": "郵箱", en: "Email" }),
    colRole: t({ "zh-CN": "组织内角色", "zh-HK": "組織內角色", en: "Organization role" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    colExpiresAt: t({ "zh-CN": "过期时间", "zh-HK": "過期時間", en: "Expires" }),
    expiresNever: t({ "zh-CN": "长期有效", "zh-HK": "長期有效", en: "Never expires" }),
    membersEmpty: t({
      "zh-CN": "该组织暂无成员（历史空壳：新建组织会自动写入 owner）",
      "zh-HK": "該組織暫無成員（歷史空殼：新建組織會自動寫入 owner）",
      en: "No members yet (legacy empty tenant; new organizations get an owner automatically)",
    }),
    membersEmptyHint: t({
      "zh-CN": "可在下方「添加成员」中按注册邮箱加入",
      "zh-HK": "可在下方「新增成員」中按註冊郵箱加入",
      en: "Add a registered user by email below",
    }),
    invitationsEmpty: t({
      "zh-CN": "暂无邀请",
      "zh-HK": "暫無邀請",
      en: "No invitations",
    }),
    invitationsEmptyHint: t({
      "zh-CN": "在下方「邀请成员」中发送邀请",
      "zh-HK": "在下方「邀請成員」中傳送邀請",
      en: "Send an invitation below",
    }),
    confirmRemoveTitle: t({
      "zh-CN": "确认移除该成员？",
      "zh-HK": "確認移除該成員？",
      en: "Remove this member?",
    }),
    confirmRemoveDesc: t({
      "zh-CN": "移除后该用户立即失去组织访问权限。",
      "zh-HK": "移除後該使用者即時失去組織存取權限。",
      en: "The user immediately loses access to the organization.",
    }),
    confirmCancelInviteTitle: t({
      "zh-CN": "确认撤销该邀请？",
      "zh-HK": "確認撤銷該邀請？",
      en: "Cancel this invitation?",
    }),
    confirmCancelInviteDesc: t({
      "zh-CN": "撤销后邀请链接立即失效，需要重新邀请。",
      "zh-HK": "撤銷後邀請連結即時失效，需要重新邀請。",
      en: "The invitation link stops working and must be re-sent.",
    }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    actionRemove: t({ "zh-CN": "移除", "zh-HK": "移除", en: "Remove" }),
    actionResend: t({ "zh-CN": "重发", "zh-HK": "重發", en: "Resend" }),
    actionCancel: t({ "zh-CN": "撤销", "zh-HK": "撤銷", en: "Cancel" }),
    actionAdd: t({ "zh-CN": "添加", "zh-HK": "新增", en: "Add" }),
    actionInvite: t({ "zh-CN": "发送邀请", "zh-HK": "傳送邀請", en: "Send invite" }),
    actionInviteResend: t({
      "zh-CN": "发送并重发",
      "zh-HK": "傳送並重發",
      en: "Send (resend if pending)",
    }),
    addMember: t({
      "zh-CN": "添加已注册用户为成员",
      "zh-HK": "新增已註冊使用者為成員",
      en: "Add a registered user as member",
    }),
    memberEmailPlaceholder: t({
      "zh-CN": "user@acme.test（需已注册）",
      "zh-HK": "user@acme.test（需已註冊）",
      en: "user@acme.test (must be registered)",
    }),
    inviteMember: t({
      "zh-CN": "邀请邮箱",
      "zh-HK": "邀請郵箱",
      en: "Invite email",
    }),
    inviteEmailPlaceholder: t({
      "zh-CN": "newcomer@acme.test",
      "zh-HK": "newcomer@acme.test",
      en: "newcomer@acme.test",
    }),
    emailRequired: t({
      "zh-CN": "请填写邮箱",
      "zh-HK": "請填寫郵箱",
      en: "Email is required",
    }),
    close: t({ "zh-CN": "关闭", "zh-HK": "關閉", en: "Close" }),
    msgMembersFailed: t({
      "zh-CN": "成员加载失败",
      "zh-HK": "成員載入失敗",
      en: "Failed to load members",
    }),
    msgActionFailed: t({
      "zh-CN": "操作失败",
      "zh-HK": "操作失敗",
      en: "Operation failed",
    }),
    msgMemberAdded: t({
      "zh-CN": "已添加成员",
      "zh-HK": "已新增成員",
      en: "Member added",
    }),
    msgMemberRemoved: t({
      "zh-CN": "已移除成员",
      "zh-HK": "已移除成員",
      en: "Member removed",
    }),
    msgRoleUpdated: t({
      "zh-CN": "已更新角色",
      "zh-HK": "已更新角色",
      en: "Role updated",
    }),
    msgInvited: t({
      "zh-CN": "邀请已发出",
      "zh-HK": "邀請已發出",
      en: "Invitation sent",
    }),
    msgInviteResent: t({
      "zh-CN": "邀请已重发",
      "zh-HK": "邀請已重發",
      en: "Invitation resent",
    }),
    msgInvitationCancelled: t({
      "zh-CN": "邀请已撤销",
      "zh-HK": "邀請已撤銷",
      en: "Invitation canceled",
    }),
  },
} satisfies Dictionary;

export default adminOrganizationsContent;
