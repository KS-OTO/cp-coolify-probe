import { t, type Dictionary } from "intlayer";

/**
 * 语义组件字典（semantic）。
 *
 * 覆盖 EmptyState / LoadingState / StatusTag 三组件的默认文案：
 * - `semantic.empty*` / `semantic.noResult*` / `semantic.forbidden*` / `semantic.error*`：
 *   空状态四类型的标题与描述
 * - `semantic.loading`：加载中提示
 * - `semantic.retry`：错误态重试按钮文案
 * - `semantic.status*`：StatusTag 五种业务状态的默认文本
 *
 * 消费方式：client 组件内 `useIntlayer("semantic")`，以扁平 key 读取；
 * 调用方可通过各组件的 `texts` prop 覆盖默认值。
 */
const semanticContent = {
  key: "semantic",
  content: t({
    "zh-CN": {
      "semantic.emptyTitle": "暂无数据",
      "semantic.emptyDescription": "暂无可用数据，请稍后重试",
      "semantic.noResultTitle": "未找到匹配结果",
      "semantic.noResultDescription": "请尝试调整筛选条件",
      "semantic.forbiddenTitle": "暂无权限",
      "semantic.forbiddenDescription": "请联系管理员开通权限",
      "semantic.errorTitle": "加载失败",
      "semantic.errorDescription": "网络异常，请稍后重试",
      "semantic.loading": "加载中...",
      "semantic.retry": "重试",
      "semantic.statusRunning": "进行中",
      "semantic.statusError": "失败",
      "semantic.statusDisabled": "已禁用",
      "semantic.statusPending": "待处理",
      "semantic.statusSuccess": "成功",
    },
    "zh-HK": {
      "semantic.emptyTitle": "暫無數據",
      "semantic.emptyDescription": "暫無可用數據，請稍後重試",
      "semantic.noResultTitle": "未找到匹配結果",
      "semantic.noResultDescription": "請嘗試調整篩選條件",
      "semantic.forbiddenTitle": "暫無權限",
      "semantic.forbiddenDescription": "請聯繫管理員開通權限",
      "semantic.errorTitle": "載入失敗",
      "semantic.errorDescription": "網絡異常，請稍後重試",
      "semantic.loading": "載入中...",
      "semantic.retry": "重試",
      "semantic.statusRunning": "進行中",
      "semantic.statusError": "失敗",
      "semantic.statusDisabled": "已停用",
      "semantic.statusPending": "待處理",
      "semantic.statusSuccess": "成功",
    },
    en: {
      "semantic.emptyTitle": "No data",
      "semantic.emptyDescription": "No data available, please try again later",
      "semantic.noResultTitle": "No matching results",
      "semantic.noResultDescription": "Try adjusting your filters",
      "semantic.forbiddenTitle": "No permission",
      "semantic.forbiddenDescription": "Contact an administrator to grant access",
      "semantic.errorTitle": "Failed to load",
      "semantic.errorDescription": "Network error, please try again later",
      "semantic.loading": "Loading...",
      "semantic.retry": "Retry",
      "semantic.statusRunning": "In Progress",
      "semantic.statusError": "Failed",
      "semantic.statusDisabled": "Disabled",
      "semantic.statusPending": "Pending",
      "semantic.statusSuccess": "Success",
    },
  }),
} satisfies Dictionary;

export default semanticContent;
