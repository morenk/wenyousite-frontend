"use client";

import { getMediaDisplayUrl } from "@/lib/media-display";
import { memo, useState } from "react";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ImageLightbox } from "@/components/shared/image-lightbox";
import { InternalReferenceLink } from "@/components/shared/internal-reference-link";
import { normalizeDirectMessageContent } from "@/lib/direct-message-content";
import { tokenizeInternalReferenceText } from "@/lib/internal-reference";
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

function DirectMessageText({ content }: { content: string }) {
  return (
    <p className="whitespace-pre-wrap text-base leading-7 [overflow-wrap:anywhere]">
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
    </p>
  );
}

interface DirectMessageBubbleProps {
  message: DirectMessage;
  mine: boolean;
  hideRequestImage?: boolean;
  canRecall?: boolean;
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
  recalling = false,
  onDiscardPending,
}: DirectMessageBubbleProps) {
  const [imageRevealed, setImageRevealed] = useState(!hideRequestImage);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const recalled = !!message.recalledAt;
  const sending = message.deliveryState === "sending";
  const uploading = message.deliveryState === "uploading";
  const failed = message.deliveryState === "failed";
  const pending = sending || uploading;
  const normalizedContent = message.content
    ? normalizeDirectMessageContent(message.content)
    : "";
  const pureSticker = !!message.sticker && !normalizedContent && !recalled;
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
              {normalizedContent && <DirectMessageText content={normalizedContent} />}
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
        {(pending || failed || canRecall && !recalled) && (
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
      {lightboxOpen && imageUrl && (
        <ImageLightbox
          src={imageUrl}
          alt={message.sticker ? "私聊表情" : "私聊图片原图"}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
});
