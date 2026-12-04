import { t, type Dictionary } from "intlayer";

/**
 * 短信通道管理页字典（admin-sms）。
 *
 * 覆盖供应商列表、表单字段（签名/模板/密钥只写）、启用切换与测试发送的
 * 三语文案；错误码文案与 `SmsDeliveryErrorCode` 一一映射。
 */
const adminSmsContent = {
  key: "admin-sms",
  content: {
    title: t({ "zh-CN": "短信通道", "zh-HK": "短訊通道", en: "SMS Channel" }),
    description: t({
      "zh-CN": "配置手机号绑定使用的短信供应商（阿里云）、签名与模板，并测试发送",
      "zh-HK": "配置手機號綁定使用的短訊供應商（阿里雲）、簽名與範本，並測試發送",
      en: "Configure the SMS provider (Alibaba Cloud), signature and template used for phone binding",
    }),
    listTitle: t({ "zh-CN": "供应商列表", "zh-HK": "供應商列表", en: "Providers" }),
    empty: t({
      "zh-CN": "尚未配置短信通道，请新增后启用",
      "zh-HK": "尚未配置短訊通道，請新增後啟用",
      en: "No SMS channel yet — add one and enable it",
    }),
    enabled: t({ "zh-CN": "生效中", "zh-HK": "生效中", en: "Active" }),
    disabled: t({ "zh-CN": "未启用", "zh-HK": "未啟用", en: "Inactive" }),
    enable: t({ "zh-CN": "启用", "zh-HK": "啟用", en: "Enable" }),
    disable: t({ "zh-CN": "停用", "zh-HK": "停用", en: "Disable" }),
    edit: t({ "zh-CN": "编辑", "zh-HK": "編輯", en: "Edit" }),
    delete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    deleteConfirmTitle: t({
      "zh-CN": "删除短信通道？",
      "zh-HK": "刪除短訊通道？",
      en: "Delete this SMS channel?",
    }),
    deleteConfirmDescription: t({
      "zh-CN": "删除后不可恢复，密钥与配置将一并移除；请确认该通道已停用",
      "zh-HK": "刪除後不可復原，密鑰與配置將一併移除；請確認該通道已停用",
      en: "This cannot be undone — the secret and configuration are removed. Make sure the channel is inactive first.",
    }),
    deleted: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    create: t({ "zh-CN": "新增供应商", "zh-HK": "新增供應商", en: "Add provider" }),
    formCreateTitle: t({
      "zh-CN": "新增短信供应商",
      "zh-HK": "新增短訊供應商",
      en: "New SMS provider",
    }),
    formEditTitle: t({
      "zh-CN": "编辑短信供应商",
      "zh-HK": "編輯短訊供應商",
      en: "Edit SMS provider",
    }),
    fieldName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    fieldEndpoint: t({ "zh-CN": "端点", "zh-HK": "端點", en: "Endpoint" }),
    fieldAccessKeyId: t({ "zh-CN": "AccessKey ID", "zh-HK": "AccessKey ID", en: "AccessKey ID" }),
    fieldSecret: t({
      "zh-CN": "AccessKey Secret",
      "zh-HK": "AccessKey Secret",
      en: "AccessKey Secret",
    }),
    fieldSecretHint: t({
      "zh-CN": "留空表示保持现有密钥；密钥加密存储，永不回显",
      "zh-HK": "留空表示保持現有密鑰；密鑰加密存儲，永不回顯",
      en: "Leave blank to keep the current secret; secrets are encrypted and never shown again",
    }),
    fieldSecretConfigured: t({
      "zh-CN": "密钥已配置",
      "zh-HK": "密鑰已配置",
      en: "Secret configured",
    }),
    fieldSignName: t({ "zh-CN": "短信签名", "zh-HK": "短訊簽名", en: "Sign name" }),
    fieldTemplateCode: t({ "zh-CN": "模板 CODE", "zh-HK": "範本 CODE", en: "Template code" }),
    fieldScenario: t({ "zh-CN": "首选场景", "zh-HK": "首選場景", en: "Scenario" }),
    fieldMethod: t({ "zh-CN": "请求方法", "zh-HK": "請求方法", en: "HTTP method" }),
    fieldPriority: t({ "zh-CN": "排序权重", "zh-HK": "排序權重", en: "Priority" }),
    scenarioLogin: t({ "zh-CN": "登录", "zh-HK": "登入", en: "Sign-in" }),
    scenarioVerify: t({ "zh-CN": "验证/绑定", "zh-HK": "驗證/綁定", en: "Verify" }),
    scenarioChangePhone: t({ "zh-CN": "换绑", "zh-HK": "換綁", en: "Change phone" }),
    scenarioReset: t({ "zh-CN": "重置密码", "zh-HK": "重設密碼", en: "Password reset" }),
    save: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    saving: t({ "zh-CN": "保存中…", "zh-HK": "儲存中…", en: "Saving…" }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    testPhoneLabel: t({
      "zh-CN": "测试手机号",
      "zh-HK": "測試手機號",
      en: "Test phone number",
    }),
    testSend: t({ "zh-CN": "发送测试短信", "zh-HK": "發送測試短訊", en: "Send test SMS" }),
    testSending: t({ "zh-CN": "发送中…", "zh-HK": "發送中…", en: "Sending…" }),
    testSent: t({
      "zh-CN": "测试短信已提交，请查看手机",
      "zh-HK": "測試短訊已提交，請查看手機",
      en: "Test SMS submitted — check the phone",
    }),
    saved: t({ "zh-CN": "已保存", "zh-HK": "已儲存", en: "Saved" }),
    activated: t({
      "zh-CN": "已切换生效通道",
      "zh-HK": "已切換生效通道",
      en: "Active channel updated",
    }),
    loadFailed: t({ "zh-CN": "加载失败", "zh-HK": "載入失敗", en: "Failed to load" }),
    invalidInput: t({
      "zh-CN": "请检查必填项与手机号格式",
      "zh-HK": "請檢查必填項與手機號格式",
      en: "Check required fields and the phone number format",
    }),
    errInvalidPhone: t({
      "zh-CN": "手机号格式不正确",
      "zh-HK": "手機號格式不正確",
      en: "Invalid phone number",
    }),
    errNoActiveProvider: t({
      "zh-CN": "未启用任何短信通道",
      "zh-HK": "未啟用任何短訊通道",
      en: "No active SMS channel",
    }),
    errProviderRejected: t({
      "zh-CN": "供应商拒绝：请检查签名、模板与账户余额",
      "zh-HK": "供應商拒絕：請檢查簽名、範本與帳戶餘額",
      en: "Provider rejected the request — check signature, template and balance",
    }),
    errRateLimited: t({
      "zh-CN": "供应商限流，请稍后重试",
      "zh-HK": "供應商限流，請稍後重試",
      en: "Provider rate limit — retry later",
    }),
    errNetwork: t({
      "zh-CN": "网络异常，无法连接短信网关",
      "zh-HK": "網絡異常，無法連接短訊網關",
      en: "Network error reaching the SMS gateway",
    }),
    errCredential: t({
      "zh-CN": "密钥解密失败，请重新填写 AccessKey Secret",
      "zh-HK": "密鑰解密失敗，請重新填寫 AccessKey Secret",
      en: "Secret decryption failed — re-enter the AccessKey Secret",
    }),
    errEndpoint: t({
      "zh-CN": "端点不可用（必须是公网 HTTPS 主机名）",
      "zh-HK": "端點不可用（必須是公網 HTTPS 主機名）",
      en: "Endpoint rejected — must be a public HTTPS host name",
    }),
    errGeneric: t({
      "zh-CN": "操作失败，请稍后重试",
      "zh-HK": "操作失敗，請稍後重試",
      en: "Operation failed — try again later",
    }),
  },
} satisfies Dictionary;

export default adminSmsContent;
