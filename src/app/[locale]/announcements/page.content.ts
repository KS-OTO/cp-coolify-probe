import { t, type Dictionary } from "intlayer";

/**
 * 公开公告列表/详情字典（announcements）。
 */
const announcementsContent = {
  key: "announcements",
  content: t({
    "zh-CN": {
      title: "平台公告",
      description: "平台公告、版本更新与规则调整公示",
      empty: "暂无公告",
      back: "返回公告列表",
      publishedAt: "发布于 {date}",
      pinned: "置顶",
      "type.alert": "公告",
      "type.rich": "公告",
    },
    "zh-HK": {
      title: "平台公告",
      description: "平台公告、版本更新與規則調整公示",
      empty: "暫無公告",
      back: "返回公告列表",
      publishedAt: "發佈於 {date}",
      pinned: "置頂",
      "type.alert": "公告",
      "type.rich": "公告",
    },
    en: {
      title: "Announcements",
      description: "Platform announcements, release notes and policy updates",
      empty: "No announcements yet",
      back: "Back to announcements",
      publishedAt: "Published {date}",
      pinned: "Pinned",
      "type.alert": "Notice",
      "type.rich": "Announcement",
    },
  }),
} satisfies Dictionary;

export default announcementsContent;
