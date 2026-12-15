/** MarkdownContent：安全渲染完整 Markdown 正文并保留空段落。 */

"use client";

import { isDynamicTextFont, normalizeTextFontV1, textFontFamily, TEXT_FONT_MARK } from "@/lib/markdown-text-font";
import { useVisibleTextFonts } from "@/components/editor/use-visible-text-fonts";

import { normalizeTextColor, remarkTextColor, TEXT_COLOR_MARK } from "@/lib/markdown-text-color";
import {
  createContext,
  memo,
  useContext,
  isValidElement,
  useState,
  useRef,
  type ComponentProps,
  type ClipboardEvent as ReactClipboardEvent,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { AudioPlayer } from "@/components/shared/audio-player";
import { findMediaAudio, remarkMediaAudio, type MarkdownMediaAudio } from "@/lib/markdown-audio";
import { mentionLinkSource, remarkCanonicalMentions } from "@/lib/markdown-mention";
import { parseMentionTarget } from "@/lib/mention";
import type { PostDetail } from "@/api/hooks/use-post";
import { RoleMentionLink } from "./role-mention-link";
import { findMentionIdentity, mentionDisplayName, type MentionIdentity } from "@/lib/thread-identity";
import { findMediaDisplay, type MarkdownMediaDisplay } from "@/lib/media-display";
import { Button } from "@/components/ui/button";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import { createPortal } from "react-dom";
import remarkGfm from "remark-gfm";
import { getMarkdownImageVariantUrl } from "@/lib/upload-image";
import {
  ACTIVE_MARKDOWN_CONTRACT_VERSION,
  prepareMarkdownForReader,
} from "@/lib/markdown";
import {
  DICE_INLINE_MARKER_SOURCE,
  describeInlineDicePending,
  formatInlineDicePending,
  type InlineDiceRoll,
} from "@/lib/dice-inline";
import { ImageLightbox } from "@/components/shared/image-lightbox";
import { cn } from "@/lib/utils";
import { SaveStickerButton } from "@/components/sticker/save-sticker-button";
import { STICKER_DISPLAY_STYLE } from "@/lib/sticker-display";
import {
  INTERNAL_REFERENCE_DEFAULT_LABEL,
  parseInternalReference,
  tokenizeInternalReferenceText,
} from "@/lib/internal-reference";
import { InternalReferenceLink } from "@/components/shared/internal-reference-link";
import { ContentLink } from "@/components/ui/content-link";
import { DiceInlineResult } from "@/components/thread/dice-inline-result";
import { remarkRecoverAttentionBoundaries } from "@/lib/markdown-attention";
import { remarkWenyouAlignment } from "@/lib/markdown-alignment";
import {
  createReaderSelectionClipboardPayload,
  setSiteClipboardData,
  SITE_CLIPBOARD_MEDIA_ATTRIBUTE,
} from "@/lib/site-clipboard";

/** 新媒体使用 media/ 标准化主图；uploads/ 仅为历史兼容。 */
function isUploadedMediaUrl(url: string): boolean {
  return (
    (url.includes("/media/") || url.includes("/uploads/")) &&
    !url.endsWith("_md.webp") &&
    !url.endsWith("_thumb.webp")
  );
}

/** 仅用于缺少结构化映射的历史协议判断，不推导动画展示地址。 */
function isGifUrl(url: string): boolean {
  return /\.gif(?:[?#]|$)/iu.test(url);
}

type ImageProps = ComponentProps<"img"> & ExtraProps;
type AnchorProps = ComponentProps<"a"> & ExtraProps;
type SpanProps = ComponentProps<"span"> & ExtraProps & {
  "data-wenyou-color-v1"?: string;
  "data-wenyou-font-v1"?: string;
  "data-wenyou-font-v2"?: string;
  "data-dice-node-id"?: string;
  "data-dice-notation"?: string;
};

// 渲染器类型跨父级测量更新保持稳定；展示数据通过 context 更新，不重挂载图片。
const MarkdownRenderContext = createContext<{
  markdown: string;
  allowTextFont?: boolean;
  sourcePostId?: string;
  mediaDisplays?: readonly MarkdownMediaDisplay[];
  mediaAudios?: readonly MarkdownMediaAudio[];
  mentionIdentities?: readonly MentionIdentity[];
  diceRollsByNodeId: ReadonlyMap<string, InlineDiceRoll>;
}>({ markdown: "", diceRollsByNodeId: new Map() });

function MarkdownAudioRenderer({ node, children, ...props }: ComponentProps<"div"> & ExtraProps) {
  const { mediaAudios } = useContext(MarkdownRenderContext);
  const source = node?.properties?.["data-audio-source"];
  const media = typeof source === "string" ? findMediaAudio(source, mediaAudios) : undefined;
  if (media) return <AudioPlayer key={media.sourceUrl} media={media}>{children}</AudioPlayer>;
  return <div {...props}>{children}</div>;
}

function MarkdownImageRenderer(props: ImageProps) {
  const { sourcePostId, mediaDisplays } = useContext(MarkdownRenderContext);
  const originalUrl = typeof props.src === "string" ? props.src : "";
  const display = findMediaDisplay(originalUrl, mediaDisplays);
  // 仅实际资源/回退策略变化重置失败状态；等价的新 DTO 引用不触发自动重试。
  const resourceKey = JSON.stringify([
    originalUrl, display?.url, display?.animated,
    props.title?.startsWith("wenyousite-sticker:v1:") ?? false,
  ]);
  return <MarkdownImage key={resourceKey} {...props} sourcePostId={sourcePostId} mediaDisplays={mediaDisplays} />;
}

function MarkdownSpan({ node: _node, ...props }: SpanProps) {
  void _node;
  const { diceRollsByNodeId, allowTextFont } = useContext(MarkdownRenderContext);
  const nodeId = props["data-dice-node-id"];
  const roll = nodeId ? diceRollsByNodeId.get(nodeId) : undefined;
  if (roll) return <DiceInlineResult roll={roll} />;
  const color = normalizeTextColor(props["data-wenyou-color-v1"]);
  const dynamicId = props["data-wenyou-font-v2"];
  const fontId = allowTextFont && !(dynamicId && props["data-wenyou-font-v1"]) ? (isDynamicTextFont(dynamicId) ? dynamicId : normalizeTextFontV1(props["data-wenyou-font-v1"])) : null;
  return <span {...props} data-wenyou-font-v1={fontId && !isDynamicTextFont(fontId) ? fontId : undefined} data-wenyou-font-v2={isDynamicTextFont(fontId) ? fontId : undefined} style={{ ...(color ? { color } : {}), ...(fontId ? { fontFamily: textFontFamily(fontId) } : {}) }} />;
}

function getNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getNodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return getNodeText(node.props.children);
  return "";
}

function getInternalMarkdownHref(href: string) {
  let decodedHref = href;
  try {
    decodedHref = decodeURI(href);
  } catch {
    // 交给统一解析器判无效，不为坏编码抛出渲染异常。
  }
  const trailing = decodedHref.match(/[，。！？；：、]+$/u)?.[0] ?? "";
  const candidate = trailing ? decodedHref.slice(0, -trailing.length) : decodedHref;
  return { reference: parseInternalReference(candidate), trailing, candidate };
}

function MarkdownLink({ href, children, node, ...props }: AnchorProps) {
  const { markdown, mentionIdentities } = useContext(MarkdownRenderContext);
  const internalHref = typeof href === "string" ? getInternalMarkdownHref(href) : null;
  if (internalHref?.reference) {
    const childText = getNodeText(children);
    const comparableChildText = internalHref.trailing && childText.endsWith(internalHref.trailing)
      ? childText.slice(0, -internalHref.trailing.length)
      : childText;
    const label = comparableChildText.trim()
      && comparableChildText.trim() !== href
      && comparableChildText.trim() !== internalHref.candidate
      ? comparableChildText.trim()
      : INTERNAL_REFERENCE_DEFAULT_LABEL;
    return (
      <>
        <InternalReferenceLink href={internalHref.reference.href} label={label} />
        {internalHref.trailing}
      </>
    );
  }
  const label = getNodeText(children).trim();
  const target = parseMentionTarget(href, label);
  if (target && mentionLinkSource(markdown, node?.position)) {
    const projection = findMentionIdentity(target.userId, label.slice(1), mentionIdentities, target.sourceHref);
    if (target.mode === "RP" && projection?.threadId) return <RoleMentionLink key={target.sourceHref + label} target={target} label={label} projection={projection} renderProfileBody={renderPostBody}>{children}</RoleMentionLink>;
    const mappedLabel = "@" + mentionDisplayName(target.userId, label.slice(1), mentionIdentities, target.sourceHref);
    return <ContentLink href={"/users/" + target.userId} mention {...props}
      data-wenyou-mention-source-href={target.sourceHref} data-wenyou-mention-source-label={label}>
      {mappedLabel === label ? children : mappedLabel}
    </ContentLink>;
  }
  return (
    <ContentLink
      href={href ?? ""}
      external={typeof href === "string" && /^https?:\/\//iu.test(href)}
      {...props}
    >
      {children}
    </ContentLink>
  );
}

/** 图片组件：动画使用完整display，静态保留中图；身份与灯箱展示源分离。 */
function MarkdownImage({ src, alt, title, sourcePostId, mediaDisplays }: ImageProps & { sourcePostId?: string; mediaDisplays?: readonly MarkdownMediaDisplay[] }) {
  const originalUrl = typeof src === "string" ? src : "";
  const display = findMediaDisplay(originalUrl, mediaDisplays);
  const fullUrl = display?.url ?? originalUrl;
  const sticker = typeof title === "string" && title.startsWith("wenyousite-sticker:v1:");
  const mediumUrl = display && (display.animated || isGifUrl(originalUrl) || sticker) ? display.url : isUploadedMediaUrl(originalUrl) && !isGifUrl(originalUrl)
    ? getMarkdownImageVariantUrl(originalUrl, "md")
    : fullUrl;
  const [failed, setFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const displaySrc = failed ? fullUrl : mediumUrl;
  const [displayFailed, setDisplayFailed] = useState(false);

  // 空 URL 图片（历史脏数据如 ![1.00]()）直接不渲染，避免破图图标 + alt 泄漏
  if (!originalUrl) return null;

  const canSave = !!sourcePostId && (isUploadedMediaUrl(originalUrl) || originalUrl.includes("/stickers/"));

  return (
    <>
      <span
        {...{ [SITE_CLIPBOARD_MEDIA_ATTRIBUTE]: sticker ? "sticker" : "image" }}
        {...(!sticker ? { "data-wenyou-media": "image" } : {})}
        className={cn("group/sticker-image relative", sticker ? "mx-0.5 inline-flex align-middle" : "mx-0 my-2 block w-fit max-w-full")}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- COS 远程图 + onError 回退 + lightbox，用原生 img */}
        {displayFailed ? <Button type="button" variant="secondary" onClick={() => setDisplayFailed(false)}>重试图片</Button> : <img
          src={displaySrc}
          alt={alt ?? ""}
          {...{ [SITE_CLIPBOARD_MEDIA_ATTRIBUTE]: sticker ? "sticker" : "image" }}
          loading="lazy"
          className={cn(
            "cursor-zoom-in object-contain",
            sticker ? "sticker-display inline-block rounded-[var(--radius-compact)]" : "block max-w-full rounded-[var(--radius-compact)]",
          )}
          style={sticker
            ? STICKER_DISPLAY_STYLE
            : { maxWidth: "100%", maxHeight: "50vh", height: "auto" }}
          onError={() => {
            if (display?.animated || failed || mediumUrl === fullUrl) setDisplayFailed(true);
            else setFailed(true);
          }}
          onClick={() => setLightboxOpen(true)}
        />}
        {canSave && (
          <SaveStickerButton
            source={{ postId: sourcePostId!, imageUrl: originalUrl }}
            className="absolute right-1 top-1 opacity-0 shadow-sm transition-opacity group-hover/sticker-image:opacity-100 group-focus-within/sticker-image:opacity-100"
          />
        )}
      </span>
      {lightboxOpen && typeof document !== "undefined" && createPortal(
        <ImageLightbox
          src={originalUrl}
          display={display}
          alt={alt}
          onClose={() => setLightboxOpen(false)}
        />,
        document.body,
      )}
    </>
  );
}

type MarkdownNode = {
  type?: string;
  value?: string;
  children?: MarkdownNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
};

const EMPTY_PARAGRAPH_RE = /^ {0,3}<br\s*\/?>[\t ]*$/iu;
const INLINE_BOUNDARY_NODE_TYPES = new Set([
  "delete",
  "emphasis",
  "image",
  "imageReference",
  "inlineCode",
  "link",
  "linkReference",
  "strong",
]);

function isInlineBoundaryNode(node: MarkdownNode): boolean {
  return INLINE_BOUNDARY_NODE_TYPES.has(node.type ?? "") || node.data?.hName === "span";
}

/** 将 Milkdown 顶层空段落标记转换为安全的 Markdown break 节点，其他 HTML 不开放。 */
function remarkMilkdownEmptyParagraphs() {
  return (tree: MarkdownNode) => {
    if (!tree.children) return;
    tree.children = tree.children.flatMap((node) => {
      if (node.type === "blockquote") {
        remarkMilkdownEmptyParagraphs()(node);
        return [node];
      }
      if (node.type !== "html") return [node];
      const lines = (node.value ?? "").split("\n");
      if (!lines.every((line) => EMPTY_PARAGRAPH_RE.test(line))) return [node];
      return lines.map(() => ({
        type: "paragraph",
        data: { hProperties: { "data-wenyou-empty-row": "true" } },
        children: [{ type: "break" }],
      }));
    });
  };
}

function remarkInlineDice(rolls: InlineDiceRoll[]) {
  const byNodeId = new Map(rolls.map((roll) => [roll.nodeId, roll]));
  return () => (tree: MarkdownNode) => {
    const transform = (node: MarkdownNode) => {
      if (!node.children || [TEXT_COLOR_MARK, TEXT_FONT_MARK].includes(node.type ?? "")) return;
      const children: MarkdownNode[] = [];
      for (const child of node.children) {
        if (child.type !== "text" || !child.value) {
          transform(child);
          children.push(child);
          continue;
        }
        const matcher = new RegExp(DICE_INLINE_MARKER_SOURCE, "giu");
        let lastIndex = 0;
        for (const match of child.value.matchAll(matcher)) {
          if (match.index > lastIndex) {
            children.push({ type: "text", value: child.value.slice(lastIndex, match.index) });
          }
          const nodeId = match[1]!.toLowerCase();
          const notation = match[2]!;
          const roll = byNodeId.get(nodeId);
          children.push({
            type: "diceInline",
            children: [{
              type: "text",
              value: roll ? roll.notation : formatInlineDicePending(notation),
            }],
            data: {
              hName: "span",
              hProperties: {
                className: roll ? undefined : ["dice-inline", "dice-inline-pending"],
                role: roll ? undefined : "note",
                ariaLabel: roll ? undefined : describeInlineDicePending(notation),
                "data-dice-node-id": nodeId,
                "data-dice-notation": notation,
              },
            },
          });
          lastIndex = match.index + match[0].length;
        }
        if (lastIndex === 0) {
          children.push(child);
        } else if (lastIndex < child.value.length) {
          children.push({ type: "text", value: child.value.slice(lastIndex) });
        }
      }
      node.children = children;
    };
    transform(tree);
  };
}

/** GFM 不会自动链接相对地址；在文本节点内把裸站内坐标提升为统一链接节点。 */
function remarkBareInternalReferences() {
  return (tree: MarkdownNode) => {
    const transform = (node: MarkdownNode) => {
      if (!node.children || node.type === "link" || node.type === "code" || node.type === "inlineCode" || [TEXT_COLOR_MARK, TEXT_FONT_MARK].includes(node.type ?? "")) return;
      const children: MarkdownNode[] = [];
      for (const child of node.children) {
        if (child.type !== "text" || !child.value) {
          transform(child);
          children.push(child);
          continue;
        }
        const segments = tokenizeInternalReferenceText(child.value);
        if (!segments.some((segment) => segment.type === "portal")) {
          children.push(child);
          continue;
        }
        for (const segment of segments) {
          if (segment.type === "text") {
            if (segment.value) children.push({ type: "text", value: segment.value });
          } else {
            children.push({
              type: "link",
              url: segment.reference.href,
              children: [{ type: "text", value: segment.label }],
            } as MarkdownNode);
          }
        }
      }
      node.children = children;
    };
    transform(tree);
  };
}

/** 已解析换行只生成安全 br，避免 mdast→hast 对标准 break 后的作者空格再次裁剪。 */
function readerLineBreak(node?: MarkdownNode): MarkdownNode {
  return {
    ...node,
    type: "wenyouReaderLineBreak",
    data: { ...node?.data, hName: "br" },
    children: [],
  };
}

/** 完整正文把 CommonMark 软换行显式渲染为换行，与 Flutter 阅读态保持一致。 */
function remarkPreserveSoftLineBreaks() {
  return (tree: MarkdownNode) => {
    const transform = (node: MarkdownNode) => {
      if (!node.children || [TEXT_COLOR_MARK, TEXT_FONT_MARK].includes(node.type ?? "")) return;
      const children: MarkdownNode[] = [];
      for (let index = 0; index < node.children.length; index++) {
        const child = node.children[index]!;
        if (child.type === "break") {
          children.push(readerLineBreak(child));
          continue;
        }
        if (
          child.type === "text"
          && /^[\t ]+$/u.test(child.value ?? "")
          && index > 0
          && index < node.children.length - 1
          && isInlineBoundaryNode(node.children[index - 1]!)
          && isInlineBoundaryNode(node.children[index + 1]!)
        ) {
          children.push({
            ...child,
            data: {
              hName: "span",
              hProperties: { className: ["markdown-inline-boundary-space"] },
            },
          });
          continue;
        }
        if (child.type !== "text" || !child.value?.includes("\n")) {
          transform(child);
          children.push(child);
          continue;
        }
        const lines = child.value.split("\n");
        for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
          if (lineIndex > 0) children.push(readerLineBreak());
          if (lines[lineIndex]) children.push({ ...child, value: lines[lineIndex] });
        }
      }
      node.children = children;
    };
    transform(tree);
  };
}

type RenderWhitespaceNode = {
  type: string;
  value?: string;
  position?: unknown;
  children?: RenderWhitespaceNode[];
};

/** 保留作者空格时，移除 mdast→hast 生成的排版 LF，避免 br 和列表重复换行。 */
function rehypeRemoveFormattingLineBreaks() {
  return (tree: RenderWhitespaceNode) => {
    const visit = (node: RenderWhitespaceNode) => {
      if (!node.children) return;
      node.children = node.children.filter((child) => !(
        child.type === "text" && child.value === "\n" && !child.position
      ));
      node.children.forEach(visit);
    };
    visit(tree);
  };
}

interface MarkdownContentProps {
  /** 仅主题、子帖、楼层及回复的完整正文显式开启；其他入口默认不激活或下载字库。 */
  allowTextFont?: boolean;
  mentionIdentities?: readonly MentionIdentity[];
  content: string;
  mediaDisplays?: readonly MarkdownMediaDisplay[];
  mediaAudios?: readonly MarkdownMediaAudio[];
  diceRolls?: InlineDiceRoll[];
  sourcePostId?: string;
  size?: "reading" | "compact";
  markdownContractVersion?: number;
}

export function MarkdownContent(props: MarkdownContentProps) {
  return props.mediaAudios?.length
    ? <AudioMarkdownContent {...props} />
    : <MarkdownBody {...props} />;
}

// 音频的生命周期受路径约束。只让含音频的正文订阅路由，切换页面时释放旧播放器。
function AudioMarkdownContent(props: MarkdownContentProps) {
  const pathname = usePathname();
  return <MarkdownBody key={pathname} {...props} />;
}

const MarkdownBody = memo(function MarkdownBody({
  allowTextFont = false,
  mentionIdentities,
  content,
  mediaDisplays,
  mediaAudios,
  diceRolls = [],
  sourcePostId,
  size = "reading",
  markdownContractVersion = ACTIVE_MARKDOWN_CONTRACT_VERSION,
}: MarkdownContentProps) {
  const fontRoot = useRef<HTMLDivElement>(null);
  useVisibleTextFonts(fontRoot, content, undefined, allowTextFont);
  const markdownOptions = { markdownContractVersion };
  const normalizedContent = prepareMarkdownForReader(content, markdownOptions);
  const diceRollsByNodeId = new Map(diceRolls.map((roll) => [roll.nodeId, roll]));
  const handleCopy = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    const payload = createReaderSelectionClipboardPayload(event.currentTarget, selection);
    if (payload) {
      setSiteClipboardData(event.clipboardData, payload);
    } else if (
      selection
      && !selection.isCollapsed
      && selection.rangeCount === 1
      && (
        event.currentTarget.contains(selection.getRangeAt(0).startContainer)
        || event.currentTarget.contains(selection.getRangeAt(0).endContainer)
      )
    ) {
      event.clipboardData.setData("text/plain", selection.toString());
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={fontRoot}
      data-slot="markdown-content"
      data-size={size}
      onCopy={handleCopy}
      className={cn(
        "prose wenyou-prose prose-headings:text-foreground prose-a:text-brand-strong",
        size === "compact" && "wenyou-prose-compact",
      )}
    >
      <MarkdownRenderContext.Provider value={{ markdown: normalizedContent, allowTextFont, sourcePostId, mediaDisplays, mediaAudios, mentionIdentities, diceRollsByNodeId }}>
        <ReactMarkdown
          rehypePlugins={[rehypeRemoveFormattingLineBreaks]}
          remarkPlugins={[
            remarkGfm,
            remarkTextColor,
            remarkCanonicalMentions,
            [remarkWenyouAlignment, markdownOptions],
            remarkRecoverAttentionBoundaries,
            remarkMilkdownEmptyParagraphs,
            remarkInlineDice(diceRolls),
            remarkBareInternalReferences,
            remarkPreserveSoftLineBreaks,
            remarkMediaAudio(mediaAudios),
          ]}
          components={{
            a: MarkdownLink,
            div: MarkdownAudioRenderer,
            img: MarkdownImageRenderer,
            span: MarkdownSpan,
          }}
          skipHtml
        >
          {normalizedContent}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
    </div>
  );
});

/** 身份资料只复用原正文渲染，不带作者、时间或楼层操作。 */
export function renderPostBody(post: PostDetail) {
  return <MarkdownContent content={post.content} mediaDisplays={post.mediaDisplays} mediaAudios={post.mediaAudios}
    mentionIdentities={post.mentionIdentities} diceRolls={post.diceRolls} sourcePostId={post.id}
    markdownContractVersion={6} />;
}
