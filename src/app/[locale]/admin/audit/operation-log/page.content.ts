import { t, type Dictionary } from "intlayer";

/**
 * 操作日志页字典（admin-operation-log）。
 *
 * 覆盖页面标题与列表列名。
 */
const adminOperationLogContent = {
  key: "admin-operation-log",
  content: {
    title: t({ "zh-CN": "操作日志", "zh-HK": "操作日誌", en: "Operation Logs" }),
    colUserId: t({ "zh-CN": "用户 ID", "zh-HK": "用戶 ID", en: "User ID" }),
    colOperator: t({ "zh-CN": "操作人", "zh-HK": "操作人", en: "Operator" }),
    colType: t({ "zh-CN": "操作类型", "zh-HK": "操作類型", en: "Operation Type" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    colTarget: t({ "zh-CN": "目标资源", "zh-HK": "目標資源", en: "Target Resource" }),
    colTargetId: t({ "zh-CN": "目标 ID", "zh-HK": "目標 ID", en: "Target ID" }),
    colSummary: t({ "zh-CN": "摘要", "zh-HK": "摘要", en: "Summary" }),
    colIp: t({ "zh-CN": "IP", "zh-HK": "IP", en: "IP" }),
    colRequestId: t({ "zh-CN": "请求 ID", "zh-HK": "請求 ID", en: "Request ID" }),
    colActorRole: t({ "zh-CN": "操作者角色", "zh-HK": "操作者角色", en: "Actor Role" }),
    colSource: t({ "zh-CN": "写入来源", "zh-HK": "寫入來源", en: "Source" }),
    colErrorCode: t({ "zh-CN": "错误码", "zh-HK": "錯誤碼", en: "Error Code" }),
    colMetadata: t({ "zh-CN": "元信息", "zh-HK": "元信息", en: "Metadata" }),
    colTime: t({ "zh-CN": "时间", "zh-HK": "時間", en: "Time" }),
    statusSuccess: t({ "zh-CN": "成功", "zh-HK": "成功", en: "Success" }),
    statusError: t({ "zh-CN": "失败", "zh-HK": "失敗", en: "Error" }),
    groupOperation: t({ "zh-CN": "操作信息", "zh-HK": "操作資訊", en: "Operation" }),
    groupTarget: t({ "zh-CN": "目标对象", "zh-HK": "目標對象", en: "Target" }),
    groupRequest: t({ "zh-CN": "请求信息", "zh-HK": "請求資訊", en: "Request" }),
    groupPayload: t({ "zh-CN": "载荷与元信息", "zh-HK": "載荷與元信息", en: "Payload & Metadata" }),
  },
} satisfies Dictionary;

export default adminOperationLogContent;
