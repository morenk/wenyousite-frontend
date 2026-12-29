"use client";

import { getMediaDisplayUrl } from "@/lib/media-display";
import { memo, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { copyPlainText } from "@/lib/plain-text-clipboard";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ImageLightbox } from "@/components/shared/image-lightbox";
import { InternalReferenceLink } from "@/components/shared/internal-reference-link";
import { normalizeDirectMessageContent } from "@/lib/direct-message-content";
import { isRecalled } from "@/lib/direct-message";
import { formatDirectMessagePreview, formatInternalReferencePreview, tokenizeInternalReferenceText } from "@/lib/internal-reference";
import { messagePreview } from "@/lib/message-preview";
import { cn } from "@/lib/utils";
import type { DirectMessage } from "@/api/hooks/use-direct-messages";
import { SaveStickerButton } from "@/components/sticker/save-sticker-button";
import { getStickerDisplayUrl, STICKER_DISPLAY_STYLE } from "@/lib/sticker-display";

function ExternalTextLinks({ content }: { content: string }) {
  const parts = content.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, index) =>
        /^https?:\/\//.test(part) ? (
          <a
            key={`${part}-${index}`}
            href={part}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="underline underline-offset-2"
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

function DirectMessageText({ content, original }: { content: string; original: string }) {
  const [expanded, setExpanded] = useState(false);
  const [copying, setCopying] = useState(false);
  const textId = useId();
  const body = useRef<HTMLParagraphElement>(null);
  // 沿用系统通知的截断规则。先解析传送门，折叠态不暴露邀请和残缺链接。
  const preview = messagePreview(formatInternalReferencePreview(content, { redactInvites: true }));
  useLayoutEffect(() => {
    if (!expanded) return;
    // 虚拟列表量高后可能自动贴底。仅用户主动展开时，把超出上边界的首行带回消息区。
    const frame = requestAnimationFrame(() => {
      const text = body.current;
      const log = text?.closest<HTMLElement>('[role="log"]');
      if (!text || !log) return;
      const offset = text.getBoundingClientRect().top - log.getBoundingClientRect().top;
      if (offset < 0) log.scrollTop += offset - 8;
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded]);
  const copy = async () => {
    setCopying(true);
    const copied = await copyPlainText(original, { privateText: true });
    setCopying(false);
    if (copied) toast.success("已复制全文");
    else {
      setExpanded(true);
      toast.error("复制失败，请选中文字复制");
    }
  };
  return <>
    <p ref={body} id={textId} className="select-text whitespace-pre-wrap text-base leading-7 [overflow-wrap:anywhere]">
      {expanded || !preview ? <MessageLinks content={content} /> : preview}
    </p>
    {preview && (
      <div className="mt-1 flex flex-wrap gap-x-3 text-sm">
        <button type="button" aria-controls={textId} aria-expanded={expanded}
          className="min-h-9 font-medium underline-offset-4 hover:underline active:opacity-70 motion-safe:transition-opacity"
          onClick={() => setExpanded(value => !value)}>
          {expanded ? "收起" : "展开全文"}
        </button>
        <button type="button" className="min-h-9 underline-offset-4 hover:underline active:opacity-70 motion-safe:transition-opacity"
          onClick={copy} disabled={copying}>复制全文</button>
      </div>
    )}
  </>;
}

function MessageLinks({ content }: { content: string }) {
  return (
    <>
      {tokenizeInternalReferenceText(content).map((segment, index) =>
        segment.type === "portal" ? (
          <InternalReferenceLink
            key={`${segment.reference.href}-${index}`}
            href={segment.reference.href}
            label={segment.label}
          />
        ) : (
          <ExternalTextLinks key={index} content={segment.value} />
        ),
      )}
    </>
  );
}

interface DirectMessageBubbleProps {
  message: DirectMessage;
  mine: boolean;
  hideRequestImage?: boolean;
  canRecall?: boolean;
  onReply?: (messageId: string) => void;
  onRecall?: (messageId: string) => void;
  recalling?: boolean;
  onDiscardPending?: (messageId: string) => void;
}

export const DirectMessageBubble = memo(function DirectMessageBubble({
  message,
  mine,
  hideRequestImage = false,
  canRecall = false,
  onRecall,
  onReply,
  recalling = false,
  onDiscardPending,
}: DirectMessageBubbleProps) {
  const [imageRevealed, setImageRevealed] = useState(!hideRequestImage);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const recalled = isRecalled(message);
  const quote = !recalled && message.replyTo;
  const replyable = !!onReply && !message.deliveryState && !recalled;
  const sending = message.deliveryState === "sending";
  const uploading = message.deliveryState === "uploading";
  const failed = message.deliveryState === "failed";
  const pending = sending || uploading;
  const normalizedContent = message.content
    ? normalizeDirectMessageContent(message.content)
    : "";
  const pureSticker = !!message.sticker && !normalizedContent && !recalled && !quote;
  const media = message.sticker ?? message.media;
  const imageUrl = media ? getMediaDisplayUrl(media) : undefined;
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const isAnimatedGif = !!message.media?.animated
    || message.media?.contentType?.toLowerCase() === "image/gif"
    || !!imageUrl && /\.gif(?:[?#]|$)/iu.test(imageUrl);
  const displayImageUrl = imageUrl
    ? message.sticker
      ? getStickerDisplayUrl(message.sticker)
      : isAnimatedGif ? imageUrl : message.media?.mediumUrl ?? imageUrl
    : undefined;


  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div className={cn(
        "group relative flex min-w-0 max-w-[72%] flex-col",
        mine ? "items-end" : "items-start",
      )}>
        <div
          className={cn(
            !pureSticker && "w-fit max-w-full rounded-[var(--radius-panel)] px-3 py-2",
            !pureSticker && (mine && !recalled
              ? "rounded-br-md bg-primary text-primary-foreground"
              : "rounded-bl-md bg-muted text-foreground"),
            recalled && "text-muted-foreground",
          )}
        >
          {recalled ? (
            <p className="text-sm">{mine ? "你撤回了一条消息" : "对方撤回了一条消息"}</p>
          ) : (
            <>
              {quote && (
                <blockquote className="mb-1 line-clamp-2 border-l-2 border-current pl-2 text-xs leading-5 opacity-85 [overflow-wrap:anywhere]">
                  {quote.isRecalled ? "原消息已撤回" : quote.contentPreview
                    ? formatDirectMessagePreview(quote.contentPreview) : "原消息不可用"}
                </blockquote>
              )}
              {normalizedContent && message.content && (
                <DirectMessageText key={message.id} content={normalizedContent} original={message.content} />
              )}
              {imageUrl && (
                <div className={cn(normalizedContent && "mt-2")}>
                  {!imageRevealed ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-auto min-h-8 max-w-full flex-wrap whitespace-normal px-2"
                      onClick={() => setImageRevealed(true)}
                    >
                      <ImageIcon className="h-4 w-4" />
                      点击查看陌生人图片
                    </Button>
                  ) : (
                    failedImage === imageUrl ? <Button variant="secondary" onClick={() => setFailedImage(null)}>重试图片</Button> : <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      className="block max-w-full overflow-hidden rounded-[var(--radius-control)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={displayImageUrl}
                        onError={() => setFailedImage(imageUrl)}
                        alt={message.sticker ? "私聊表情" : "私聊图片"}
                        loading="lazy"
                        decoding="async"
                        className={cn(
                          "max-w-full object-contain",
                          message.sticker ? "sticker-display" : "max-h-80",
                        )}
                        style={message.sticker ? STICKER_DISPLAY_STYLE : undefined}
                      />
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {!recalled && !message.deliveryState && imageUrl && imageRevealed && (
          <SaveStickerButton
            source={{ directMessageId: message.id }}
            className={cn(
              "absolute -top-2 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
              mine ? "-left-7" : "-right-7",
            )}
          />
        )}
        {(pending || failed || replyable || canRecall && !recalled) && (
          <div
            className={cn(
              "mt-1 flex items-center gap-2 px-1 text-[11px] text-muted-foreground",
              mine && "justify-end",
            )}
          >
            {uploading && (
              <span role="status">
                {message.uploadProgress == null ? "正在准备图片…" : `上传中 ${message.uploadProgress}%`}
              </span>
            )}
            {sending && <span role="status">发送中…</span>}
            {failed && (
              <>
                <span role="status">发送失败，可在输入框重试</span>
                <button
                  type="button"
                  onClick={() => onDiscardPending?.(message.id)}
                  className="hover:text-foreground"
                >
                  取消
                </button>
              </>
            )}
            {replyable && (
              <button type="button" onClick={() => onReply(message.id)}
                className="min-h-8 px-1 hover:text-foreground active:text-brand-strong focus-visible:outline-2 focus-visible:outline-ring pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 motion-safe:transition-opacity">
                引用回复
              </button>
            )}
            {canRecall && !recalled && !pending && !failed && (
              <button
                type="button"
                onClick={() => onRecall?.(message.id)}
                disabled={recalling}
                className="min-h-6 px-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
              >
                {recalling ? "撤回中…" : "撤回"}
              </button>
            )}
          </div>
        )}
      </div>
      {!recalled && lightboxOpen && imageUrl && (
        <ImageLightbox
          src={imageUrl}
          alt={message.sticker ? "私聊表情" : "私聊图片原图"}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
});
