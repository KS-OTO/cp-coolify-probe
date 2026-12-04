"use client";

import { useSyncExternalStore, useState } from "react";

import { ImageOff } from "lucide-react";

import { shouldUseVideo } from "@/lib/content/consumption";

// oxlint-disable jsx-a11y/prefer-tag-over-role -- 失败态占位无可用图片资源，role="img" + aria-label 是装饰性替代语义的标准写法

/** navigator.connection 类型安全包装（部分浏览器不支持） */
interface ConnectionLike {
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getConnection(): ConnectionLike | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { connection?: ConnectionLike }).connection ?? null;
}

/** 无事件订阅（useSyncExternalStore 仅用于区分 SSR/客户端快照） */
const emptySubscribe = (): (() => void) => () => {};

/** 网络判定（仅挂载后有效）：省流/弱网 → 静态图；4g+ → 视频 */
function isVideoActiveOnNetwork(
  mediaType: "image" | "video" | null | undefined,
  mediaUrl: string | null | undefined,
  mediaFailed: boolean,
): boolean {
  if (mediaType !== "video" || !mediaUrl || mediaFailed) return false;
  const conn = getConnection();
  return shouldUseVideo({ effectiveType: conn?.effectiveType, saveData: conn?.saveData });
}

/** 静态图失败占位 */
function renderFallback(className: string | undefined, alt: string) {
  return (
    <div
      className={`flex items-center justify-center bg-muted text-muted-foreground ${className ?? ""}`}
      role="img"
      aria-label={alt}
    >
      <ImageOff className="size-8" aria-hidden="true" />
    </div>
  );
}

/** 视频形态（preload=none，仅判定可播放才请求） */
function renderVideo(
  mediaUrl: string | null | undefined,
  imageUrl: string,
  className: string | undefined,
  alt: string,
  onError: () => void,
) {
  return (
    // eslint-disable-next-line jsx-a11y/media-has-caption -- 运营 Banner 视频无对白
    <video
      src={mediaUrl ?? undefined}
      poster={imageUrl}
      preload="none"
      autoPlay
      muted
      loop
      playsInline
      className={className}
      aria-label={alt}
      onError={onError}
    />
  );
}

/** 动态图（gif/webp）或静态图 */
function renderImage(
  mediaType: "image" | "video" | null | undefined,
  mediaUrl: string | null | undefined,
  mediaFailed: boolean,
  imageUrl: string,
  alt: string,
  className: string | undefined,
  onError: () => void,
) {
  const src = mediaType === "image" && mediaUrl && !mediaFailed ? mediaUrl : imageUrl;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 外部 https 图片经 CSP 放行；next/image 需 remotePatterns 配置，MVP 用原生 img
    <img src={src} alt={alt} loading="lazy" className={className} onError={onError} />
  );
}

/**
 * 媒体渲染（静态图/动图/视频 + 网络降级 + onError 占位，对齐 IMG-008）。
 *
 * 用户故事：US-10/19（Banner 多形态媒体与降级）。
 *
 * - shouldUseVideo 判定（省流/弱网 → 静态图；4g+ → 视频），每次渲染实时读取
 *   navigator.connection（无状态缓存，规避连接变化陈旧值）
 * - 视频加载失败/不支持 → 降级静态图；静态图失败 → 占位图标
 * - 视频 preload=none（仅判定可播放时才请求）
 */
export function BannerImage({
  imageUrl,
  mediaUrl,
  mediaType,
  alt,
  className,
}: {
  /** 静态图 https 地址（必填兜底） */
  imageUrl: string;
  /** 动态图/视频地址（可选） */
  mediaUrl?: string | null;
  /** 动态媒体类型 */
  mediaType?: "image" | "video" | null;
  /** 无障碍文本 */
  alt: string;
  /** 附加类名 */
  className?: string;
}) {
  const [mediaFailed, setMediaFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  // 首帧恒为静态图：与 SSR 输出一致，规避 hydration mismatch（OCR medium）；
  // useSyncExternalStore 替代 effect 内 setState：服务端快照 false、客户端
  // 挂载后 true（react-doctor：避免 no-adjust-state-on-prop-change / no-flicker）
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const prefersVideo = mounted && isVideoActiveOnNetwork(mediaType, mediaUrl, mediaFailed);

  if (imageFailed) return renderFallback(className, alt);
  if (prefersVideo)
    return renderVideo(mediaUrl, imageUrl, className, alt, () => setMediaFailed(true));
  return renderImage(mediaType, mediaUrl, mediaFailed, imageUrl, alt, className, () =>
    setImageFailed(true),
  );
}
