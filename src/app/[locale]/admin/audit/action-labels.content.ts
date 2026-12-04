import { t, type Dictionary } from "intlayer";

/**
 * 审计日志动作词表字典（admin-audit-action-labels）。
 *
 * 审计动作串规范为 `<资源>.<动词>`（见 `src/data/audit-logs.ts` 的
 * `normalizeAuditAction`）。页面按「资源 · 动词」拼接展示；词表缺失时
 * 回退原始动作串，因此这里只需覆盖库内实际出现的取值。
 */
const adminAuditActionLabels = {
  key: "admin-audit-action-labels",
  content: {
    resource: {
      user: t({ "zh-CN": "用户", "zh-HK": "用戶", en: "User" }),
      role: t({ "zh-CN": "角色", "zh-HK": "角色", en: "Role" }),
      organization: t({ "zh-CN": "组织", "zh-HK": "組織", en: "Organization" }),
      apikey: t({ "zh-CN": "API Key", "zh-HK": "API Key", en: "API Key" }),
      device: t({ "zh-CN": "设备", "zh-HK": "設備", en: "Device" }),
      policy: t({ "zh-CN": "策略", "zh-HK": "策略", en: "Policy" }),
      "network-policy": t({ "zh-CN": "网络策略", "zh-HK": "網路策略", en: "Network Policy" }),
      notification: t({ "zh-CN": "消息通知", "zh-HK": "訊息通知", en: "Notification" }),
      oauth: t({ "zh-CN": "OAuth 认证", "zh-HK": "OAuth 認證", en: "OAuth Provider" }),
      sms: t({ "zh-CN": "短信服务", "zh-HK": "簡訊服務", en: "SMS Service" }),
      email: t({ "zh-CN": "邮件配置", "zh-HK": "郵件設定", en: "Email Config" }),
      entry: t({ "zh-CN": "内容条目", "zh-HK": "內容條目", en: "Content Entry" }),
      invitation: t({ "zh-CN": "邀请", "zh-HK": "邀請", en: "Invitation" }),
      member: t({ "zh-CN": "成员", "zh-HK": "成員", en: "Member" }),
      stats: t({ "zh-CN": "统计", "zh-HK": "統計", en: "Statistics" }),
      diagnostics: t({ "zh-CN": "诊断包", "zh-HK": "診斷包", en: "Diagnostics Bundle" }),
      system: t({ "zh-CN": "系统设置", "zh-HK": "系統設定", en: "System Settings" }),
      content: t({ "zh-CN": "内容管理", "zh-HK": "內容管理", en: "Content" }),
      banner: t({ "zh-CN": "Banner", "zh-HK": "Banner", en: "Banner" }),
      announcement: t({ "zh-CN": "公告", "zh-HK": "公告", en: "Announcement" }),
      "rule-data": t({ "zh-CN": "规则数据", "zh-HK": "規則資料", en: "Rule Data" }),
      legacy: t({ "zh-CN": "历史记录", "zh-HK": "歷史記錄", en: "Legacy Record" }),
    },
    verb: {
      create: t({ "zh-CN": "创建", "zh-HK": "建立", en: "Create" }),
      update: t({ "zh-CN": "更新", "zh-HK": "更新", en: "Update" }),
      delete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
      rename: t({ "zh-CN": "重命名", "zh-HK": "重新命名", en: "Rename" }),
      deactivate: t({ "zh-CN": "停用", "zh-HK": "停用", en: "Deactivate" }),
      activate: t({ "zh-CN": "启用", "zh-HK": "啟用", en: "Activate" }),
      suspend: t({ "zh-CN": "冻结", "zh-HK": "凍結", en: "Suspend" }),
      resume: t({ "zh-CN": "解冻", "zh-HK": "解凍", en: "Resume" }),
      upload: t({ "zh-CN": "上传", "zh-HK": "上傳", en: "Upload" }),
      purge: t({ "zh-CN": "清理", "zh-HK": "清理", en: "Purge" }),
      send: t({ "zh-CN": "发送", "zh-HK": "發送", en: "Send" }),
      renew: t({ "zh-CN": "续期", "zh-HK": "續期", en: "Renew" }),
      revoke: t({ "zh-CN": "吊销", "zh-HK": "撤銷", en: "Revoke" }),
      unbind: t({ "zh-CN": "解绑", "zh-HK": "解綁", en: "Unbind" }),
      "force-logout": t({ "zh-CN": "强制下线", "zh-HK": "強制登出", en: "Force Sign-out" }),
      "apply-report": t({ "zh-CN": "上报应用结果", "zh-HK": "上報套用結果", en: "Apply Report" }),
      "change-email": t({ "zh-CN": "修改邮箱", "zh-HK": "修改郵箱", en: "Change Email" }),
      "change-password": t({
        "zh-CN": "修改password",
        "zh-HK": "修改password",
        en: "Change Password",
      }),
      "reset-password": t({
        "zh-CN": "重置password",
        "zh-HK": "重設password",
        en: "Reset Password",
      }),
      login: t({ "zh-CN": "登录", "zh-HK": "登入", en: "Sign In" }),
      logout: t({ "zh-CN": "登出", "zh-HK": "登出", en: "Sign Out" }),
      "aggregate-purge": t({ "zh-CN": "聚合清理", "zh-HK": "聚合清理", en: "Aggregate Purge" }),
      "aggregate-upload": t({ "zh-CN": "聚合上传", "zh-HK": "聚合上傳", en: "Aggregate Upload" }),
      "bundle-upload": t({ "zh-CN": "诊断包上传", "zh-HK": "診斷包上傳", en: "Bundle Upload" }),
    },
  },
} satisfies Dictionary;

export default adminAuditActionLabels;
