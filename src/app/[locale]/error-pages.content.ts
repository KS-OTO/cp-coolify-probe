import { t, type Dictionary } from "intlayer";

/**
 * 错误页字典（error-pages）。
 *
 * 覆盖 403 无权限页（forbidden.tsx）、根级错误边界（error.tsx）、系统维护页
 * （maintenance/page.tsx）与共享错误状态族（ErrorState 组件）的标题、描述与
 * 操作按钮文案。
 *
 * 消费方式：app 级 Server Component 中通过 `getLocale()`（next-intlayer/server）
 * 取当前 locale，再以 `getIntlayer("error-pages", locale)`（intlayer）读取字段；
 * client 错误边界（error.tsx）经 `useIntlayer("error-pages")` 读取。
 */
const errorPagesContent = {
  key: "error-pages",
  content: t({
    "zh-CN": {
      forbiddenStatusLabel: "错误 403",
      forbiddenTitle: "没有访问权限",
      forbiddenDescription: "您没有访问此页面的权限，请返回或联系管理员。",
      maintenanceStatusLabel: "维护中",
      maintenanceTitle: "系统维护中",
      maintenanceDescription: "我们正在升级系统，请稍后再试",
      pageErrorStatusLabel: "错误 500",
      pageErrorTitle: "页面出错了",
      pageErrorDescription: "抱歉，页面加载失败，请重试",
      pageErrorRetry: "重试",
      backHome: "返回首页",
      goDashboard: "前往控制台",
    },
    "zh-HK": {
      forbiddenStatusLabel: "錯誤 403",
      forbiddenTitle: "沒有訪問權限",
      forbiddenDescription: "您沒有訪問此頁面的權限，請返回或聯絡管理員。",
      maintenanceStatusLabel: "維護中",
      maintenanceTitle: "系統維護中",
      maintenanceDescription: "我們正在升級系統，請稍後再試",
      pageErrorStatusLabel: "錯誤 500",
      pageErrorTitle: "頁面出錯了",
      pageErrorDescription: "抱歉，頁面載入失敗，請重試",
      pageErrorRetry: "重試",
      backHome: "返回首頁",
      goDashboard: "前往控制台",
    },
    en: {
      forbiddenStatusLabel: "Error 403",
      forbiddenTitle: "No Access",
      forbiddenDescription:
        "You do not have permission to access this page. Go back or contact an administrator.",
      maintenanceStatusLabel: "Maintenance",
      maintenanceTitle: "Under Maintenance",
      maintenanceDescription: "We are upgrading the system, please try again later",
      pageErrorStatusLabel: "Error 500",
      pageErrorTitle: "Something went wrong",
      pageErrorDescription: "Sorry, the page failed to load. Please try again.",
      pageErrorRetry: "Retry",
      backHome: "Back to Home",
      goDashboard: "Go to dashboard",
    },
  }),
} satisfies Dictionary;

export default errorPagesContent;
