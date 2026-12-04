import { t, type Dictionary } from "intlayer";

/**
 * 全局 404 兜底页字典：状态标签、标题、说明与操作按钮文案。
 *
 * 字典 key：`not-found`（全局唯一，见 i18n 字典注册表）。
 * 消费方式：app 级 Server Component（无 params）中通过
 * `getLocale()`（next-intlayer/server）取当前 locale，
 * 再以 `getIntlayer("not-found", locale)`（intlayer）读取字段。
 * `statusLabel` 为 HTTP 状态标签（辅助信息）；`title` 描述用户能理解的
 * 问题，不再把状态码当作标题。
 */
const content = {
  key: "not-found",
  content: t({
    "zh-CN": {
      statusLabel: "错误 404",
      title: "找不到这个页面",
      description: "链接可能已失效、页面已移动，或地址输入有误。",
      backHome: "返回首页",
      goDashboard: "前往控制台",
      supportHint: "如果你认为这是系统问题，请联系支持团队。",
    },
    "zh-HK": {
      statusLabel: "錯誤 404",
      title: "找不到這個頁面",
      description: "連結可能已失效、頁面已移動，或網址輸入有誤。",
      backHome: "返回首頁",
      goDashboard: "前往控制台",
      supportHint: "如果你認為這是系統問題，請聯絡支援團隊。",
    },
    en: {
      statusLabel: "Error 404",
      title: "This page can't be found",
      description:
        "The link may have expired, the page may have moved, or the address may be incorrect.",
      backHome: "Back to home",
      goDashboard: "Go to dashboard",
      supportHint: "If you think this is a system issue, contact support.",
    },
  }),
} satisfies Dictionary;

export default content;
