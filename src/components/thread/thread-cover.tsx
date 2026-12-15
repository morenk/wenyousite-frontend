/** 列表封面使用服务端确认的静态首帧，可见项按需挂载动画。 */
"use client";

import { getMediaDisplayUrl } from "@/lib/media-display";
import { useState, type ImgHTMLAttributes } from "react";
import { Button } from "@/components/ui/button";
import { ImageIcon } from "lucide-react";
import type { components } from "@/api/types";
import { useCoverPlayback } from "@/hooks/use-cover-playback";
import { selectThreadCoverPreview } from "@/lib/thread-cover-preview";
import { cn } from "@/lib/utils";

type CoverMedia = components["schemas"]["ThreadCoverMediaResponseDto"];
interface ThreadCoverProps {
  image?: string | null;
  media?: CoverMedia | null;
  className?: string;
  prioritizePoster?: boolean;
}

function CoverImage(props: ImgHTMLAttributes<HTMLImageElement>) {
  // eslint-disable-next-line @next/next/no-img-element -- 原生图片保留GIF/WebP自身动画循环，CDN跨域无需额外fetch。
  return <img alt="" aria-hidden="true" loading="lazy" decoding="async" draggable={false} referrerPolicy="no-referrer" {...props} />;
}

export function ThreadCover({ image, media, className, prioritizePoster }: ThreadCoverProps) {
  const original = image?.trim() ?? "";
  if (!original) return null;
  const descriptor = media?.url === original ? media : null;
  // 防御不一致的响应：动画原图不能冒充静态poster。
  const poster = descriptor?.posterUrl && !(descriptor.animated === true && descriptor.posterUrl === original)
    ? descriptor.posterUrl : null;
  const identity = JSON.stringify([original, poster, descriptor?.animated, descriptor?.previewVariants, descriptor?.display]);
  // 切换资源时连同加载和失败记录一起换掉，不把之前的失败带回同一 URL。
  return <CoverResource key={identity} identity={identity} original={original} descriptor={descriptor}
    poster={poster} className={className} prioritizePoster={prioritizePoster} />;
}

interface CoverResourceProps extends Pick<ThreadCoverProps, "className" | "prioritizePoster"> {
  identity: string;
  original: string;
  descriptor: CoverMedia | null;
  poster: string | null;
}

function CoverResource({ identity, original, descriptor, poster, className, prioritizePoster }: CoverResourceProps) {
  const [posterPhase, setPosterPhase] = useState<"loading" | "loaded" | "failed">("loading");
  const [failedAnimation, setFailedAnimation] = useState(false);
  const [loadedGeneration, setLoadedGeneration] = useState<number | null>(null);
  const showPoster = !!poster && posterPhase !== "failed";
  const { ref, active, size, generation } = useCoverPlayback(
    descriptor?.animated === true && !failedAnimation && (!!descriptor.display || posterPhase === "loaded"),
    identity,
  );

  const fullUrl = descriptor ? getMediaDisplayUrl(descriptor) : original;
  const playbackUrl = size ? selectThreadCoverPreview(descriptor?.previewVariants, size) ?? fullUrl : fullUrl;

  // 静态首帧在离屏和重入时复用，只有本轮动画加载成功后才隐藏它。
  const animationReady = active && loadedGeneration === generation;
  return <div ref={ref}
    className={cn("pointer-events-none relative mt-3 aspect-video w-1/2 overflow-hidden rounded-[var(--radius-compact)] bg-muted", className)}
    data-thread-cover="true" data-cover-url={original}>
    {showPoster ? (
      <CoverImage
        data-cover-poster
        src={poster}
        fetchPriority={prioritizePoster ? "high" : undefined}
        className={cn("h-full w-full object-cover", animationReady && "invisible")}
        onLoad={descriptor?.animated && !descriptor.display ? () => setPosterPhase("loaded") : undefined}
        onError={() => setPosterPhase("failed")}
      />
    ) : !active && (
      <span className="flex h-full items-center justify-center text-muted-foreground" aria-hidden="true"><ImageIcon className="size-6" /></span>
    )}
    {active && generation !== undefined && (
      <CoverImage
        key={generation}
        data-cover-animation
        src={playbackUrl}
        loading="eager"
        onLoad={() => setLoadedGeneration(generation)}
        onError={() => setFailedAnimation(true)}
        className={cn("absolute inset-0 h-full w-full object-cover", !animationReady && "invisible")}
      />
    )}
    {failedAnimation && <Button type="button" variant="secondary" size="sm" className="pointer-events-auto absolute inset-x-2 bottom-2" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setFailedAnimation(false); }}>重试封面动图</Button>}
    {descriptor?.animated === true && !failedAnimation && <span className="absolute bottom-2 right-2 rounded-full bg-background/90 px-1.5 py-0.5 text-xs text-foreground" aria-hidden="true">动图</span>}
  </div>;
}
