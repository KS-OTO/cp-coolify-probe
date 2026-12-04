/**
 * 公告站内路径（展示端单源）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §4.4
 *
 * - 公告条（announcement-bar）与 Banner 公告跳转（banner-carousel）共用，
 *   避免硬编码 URL 漂移（OCR low）
 */
export function announcementDetailPath(id: string): string {
  return `/announcements/${id}`;
}
