import { t, type Dictionary } from "intlayer";

/**
 * 角色列表页字典（admin-roles）。
 *
 * 覆盖列表列名、新增/编辑抽屉表单、Popconfirm 与消息提示文案。
 */
const adminRolesContent = {
  key: "admin-roles",
  content: {
    title: t({ "zh-CN": "角色列表", "zh-HK": "角色列表", en: "Roles" }),
    colName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    colDescription: t({ "zh-CN": "描述", "zh-HK": "描述", en: "Description" }),
    colPermissions: t({ "zh-CN": "权限", "zh-HK": "權限", en: "Permissions" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    colCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "建立時間", en: "Created At" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    actionEdit: t({ "zh-CN": "编辑", "zh-HK": "編輯", en: "Edit" }),
    actionDelete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    builtinBadge: t({ "zh-CN": "内置", "zh-HK": "內置", en: "Built-in" }),
    builtinLockedHint: t({
      "zh-CN": "预置角色不可编辑、不可删除，仅可启停",
      "zh-HK": "預置角色不可編輯、不可刪除，僅可啟停",
      en: "Built-in roles cannot be edited or deleted; only enable/disable is allowed",
    }),
    statusEnabled: t({ "zh-CN": "已启用", "zh-HK": "已啟用", en: "Enabled" }),
    statusDisabled: t({ "zh-CN": "已禁用", "zh-HK": "已停用", en: "Disabled" }),
    confirmDelete: t({
      "zh-CN": "确定删除此角色？",
      "zh-HK": "確定刪除此角色？",
      en: "Delete this role?",
    }),
    msgDeleted: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    msgDeleteFailed: t({ "zh-CN": "删除失败", "zh-HK": "刪除失敗", en: "Delete failed" }),
    newRole: t({ "zh-CN": "新增角色", "zh-HK": "新增角色", en: "New Role" }),
    drawerEditTitle: t({ "zh-CN": "编辑角色", "zh-HK": "編輯角色", en: "Edit Role" }),
    drawerNewTitle: t({ "zh-CN": "新增角色", "zh-HK": "新增角色", en: "New Role" }),
    save: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    msgUpdated: t({ "zh-CN": "已更新", "zh-HK": "已更新", en: "Updated" }),
    msgCreated: t({ "zh-CN": "已创建", "zh-HK": "已建立", en: "Created" }),
    msgSaveFailed: t({ "zh-CN": "保存失败", "zh-HK": "儲存失敗", en: "Save failed" }),
    formName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    formDescription: t({ "zh-CN": "描述", "zh-HK": "描述", en: "Description" }),
    formPermissions: t({ "zh-CN": "权限", "zh-HK": "權限", en: "Permissions" }),
    permissionsPlaceholder: t({
      "zh-CN": "如 users:read",
      "zh-HK": "如 users:read",
      en: "e.g. users:read",
    }),
  },
} satisfies Dictionary;

export default adminRolesContent;
