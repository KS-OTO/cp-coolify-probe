import { t, type Dictionary } from "intlayer";

/**
 * 顶部公告条字典（announcement-bar）。
 */
const announcementBarContent = {
  key: "announcement-bar",
  content: t({
    "zh-CN": {
      closeLabel: "关闭公告",
    },
    "zh-HK": {
      closeLabel: "關閉公告",
    },
    en: {
      closeLabel: "Dismiss announcement",
    },
  }),
} satisfies Dictionary;

export default announcementBarContent;
