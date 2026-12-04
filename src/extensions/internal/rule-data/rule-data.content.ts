/**
 * 「用户规则数据」Admin 视图三语字典（issue #110 §5.7，内部层 content）。
 *
 * 内部层 content 随域被导出排除——导出面无悬空 key。
 */
import { t, type Dictionary } from "intlayer";

const ruleDataAdminContent = {
  key: "rule-data-admin",
  content: {
    title: t({
      "zh-CN": "用户规则数据",
      "zh-HK": "用戶規則數據",
      en: "User Rule Data",
    }),
    statFiles: t({
      "zh-CN": "文件总数",
      "zh-HK": "文件總數",
      en: "Total files",
    }),
    statUsers: t({
      "zh-CN": "涉及用户数",
      "zh-HK": "涉及用戶數",
      en: "Users",
    }),
    statBytes: t({
      "zh-CN": "总占用大小",
      "zh-HK": "總佔用大小",
      en: "Total size",
    }),
    filterNameLabel: t({
      "zh-CN": "按文件名搜索",
      "zh-HK": "按文件名搜索",
      en: "Search by file name",
    }),
    colName: t({ "zh-CN": "文件名", "zh-HK": "文件名", en: "Name" }),
    colUser: t({ "zh-CN": "用户", "zh-HK": "用戶", en: "User" }),
    colSize: t({ "zh-CN": "大小", "zh-HK": "大小", en: "Size" }),
    colVersion: t({ "zh-CN": "版本", "zh-HK": "版本", en: "Version" }),
    colLines: t({ "zh-CN": "行数", "zh-HK": "行數", en: "Lines" }),
    colUpdatedAt: t({ "zh-CN": "更新时间", "zh-HK": "更新時間", en: "Updated" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    actionPreview: t({ "zh-CN": "预览", "zh-HK": "預覽", en: "Preview" }),
    actionDownload: t({ "zh-CN": "下载", "zh-HK": "下載", en: "Download" }),
    actionRemove: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    empty: t({
      "zh-CN": "暂无规则文件",
      "zh-HK": "暫無規則文件",
      en: "No rule files yet",
    }),
    emptyFiltered: t({
      "zh-CN": "无匹配结果",
      "zh-HK": "無匹配結果",
      en: "No matching results",
    }),
    loadMore: t({ "zh-CN": "加载更多", "zh-HK": "加載更多", en: "Load more" }),
    retry: t({ "zh-CN": "重试", "zh-HK": "重試", en: "Retry" }),
    errorLoad: t({
      "zh-CN": "加载失败",
      "zh-HK": "加載失敗",
      en: "Failed to load",
    }),
    errorDownload: t({
      "zh-CN": "下载失败",
      "zh-HK": "下載失敗",
      en: "Download failed",
    }),
    errorPreview: t({
      "zh-CN": "预览失败",
      "zh-HK": "預覽失敗",
      en: "Preview failed",
    }),
    errorRemove: t({
      "zh-CN": "删除失败",
      "zh-HK": "刪除失敗",
      en: "Delete failed",
    }),
    previewTruncated: t({
      "zh-CN": "仅预览前 50 行",
      "zh-HK": "僅預覽前 50 行",
      en: "Preview shows first 50 lines only",
    }),
    removeTitle: t({
      "zh-CN": "删除规则文件",
      "zh-HK": "刪除規則文件",
      en: "Delete rule file",
    }),
    removeHint: t({
      "zh-CN": "此操作不可恢复。输入文件名以确认删除：{name}",
      "zh-HK": "此操作不可恢復。輸入文件名以確認刪除：{name}",
      en: "This cannot be undone. Type the file name to confirm: {name}",
    }),
    removeInputLabel: t({
      "zh-CN": "文件名确认",
      "zh-HK": "文件名確認",
      en: "File name confirmation",
    }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    toastRemoved: t({
      "zh-CN": "已删除",
      "zh-HK": "已刪除",
      en: "Deleted",
    }),
  },
} satisfies Dictionary;

export default ruleDataAdminContent;
