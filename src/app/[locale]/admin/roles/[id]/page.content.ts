import { t, type Dictionary } from "intlayer";

/**
 * 角色详情页字典（admin-role-detail）。
 *
 * 覆盖基本信息 Descriptions、可编辑权限树与关联用户卡片文案。
 */
const adminRoleDetailContent = {
  key: "admin-role-detail",
  content: {
    roleNotFound: t({
      "zh-CN": "角色不存在或已被删除",
      "zh-HK": "角色不存在或已被刪除",
      en: "Role not found or deleted",
    }),
    labelId: t({ "zh-CN": "ID", "zh-HK": "ID", en: "ID" }),
    labelName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    labelDescription: t({ "zh-CN": "描述", "zh-HK": "描述", en: "Description" }),
    labelCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "建立時間", en: "Created At" }),
    permissionsCard: t({
      "zh-CN": "权限列表（{count}）",
      "zh-HK": "權限列表（{count}）",
      en: "Permissions ({count})",
    }),
    permissionsSave: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    permissionsSaving: t({
      "zh-CN": "保存中…",
      "zh-HK": "儲存中…",
      en: "Saving…",
    }),
    permissionsSaved: t({
      "zh-CN": "权限已保存",
      "zh-HK": "權限已儲存",
      en: "Permissions saved",
    }),
    permissionsSaveFailed: t({
      "zh-CN": "保存失败，请重试",
      "zh-HK": "儲存失敗，請重試",
      en: "Failed to save, please retry",
    }),
    adminOnlyBadge: t({
      "zh-CN": "仅管理员生效",
      "zh-HK": "僅管理員生效",
      en: "Admin only",
    }),
    adminOnlyScopesHint: t({
      "zh-CN": "以下授权动作仅管理员生效，自定义角色不可授予",
      "zh-HK": "以下授權動作僅管理員生效，自訂角色不可授予",
      en: "The following scopes apply to admins only and cannot be granted to custom roles",
    }),
    builtinPermissionsLocked: t({
      "zh-CN": "内置角色权限由系统固定，不可在此编辑",
      "zh-HK": "內置角色權限由系統固定，不可在此編輯",
      en: "Built-in role permissions are fixed and cannot be edited here",
    }),
    linkedUsersCard: t({
      "zh-CN": "关联用户（{count}）",
      "zh-HK": "關聯用戶（{count}）",
      en: "Linked Users ({count})",
    }),
    linkedUsersCardPlain: t({ "zh-CN": "关联用户", "zh-HK": "關聯用戶", en: "Linked Users" }),
    linkedUsersEmpty: t({
      "zh-CN": "暂无关联用户",
      "zh-HK": "暫無關聯用戶",
      en: "No linked users",
    }),
    customRoleHint: t({
      "zh-CN":
        "自定义角色为独立 RBAC 体系，未直接关联用户（可在用户列表页为其分配 admin/user 角色）",
      "zh-HK": "自訂角色為獨立 RBAC 體系，未直接關聯用戶（可在用戶列表頁為其分配 admin/user 角色）",
      en: "Custom roles use a separate RBAC system and are not directly linked to users (assign admin/user roles on the user list page)",
    }),
    colName: t({ "zh-CN": "姓名", "zh-HK": "姓名", en: "Name" }),
    colEmail: t({ "zh-CN": "邮箱", "zh-HK": "郵箱", en: "Email" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    statusBanned: t({ "zh-CN": "已禁用", "zh-HK": "已停用", en: "Banned" }),
    statusActive: t({ "zh-CN": "正常", "zh-HK": "正常", en: "Active" }),
  },
} satisfies Dictionary;

export default adminRoleDetailContent;
