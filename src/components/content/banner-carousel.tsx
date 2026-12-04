"use client";

import { useRouter } from "next/navigation";
import { type RefObject, useCallback, useEffect, useRef } from "react";

import { getLocalizedUrl } from "intlayer";
import { useLocale } from "next-intlayer";

import { BannerImage } from "@/components/content/banner-image";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  useCarouselApi,
} from "@/components/ui/carousel";
import { announcementDetailPath } from "@/lib/content/announcement-paths";

/** 轮播 Banner 数据（公开 DTO 最小形状） */
export interface CarouselBanner {
  id: string;
  title: string;
  imageUrl: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string | null;
  linkTarget: "_self" | "_blank";
}

/** 客户端 https 兜底校验（服务端净化是第一道，此处防深度防御缺口；OCR security） */
const isHttps = (value: string | null): value is string =>
  value !== null && /^https:\/\//i.test(value);

/** 处理点击跳转（四型） */
function navigateBanner(
  banner: CarouselBanner,
  router: ReturnType<typeof useRouter>,
  locale: string,
): void {
  if (banner.linkType === "url" && isHttps(banner.linkValue)) {
    if (banner.linkTarget === "_blank") {
      window.open(banner.linkValue, "_blank", "noopener,noreferrer");
    } else {
      window.location.href = banner.linkValue;
    }
  } else if (banner.linkType === "internal" && banner.linkValue) {
    router.push(getLocalizedUrl(banner.linkValue, locale));
  } else if (banner.linkType === "announcement" && banner.linkValue) {
    router.push(getLocalizedUrl(announcementDetailPath(banner.linkValue), locale));
  }
}

/** 单个轮播幻灯片（图片 + 点击跳转） */
function BannerSlide({ banner, onClick }: { banner: CarouselBanner; onClick: () => void }) {
  return (
    <CarouselItem>
      <button
        type="button"
        onClick={onClick}
        className="group relative block aspect-[16/6] w-full overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:aspect-[16/6]"
        aria-label={banner.title}
      >
        <BannerImage
          imageUrl={banner.imageUrl}
          mediaUrl={banner.mediaUrl}
          mediaType={banner.mediaType}
          alt={banner.title}
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        />
      </button>
    </CarouselItem>
  );
}

/** 自动轮播控制句柄（轨道创建，轮播根节点事件调用） */
interface CarouselControls {
  pause: () => void;
  resume: () => void;
}

/**
 * 公开首页 Banner 轮播（web_home_top 运营位）。
 *
 * 用户故事：US-10（首页轮播）、US-18（跳转四型）、US-19（网络降级）。
 *
 * - shadcn Carousel（embla 手势）+ 3s 自动轮播（悬停暂停，对齐 IMG-004/005）
 * - 跳转：url（_self/_blank + rel=noopener）/ internal（站内路径）/ announcement（公告详情）
 */
export function BannerCarousel({ banners }: { banners: CarouselBanner[] }) {
  // 悬停事件必须挂在轮播根节点（含两侧箭头），控制函数由轨道登记
  const controlsRef = useRef<CarouselControls | null>(null);
  if (banners.length === 0) return null;

  return (
    <Carousel
      className="w-full"
      onMouseEnter={() => controlsRef.current?.pause()}
      onMouseLeave={() => controlsRef.current?.resume()}
    >
      <BannerCarouselTrack banners={banners} controlsRef={controlsRef} />
    </Carousel>
  );
}

/**
 * 轮播轨道：位于 `<Carousel>` 子树内，按需读取 embla 实例驱动自动轮播
 * （替代旧 `setApi` 回推，避免子级 effect 向父级推送数据）。
 */
function BannerCarouselTrack({
  banners,
  controlsRef,
}: {
  banners: CarouselBanner[];
  controlsRef: RefObject<CarouselControls | null>;
}) {
  const { locale } = useLocale();
  const router = useRouter();
  const carouselApi = useCarouselApi();
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const start = useCallback(() => {
    stop();
    timerRef.current = setInterval(() => {
      carouselApi?.scrollNext();
    }, 3000);
  }, [carouselApi, stop]);

  // 把暂停/恢复登记到父级 ref（只写 ref，不触发渲染）
  useEffect(() => {
    controlsRef.current = { pause: stop, resume: start };
  }, [controlsRef, start, stop]);

  useEffect(() => {
    // interval 直接挂在 timerRef（悬停 stop 可中断），cleanup 清定时器
    timerRef.current = setInterval(() => {
      carouselApi?.scrollNext();
    }, 3000);
    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [carouselApi]);

  return (
    <>
      <CarouselContent>
        {banners.map((banner) => (
          <BannerSlide
            key={banner.id}
            banner={banner}
            onClick={() => navigateBanner(banner, router, locale)}
          />
        ))}
      </CarouselContent>
      <CarouselPrevious className="left-2" />
      <CarouselNext className="right-2" />
    </>
  );
}
