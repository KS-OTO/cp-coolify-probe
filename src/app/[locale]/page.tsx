import { AnnouncementBar } from "@/components/content/announcement-bar";
import { BannerCarousel } from "@/components/content/banner-carousel";
import { HomeHero } from "@/components/content/home-hero";
import PublicLayout from "@/components/layout/PublicLayout";
import { getBarAnnouncement, getPlacementByCode, listVisibleBanners } from "@/data/content";

/**
 * 首页（P01）— Server 容器。
 *
 * 用户故事：US-10（首页轮播）、US-13（公告条）。
 *
 * - 公告条：web 渠道 + 匿名角色（服务端过滤，SSR）
 * - 轮播：web_home_top 运营位启用且渠道匹配时渲染（运营位/内容停用即整体降级为空）
 * - Landing 内容区：HomeHero（client，认证 CTA）
 */
export default async function HomePage() {
  // 并行化（前端审查 P1）：placement 与 announcement 无数据依赖（跨洋 DB 各 ~1s RTT），
  // 串行 ≈ 3s 纯等待；banners 依赖 placement.id 只能串在其后（2 RTT 封顶）
  const [homePlacement, announcement] = await Promise.all([
    getPlacementByCode("web_home_top"),
    // oxlint-disable-next-line react/purity -- 服务端组件：按请求时间过滤可见公告
    getBarAnnouncement("web", null, new Date()),
  ]);
  const banners = homePlacement
    ? // oxlint-disable-next-line react/purity -- 服务端组件：按请求时间过滤可见横幅
      await listVisibleBanners("web", null, new Date(), homePlacement.id)
    : [];

  return (
    <PublicLayout>
      <AnnouncementBar announcement={announcement} />
      {homePlacement && banners.length > 0 ? (
        <div className="mx-auto w-full max-w-4xl px-4 pt-6">
          <BannerCarousel banners={banners} />
        </div>
      ) : null}
      <HomeHero />
    </PublicLayout>
  );
}
