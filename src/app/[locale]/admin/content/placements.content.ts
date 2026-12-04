import { t, type Dictionary } from "intlayer";

/**
 * 运营位名称与尺寸提示字典（placements）。
 *
 * 运营位 name 字段存字典 key（如 web_home_top），此处三语翻译。
 */
const placementsContent = {
  key: "placements",
  content: t({
    "zh-CN": {
      web_home_top: "公开首页顶部轮播",
      app_home_banner: "APP 首页轮播",
      app_center_banner: "APP 内页运营位",
      sizeHint: "建议尺寸：{width} × {height}",
      mediaHint: "媒体模式：{mode}",
      mediaImage: "仅静态图",
      mediaImageVideo: "静态图 + 动图/视频",
    },
    "zh-HK": {
      web_home_top: "公開首頁頂部輪播",
      app_home_banner: "APP 首頁輪播",
      app_center_banner: "APP 內頁營運位",
      sizeHint: "建議尺寸：{width} × {height}",
      mediaHint: "媒體模式：{mode}",
      mediaImage: "僅靜態圖",
      mediaImageVideo: "靜態圖 + 動圖/影片",
    },
    en: {
      web_home_top: "Public Home Top Carousel",
      app_home_banner: "APP Home Banner",
      app_center_banner: "APP In-page Banner",
      sizeHint: "Recommended size: {width} × {height}",
      mediaHint: "Media mode: {mode}",
      mediaImage: "Image only",
      mediaImageVideo: "Image + motion/video",
    },
  }),
} satisfies Dictionary;

export default placementsContent;
