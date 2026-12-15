import { isDynamicTextFont, normalizeTextFont, textFontAttribute, TEXT_FONT_MARK } from "@/lib/markdown-text-font";
import type { Unsafe } from "mdast-util-to-markdown";
import { hoistTextColors, normalizeTextColor, remarkTextColor, TEXT_COLOR_MARK } from "@/lib/markdown-text-color";
import {
  remarkStringifyOptionsCtx,
  remarkPluginsCtx,
  serializerCtx,
  parserCtx,
} from "@milkdown/core";
import { linkSchema, paragraphAttr, textSchema } from "@milkdown/kit/preset/commonmark";
import type { Ctx } from "@milkdown/kit/ctx";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { closeHistory } from "@milkdown/kit/prose/history";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $node, $prose, $remark } from "@milkdown/kit/utils";
import {
  findUnsupportedMarkdownFormats,
  prepareMilkdownEditorMarkdown,
  sanitizeEmptyImages,
  type MarkdownValidationOptions,
} from "@/lib/markdown";
import { parseInlineMentionNodes, parseMentionTarget } from "@/lib/mention";
import { remarkCanonicalMentions } from "@/lib/markdown-mention";
import { serializeInlineDiceNode } from "@/lib/dice-inline";
import { remarkRecoverAttentionBoundaries } from "@/lib/markdown-attention";
import { normalizeSerializedAlignmentMarkers } from "@/lib/markdown-alignment";

import { canonicalizeEditorEmptyRows, documentWithExplicitEmptyRows, handlePlainNewline } from "./editor-plain-newline";
import { adoptEditedTrailingParagraphs, configureEditorTrailingParagraph, withoutAutomaticTrailingParagraph } from "./editor-trailing-paragraph";

declare module "mdast-util-to-markdown" {
  interface ConstructNameMap {
    wenyouTextColor: "wenyouTextColor";
    wenyouTextFont: "wenyouTextFont";
  }
}

type DiceMarkdownNode = {
  nodeId?: unknown;
  notation?: unknown;
};

type EditorMarkdownNode = {
  type?: string;
  value?: string;
  url?: string;
  title?: string | null;
  color?: string;
  fontId?: string;
  data?: Record<string, unknown>;
  children?: EditorMarkdownNode[];
};

type SerializerInfo = Record<string, unknown> & {
  before: string;
  after: string;
};

type SerializerTracker = {
  move: (value: string) => string;
  current: () => Record<string, unknown>;
};

type SerializerState = {
  attentionEncodeSurroundingInfo: { before: boolean; after: boolean } | undefined;
  containerPhrasing: (node: EditorMarkdownNode, info: SerializerInfo) => string;
  handle: MarkdownHandler;
  createTracker: (info: SerializerInfo) => SerializerTracker;
  enter: (name: string) => () => void;
  safe: (value: string, info: Record<string, unknown>) => string;
};

type MarkdownHandler = ((
  node: unknown,
  parent: unknown,
  state: unknown,
  info: unknown,
) => string) & {
  peek?: (...args: unknown[]) => string;
};

type EncodeSides = {
  inside: boolean;
  outside: boolean;
};

export interface EditorMarkdownBridgeOptions {
  onChange: (markdown: string) => void;
  /** 即时轻量通知；不在按键路径编码正文。 */
  onDocumentChange?: () => void;
  onCompositionChange?: (composing: boolean) => void;
  onError?: (error: unknown) => void;
  onSyncErrorChange?: (hasError: boolean) => void;
  onValid?: () => void;
  onReady?: (flush: (() => string | null) | null) => void;
  markdownContractVersion?: number;
  textColorVersion?: 1;
  textFontVersion?: 1 | 2;
}

export class EditorMarkdownCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditorMarkdownCodecError";
  }
}

/** 原始正文只在进入编辑器时执行历史兼容与字面降级。 */
export function prepareEditorMarkdown(
  markdown: string,
  options: MarkdownValidationOptions = {},
): string {
  return prepareMilkdownEditorMarkdown(markdown, options);
}

/** 产品阅读态保留普通 LF；回填编辑器时也恢复成可见换行，而不是折叠为空格。 */
export const editorSoftBreakParser = $remark(
  "wenyousite-editor-soft-break",
  () => () => (tree) => {
    const visit = (node: EditorMarkdownNode) => {
      if (node.type === "break" && node.data?.isInline === true) {
        node.data = { ...node.data, isInline: false };
      }
      // CommonMark 行内代码中的源码 LF 在阅读态为空格，编辑回填遵循相同语义。
      if (node.type === "inlineCode" && node.value?.includes("\n")) {
        node.value = node.value.replace(/\r\n?|\n/gu, " ");
      }
      node.children?.forEach(visit);
    };
    visit(tree as unknown as EditorMarkdownNode);
  },
);

/** 阅读态与编辑态共用同一份标点/符号边界恢复规则。 */
export const editorAttentionBoundaryParser = $remark(
  "wenyousite-editor-attention-boundary",
  () => remarkRecoverAttentionBoundaries,
);

/** 私有中间 AST 节点：阻止 Milkdown 在关闭 marks 时丢失已确认应保留的边界空白。 */
export const editorBoundaryTextSchema = $node("text", () => ({
  ...textSchema.schema,
  toMarkdown: {
    ...textSchema.schema.toMarkdown,
    runner: (state, node) => {
      const protectedBoundary = node.marks.length > 0 && /^\p{White_Space}|\p{White_Space}$/u.test(node.text ?? "");
      state.addNode(protectedBoundary ? "wenyouBoundaryText" : "text", undefined, node.text);
    },
  },
}));

function classifyAttentionCharacter(value: string): "word" | "whitespace" | "punctuation" {
  if (!value || /[\s\p{Z}]/u.test(value)) return "whitespace";
  return /[\p{P}\p{S}]/u.test(value) ? "punctuation" : "word";
}

/** GFM `~` 的开闭规则与星号 attention 相同。 */
function getAttentionEncodeSides(
  outside: string,
  inside: string,
  marker: "*" | "_" | "~",
): EncodeSides {
  const outsideKind = classifyAttentionCharacter(outside);
  const insideKind = classifyAttentionCharacter(inside);
  if (outsideKind === "word") {
    if (insideKind === "word") {
      return marker === "_"
        ? { inside: true, outside: true }
        : { inside: false, outside: false };
    }
    if (insideKind === "whitespace") return { inside: true, outside: true };
    return { inside: false, outside: true };
  }
  if (outsideKind === "whitespace") {
    if (insideKind === "word") return { inside: false, outside: false };
    if (insideKind === "whitespace") return { inside: true, outside: true };
    return { inside: false, outside: false };
  }
  if (insideKind === "whitespace") return { inside: true, outside: false };
  return { inside: false, outside: false };
}

function firstCodePoint(value: string): string {
  return Array.from(value)[0] ?? "";
}

function lastCodePoint(value: string): string {
  return Array.from(value).at(-1) ?? "";
}

function encodeCharacterReference(value: string): string {
  const codePoint = value.codePointAt(0);
  return codePoint === undefined ? value : `&#x${codePoint.toString(16).toUpperCase()};`;
}

function encodeFirstCodePoint(value: string): string {
  const first = firstCodePoint(value);
  return first ? `${encodeCharacterReference(first)}${value.slice(first.length)}` : value;
}

function encodeLastCodePoint(value: string): string {
  const last = lastCodePoint(value);
  return last ? `${value.slice(0, -last.length)}${encodeCharacterReference(last)}` : value;
}

/** Milkdown 自带 mark handlers 未转发 attention 邻接保护；补齐标准 mdast 行为。 */
function createSafeAttentionMarkdownHandler(
  construct: "strong" | "emphasis" | "strikethrough",
  repetitions: 1 | 2,
): MarkdownHandler {
  const fallbackMarker = construct === "strikethrough" ? "~" : "*";
  // 代码的反引号和邻接粗体会使星号游程产生歧义；peek 必须使用相同选择。
  const shouldUseUnderscore = (node: EditorMarkdownNode & { marker?: unknown }, parent: EditorMarkdownNode) => {
    const siblings = parent?.children ?? [];
    const index = siblings.indexOf(node);
    return node.marker === "_" || (construct === "emphasis" && (
      node.children?.some((child) => child.type === "inlineCode")
      || siblings[index - 1]?.type === "strong"
      || siblings[index + 1]?.type === "strong"
    ));
  };
  const handler: MarkdownHandler = (nodeValue, _parent, stateValue, infoValue) => {
    const node = nodeValue as EditorMarkdownNode & { marker?: unknown };
    const state = stateValue as SerializerState;
    const info = infoValue as SerializerInfo;
    const marker = construct === "strikethrough"
      ? "~"
      : shouldUseUnderscore(node, _parent as EditorMarkdownNode)
        ? "_"
        : "*";
    const delimiter = marker.repeat(repetitions);
    const exit = state.enter(construct);
    const tracker = state.createTracker(info);
    const before = tracker.move(delimiter);
    const between = tracker.move(state.containerPhrasing(node, {
      after: marker,
      before,
      ...tracker.current(),
    } as SerializerInfo));

    let content = between;

    const open = getAttentionEncodeSides(
      lastCodePoint(info.before),
      firstCodePoint(content),
      marker,
    );
    if (open.inside) content = encodeFirstCodePoint(content);

    const close = getAttentionEncodeSides(
      firstCodePoint(info.after),
      lastCodePoint(content),
      marker,
    );
    if (close.inside) content = encodeLastCodePoint(content);
    const after = tracker.move(delimiter);
    exit();

    state.attentionEncodeSurroundingInfo = {
      before: open.outside,
      after: close.outside,
    };
    return `${before}${content}${after}`;
  };
  handler.peek = (nodeValue, parent) => {
    const node = nodeValue as EditorMarkdownNode & { marker?: unknown };
    return construct !== "strikethrough" && shouldUseUnderscore(node, parent as EditorMarkdownNode) ? "_" : fallbackMarker;
  };
  return handler;
}

const safeStrongMarkdownHandler = createSafeAttentionMarkdownHandler("strong", 2);
const safeEmphasisMarkdownHandler = createSafeAttentionMarkdownHandler("emphasis", 1);
const safeDeleteMarkdownHandler = createSafeAttentionMarkdownHandler("strikethrough", 2);
const INLINE_FORMAT_MARK_NAMES = new Set([
  "strong",
  "emphasis",
  "strikethrough",
  "strike_through",
]);

function serializeDiceMarkdownNode(node: DiceMarkdownNode): string {
  if (typeof node.nodeId !== "string" || typeof node.notation !== "string") {
    throw new EditorMarkdownCodecError("骰子节点缺少稳定身份或表达式");
  }
  return serializeInlineDiceNode({ nodeId: node.nodeId, notation: node.notation });
}

function remarkStandaloneSourceLinks() {
  return (root: unknown) => {
    const tree = root as EditorMarkdownNode;
    // 只有原本相邻的独立同 URL 链接需要边界身份；普通分片仍共享同一个 link mark。
    const visit = (node: EditorMarkdownNode) => {
      const children = node.children ?? [];
      children.forEach((child, index) => {
        if (child.type === "link" && [children[index - 1], children[index + 1]].some((other) => other?.type === "link" && other.url === child.url)) {
          child.data = { ...child.data, wenyouSourceLinkBoundary: index + 1 };
        }
        visit(child);
      });
    };
    visit(tree);
    for (const paragraph of tree.children ?? []) {
      const link = paragraph.children?.[0];
      if (paragraph.type === "paragraph" && paragraph.children?.length === 1 && link?.type === "link") {
        link.data = { ...link.data, wenyouStandaloneLink: true };
      }
    }
  };
}

/** 仅收回普通用户链接内的排版分片。相邻同址链接依来源边界各自保存。 */
function restoreUserLinkLabels(children: EditorMarkdownNode[]): EditorMarkdownNode[] {
  const result: EditorMarkdownNode[] = [];
  for (const node of children) {
    const parts = ["strong", "emphasis", "delete"].includes(node.type ?? "")
      && node.children?.length && node.children.every((child) => child.data?.wenyouUserLink)
      ? node.children.map((link) => ({ ...link, children: [{ ...node, children: link.children }] }))
      : [node];
    for (const part of parts) {
      const previous = result.at(-1);
      if (previous?.data?.wenyouUserLink && part.data?.wenyouUserLink
        && previous.url === part.url && previous.title === part.title
        && previous.data.wenyouSourceLinkBoundary === part.data.wenyouSourceLinkBoundary) {
        previous.children?.push(...part.children ?? []);
      } else {
        result.push(part.data?.wenyouUserLink ? { ...part, children: [...part.children ?? []] } : part);
      }
    }
  }
  return result;
}

/** Milkdown 按 marks 顺序拆开的同一原始链接重新包住 label；边界身份不同则不合并。 */
function standaloneSourceLinkParagraph(paragraph: EditorMarkdownNode): EditorMarkdownNode {
  let source: EditorMarkdownNode | undefined;
  let valid = true;
  const unwrap = (node: EditorMarkdownNode): EditorMarkdownNode[] => {
    if (node.type === "link" && node.data?.wenyouStandaloneLink === true) {
      if (source && (source.url !== node.url || source.data?.wenyouSourceLinkBoundary !== node.data.wenyouSourceLinkBoundary)) valid = false;
      source ??= node;
      return node.children ?? [];
    }
    if (["strong", "emphasis", "delete"].includes(node.type ?? "") && node.children) {
      return [{ ...node, children: node.children.flatMap(unwrap) }];
    }
    valid = false;
    return [node];
  };
  const children = paragraph.children?.flatMap(unwrap) ?? [];
  return valid && source ? { ...paragraph, children: [{ ...source, children }] } : paragraph;
}

/**
 * 编辑器结构的 Markdown 写出规则。
 * Shift+Enter 在 ProseMirror 中仍是 break 节点，但存储协议把它写成普通 LF，
 * 避免 remark-stringify 生成反斜杠硬换行后再被发布净化器破坏。
 */
export function configureEditorMarkdownSerializer(ctx: Ctx) {
  configureEditorTrailingParagraph(ctx);
  ctx.update(remarkPluginsCtx, (plugins) => [...plugins, { plugin: remarkTextColor, options: {} }, { plugin: remarkStandaloneSourceLinks, options: {} }, { plugin: remarkCanonicalMentions, options: {} }]);
  ctx.update(linkSchema.key, (previous) => (schemaCtx) => {
    const base = previous(schemaCtx);
    return { ...base,
      attrs: { ...base.attrs, sourceLinkBoundary: { default: null }, sourceLinkStandalone: { default: false }, sourceUserLink: { default: false } },
      parseMarkdown: { ...base.parseMarkdown, runner: (state, node, markType) => {
        const data = node.data as EditorMarkdownNode["data"];
        state.openMark(markType, {
          href: node.url, title: node.title,
          sourceLinkBoundary: data?.wenyouSourceLinkBoundary ?? null,
          sourceLinkStandalone: data?.wenyouStandaloneLink === true,
          sourceUserLink: data?.wenyouUserLink === true,
        });
        state.next(node.children); state.closeMark(markType);
      } },
      toDOM: (mark, inline) => {
        const output = base.toDOM!(mark, inline);
        if (Array.isArray(output) && output[1] && typeof output[1] === "object") {
          const attributes = { ...output[1] } as Record<string, unknown>;
          delete attributes.sourceLinkBoundary;
          delete attributes.sourceLinkStandalone;
          delete attributes.sourceUserLink;
          return [output[0], attributes, ...output.slice(2)] as typeof output;
        }
        return output;
      },
      toMarkdown: { ...base.toMarkdown, runner: (state, mark, node) => {
      const target = parseMentionTarget(mark.attrs.href as string, node.text);
      if (target && !mark.attrs.sourceUserLink) {
        state.withMark(mark, "wenyouMention", undefined, {
          url: target.sourceHref,
          data: { wenyouSourceLinkBoundary: mark.attrs.sourceLinkBoundary, legacy: target.mode === "LEGACY" },
        });
        return;
      }
      // 内部 AST 身份阻止相邻同 URL 的不同来源链接合并；Markdown 不写此属性。
      state.withMark(mark, "link", undefined, {
        title: mark.attrs.title, url: mark.attrs.href,
        data: {
          wenyouSourceLinkBoundary: mark.attrs.sourceLinkBoundary,
          wenyouStandaloneLink: mark.attrs.sourceLinkStandalone,
          wenyouUserLink: mark.attrs.sourceUserLink,
        },
      });
    } } };
  });

  ctx.update(paragraphAttr.key, (previous) => (node) => ({
    ...previous(node),
    ...(node.content.size === 0 ? { "data-wenyou-empty-row": "true" } : {}),
  }));
  const textHandler: MarkdownHandler = (nodeValue, _parent, stateValue, infoValue) => {
    const node = nodeValue as { value: string };
    const state = stateValue as SerializerState;
    const safe = state.safe(node.value, { ...infoValue as SerializerInfo, encode: [] });
    const parent = _parent as EditorMarkdownNode;
    // 取消标签内格式后只保护首个 @，重新打开仍是相同的普通文字。
    if (parent.data?.wenyouUserLink && parent.children?.[0] === node && safe.startsWith("@")) {
      return "\\" + safe;
    }
    return node.value.endsWith(" ")
      ? safe.replace(/(?:&#x20;)+$/u, (tail) => " ".repeat(tail.length / 6)) : safe;
  };
  const colorUnsafe: Unsafe[] = [
    { character: "@", inConstruct: "wenyouTextFont" },
    { character: "/", inConstruct: "wenyouTextFont", notInConstruct: ["autolink", "destinationLiteral", "destinationRaw", "titleQuote", "titleApostrophe"] },
    { character: "@", inConstruct: "wenyouTextColor" },
    { character: "/", inConstruct: "wenyouTextColor", notInConstruct: ["autolink", "destinationLiteral", "destinationRaw", "titleQuote", "titleApostrophe"] },
  ];
  ctx.update(remarkStringifyOptionsCtx, (options) => ({
    ...options,
    rule: "-" as const,
    ruleRepetition: 3,
    ruleSpaces: false,
    unsafe: [...(options.unsafe ?? []), { character: ">" }, ...colorUnsafe],
    handlers: {
      ...options.handlers,
      // Milkdown 的尾随空白捷径会漏转义行首 >；所有文字均经标准安全输出。
      text: textHandler,
      wenyouBoundaryText: textHandler,
      break: () => "\n",
      paragraph: (node, _parent, state, info) => {
        // 仅保留原顶层独立链接形态，不改变既有 v7 普通组合的嵌套顺序。
        node = standaloneSourceLinkParagraph(node) as typeof node;
        const exit = state.enter("paragraph");
        const subexit = state.enter("phrasing");
        let value = state.containerPhrasing({ ...node, children: hoistTextColors(restoreUserLinkLabels(node.children ?? [])) }, info);
        subexit();
        exit();
        // CommonMark 会裁剪段落两端空格；只编码已有边界字符，不增加可见内容。
        if (/^[\t ]/u.test(value)) value = encodeFirstCodePoint(value);
        if (/[\t ]$/u.test(value)) value = encodeLastCodePoint(value);
        return value;
      },
      heading: (node, _parent, state, info) => {
        const exit = state.enter("headingAtx");
        const subexit = state.enter("phrasing");
        const prefix = "#".repeat(node.depth) + " ";
        const value = state.containerPhrasing({ ...node, children: hoistTextColors(restoreUserLinkLabels(node.children ?? [])) }, { ...info, before: prefix, after: "\n" });
        subexit(); exit();
        return prefix + value;
      },
      wenyouTextFont: (nodeValue: unknown, _parent: unknown, stateValue: unknown, infoValue: unknown) => {
        const node = nodeValue as EditorMarkdownNode;
        const fontId = normalizeTextFont(node.fontId);
        if (!fontId) throw new EditorMarkdownCodecError("字体无效，正文已保留");
        const color = normalizeTextColor(node.color);
        const prefix = '<span ' + textFontAttribute(fontId) + '="' + fontId + '"' + (color ? ' data-wenyou-color-v1="' + color + '"' : '') + '>';
        const state = stateValue as SerializerState;
        const exit = state.enter("phrasing"), exitFont = state.enter("wenyouTextFont");
        const value = state.containerPhrasing(node, { ...infoValue as SerializerInfo, before: ">", after: "<" });
        exitFont(); exit();
        return prefix + value + "</span>";
      },
      wenyouTextColor: (nodeValue: unknown, _parent: unknown, stateValue: unknown, infoValue: unknown) => {
        const node = nodeValue as EditorMarkdownNode;
        const color = normalizeTextColor(node.color);
        if (!color) throw new EditorMarkdownCodecError("文字颜色无效，正文已保留");
        const prefix = '<span data-wenyou-color-v1="' + color + '">';
        const suffix = "</span>";
        const state = stateValue as SerializerState;
        const exit = state.enter("phrasing");
        const exitColor = state.enter("wenyouTextColor");
        const value = state.containerPhrasing(node, { ...infoValue as SerializerInfo, before: ">", after: "<" });
        exitColor(); exit();
        return prefix + value + suffix;
      },
      delete: safeDeleteMarkdownHandler,
      wenyouMention: (nodeValue: unknown, _parent: unknown, stateValue: unknown, infoValue: unknown) => {
        const node = nodeValue as EditorMarkdownNode;
        const textOf = (child: EditorMarkdownNode): string => child.value ?? child.children?.map(textOf).join("") ?? "";
        // bare 链接沿用原有文字转义。只有 v6 规范昵称直接写回原字符。
        const atom: EditorMarkdownNode = node.data?.legacy
          ? { type: "link", url: node.url, children: [{ type: "text", value: textOf(node) }] }
          : { type: "wenyouMentionAtom", value: "[" + textOf(node) + "](" + node.url + ")" };
        // 原子范围的共同格式放在链接外。
        const wrap = (child: EditorMarkdownNode): EditorMarkdownNode => {
          if (child.children?.length === 1 && ["strong", "emphasis", "delete"].includes(child.type ?? "")) {
            return { ...child, children: [wrap(child.children[0]!)] };
          }
          return atom;
        };
        const child = node.children?.length === 1 ? wrap(node.children[0]!) : atom;
        // 让外层容器接收格式分隔符的转义状态，避免中文紧邻的删除线保存后失效。
        return (stateValue as SerializerState).handle(child, _parent, stateValue, infoValue);
      },
      wenyouMentionAtom: (node: { value: string }) => node.value,
      diceInline: (node: DiceMarkdownNode) => serializeDiceMarkdownNode(node),
      emphasis: safeEmphasisMarkdownHandler,
      strong: safeStrongMarkdownHandler,
    } as NonNullable<typeof options.handlers>,
  }));
}

function isEmptyParagraph(node: ProseNode | null | undefined): boolean {
  return node?.type.name === "paragraph" && node.content.size === 0;
}

/** 共享组合契约：非代码片段的边界空白外置，代码里的空白及全部 marks 原样保留。 */
function normalizeInlineBoundaryWhitespace(node: ProseNode): ProseNode {
  if (node.isLeaf) return node;
  const children: ProseNode[] = [];
  node.forEach((child, _offset, index) => {
    if (!child.isText || !child.marks.length || child.marks.some((mark) => mark.type.name === "inlineCode")) {
      children.push(normalizeInlineBoundaryWhitespace(child));
      return;
    }
    const text = child.text!;
    const leading = /^\p{White_Space}*/u.exec(text)![0];
    const trailing = /\p{White_Space}*$/u.exec(text)![0];
    const core = text.slice(leading.length, Math.max(leading.length, text.length - trailing.length));
    const sharedBefore = child.marks.filter((mark) => [TEXT_COLOR_MARK, TEXT_FONT_MARK].includes(mark.type.name) || node.maybeChild(index - 1)?.marks.some((other) => mark.eq(other)));
    const sharedAfter = child.marks.filter((mark) => [TEXT_COLOR_MARK, TEXT_FONT_MARK].includes(mark.type.name) || node.maybeChild(index + 1)?.marks.some((other) => mark.eq(other)));
    if (!core) {
      children.push(child.mark(sharedBefore.filter((mark) => sharedAfter.some((other) => mark.eq(other)))));
      return;
    }
    // 子节点分片不等于格式范围边界：保留跨越相邻节点的共同 marks。
    if (leading) children.push(node.type.schema.text(leading, sharedBefore));
    children.push(node.type.schema.text(core, child.marks));
    if (trailing) children.push(node.type.schema.text(trailing, sharedAfter));
  });
  return node.copy(Fragment.fromArray(children));
}

/** 按字符比较颜色与共同格式，避免分片/合并掩盖保存时的颜色丢失。 */
function coloredTextSignature(doc: ProseNode, markName = TEXT_COLOR_MARK) {
  const result: { text: string; marks: string[] }[] = [];
  doc.descendants((node) => {
    if (!node.isText || !node.marks.some((mark) => mark.type.name === markName)) return;
    const marks = node.marks.map((mark) => {
      const attrs = { ...mark.attrs };
      if (["emphasis", "strong"].includes(mark.type.name)) delete attrs.marker;
      return JSON.stringify({ type: mark.type.name, attrs });
    }).sort();
    for (const text of Array.from(node.text ?? "")) result.push({ text, marks });
  });
  return result;
}

/** 只规范化编辑器自身的合法输出；这里禁止调用任何字面降级净化器。 */
export function serializeEditorMarkdown(
  ctx: Ctx,
  doc: ProseNode,
  options: MarkdownValidationOptions = {},
): string {
  doc = normalizeInlineBoundaryWhitespace(documentWithExplicitEmptyRows(withoutAutomaticTrailingParagraph(doc)));
  let markdown = normalizeSerializedAlignmentMarkers(
    canonicalizeEditorEmptyRows(
      sanitizeEmptyImages(
        ctx.get(serializerCtx)(doc).replace(/\r\n?/gu, "\n"),
      ),
    ),
  );

  if (doc.childCount === 1 && isEmptyParagraph(doc.lastChild)) {
    markdown = "";
  } else if (isEmptyParagraph(doc.lastChild)) {
    let trailingRows = 0;
    for (let index = doc.childCount - 1; index >= 0 && isEmptyParagraph(doc.child(index)); index--) trailingRows++;
    const lines = markdown.split("\n");
    while (lines.length > 0 && (lines.at(-1) === "" || lines.at(-1) === "<br />")) lines.pop();
    // A root empty row after a structural block still needs its Markdown
    // boundary. Plain text rows do not need that source-only separator.
    const precedingIndex = doc.childCount - trailingRows - 1;
    if (precedingIndex >= 0 && doc.child(precedingIndex).type.name !== "paragraph") lines.push("");
    markdown = [...lines, ...Array.from({ length: trailingRows }, () => "<br />")].join("\n");
  } else {
    // remark-stringify 固定附加一个格式化换行，它不属于用户正文。
    markdown = markdown.replace(/\n$/u, "");
  }

  if (options.markdownContractVersion !== 6 && parseInlineMentionNodes(markdown).some((node) => node.type === "mention" && node.sourceHref)) {
    throw new EditorMarkdownCodecError("当前服务尚不支持此提及格式，正文已保留");
  }
  const colors = coloredTextSignature(doc);
  if (colors.length > 0) {
    if (options.textColorVersion !== 1) throw new EditorMarkdownCodecError("当前服务尚不支持文字颜色，正文已保留");
    const reopened = ctx.get(parserCtx)(prepareEditorMarkdown(markdown, options));
    if (!reopened || JSON.stringify(coloredTextSignature(reopened)) !== JSON.stringify(colors)) {
      throw new EditorMarkdownCodecError("文字颜色保存校验失败，正文已保留");
    }
  }
  const fonts = coloredTextSignature(doc, TEXT_FONT_MARK);
  if (fonts.length > 0) {
    if (!options.textFontVersion || (options.textFontVersion !== 2 && fonts.some(item => item.marks.some(mark => isDynamicTextFont(JSON.parse(mark).attrs?.fontId))))) throw new EditorMarkdownCodecError("当前服务尚不支持字体，正文已保留");
    const reopened = ctx.get(parserCtx)(prepareEditorMarkdown(markdown, options));
    if (!reopened || JSON.stringify(coloredTextSignature(reopened, TEXT_FONT_MARK)) !== JSON.stringify(fonts)) {
      throw new EditorMarkdownCodecError("字体保存校验失败，正文已保留");
    }
  }
  const unsupported = findUnsupportedMarkdownFormats(markdown, options);
  if (unsupported.length > 0) {
    const first = unsupported[0]!;
    throw new EditorMarkdownCodecError(
      `编辑器生成了协议外 Markdown：${first.type}（第 ${first.startLine + 1} 行）`,
    );
  }
  return markdown;
}

// 选中后删除独立撤销，连续退格仍按原规则分组。
function prepareSelectionDeletion(view: EditorView) {
  const { state } = view;
  const selected = currentTextRange(view);
  if (selected && !selected.empty && !selected.eq(state.selection)) {
    view.dispatch(closeHistory(state.tr.setSelection(selected)));
  } else if (!state.selection.empty) {
    view.dispatch(closeHistory(state.tr));
  }
}

// 快速扩选、撤销后再全选时，keydown 可能先于 selectionchange 到达。
// 即使上一次选区非空，也要核对编辑器内当前选中的范围。
function currentTextRange(view: EditorView) {
  const { dom, state } = view;
  const selection = dom.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) return;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  if (!anchorNode || !focusNode || !dom.contains(anchorNode) || !dom.contains(focusNode)) return;
  const anchor = view.posAtDOM(anchorNode, anchorOffset);
  const head = view.posAtDOM(focusNode, focusOffset);
  if (anchor !== head) return TextSelection.between(state.doc.resolve(anchor), state.doc.resolve(head));
}

/**
 * 唯一的文档变更出口：120ms 静默合并，连续输入最长 500ms；组合输入暂停。
 * 松键、失焦和显式 flush 均同步当前文档，保存入口不会读到父表单旧值。
 */
export function createEditorMarkdownBridge({
  onChange,
  onDocumentChange,
  onCompositionChange,
  onError,
  onReady,
  onValid,
  onSyncErrorChange,
  markdownContractVersion,
  textColorVersion,
  textFontVersion,
}: EditorMarkdownBridgeOptions) {
  return $prose((ctx) => {
    let previousMarkdown: string | undefined;
    let repeatingDelete = false;
    let deletionPending = false;
    let composing = false;
    let maximumSync: ReturnType<typeof setTimeout> | undefined;
    let compositionEnd: ReturnType<typeof setTimeout> | undefined;
    let schedulePending: (() => void) | undefined;
    let pendingSync: ReturnType<typeof setTimeout> | undefined;
    let flushPending: (() => void) | undefined;
    const cancelPending = () => {
      clearTimeout(pendingSync);
      pendingSync = undefined;
      clearTimeout(maximumSync);
      maximumSync = undefined;
    };
    const finishDeletion = () => {
      if (!deletionPending) return;
      deletionPending = false;
      repeatingDelete = false;
      if (pendingSync !== undefined) flushPending?.();
    };
    return new Plugin({
      key: new PluginKey("wenyousite-editor-markdown-bridge"),
      appendTransaction: (transactions, _previous, state) => transactions.some((tr) => tr.docChanged)
        ? adoptEditedTrailingParagraphs(state) : null,
      props: {
        handleDOMEvents: {
          keydown: (view, event) => {
            if (event.isComposing || view.composing) return false;
            if (event.key === "Backspace" || event.key === "Delete") {
              if (!event.defaultPrevented && !event.repeat && event.keyCode !== 229 && view.editable) {
                prepareSelectionDeletion(view);
              }
              deletionPending = true;
              repeatingDelete = event.repeat;
            } else {
              finishDeletion();
            }
            // 保留浏览器/ProseMirror 原生删除、字素和撤销语义。
            return false;
          },
          keyup: (_view, event) => {
            if (event.key === "Backspace" || event.key === "Delete") finishDeletion();
            return false;
          },
          blur: () => { if (!composing) flushPending?.(); return false; },
          compositionstart: () => {
            cancelPending();
            clearTimeout(compositionEnd);
            repeatingDelete = false;
            deletionPending = false;
            composing = true;
            onCompositionChange?.(true);
            return false;
          },
          compositionend: () => {
            // 让 ProseMirror 先接收最后一次组合事务，再恢复辅助同步。
            clearTimeout(compositionEnd);
            compositionEnd = setTimeout(() => {
              composing = false;
              onCompositionChange?.(false);
              schedulePending?.();
            }, 0);
            return false;
          },
        },
        handleKeyDown: (nextView, event) => {
          if (handlePlainNewline(nextView, event)) return true;
          if (
            event.key !== " "
            || event.isComposing
            || event.ctrlKey
            || event.metaKey
            || event.altKey
          ) return false;

          const { state } = nextView;
          const { selection } = state;
          if (selection.empty === false) return false;

          const activeMarks = state.storedMarks ?? selection.$from.marks();
          const beforeMarks = selection.$from.nodeBefore?.marks ?? [];
          const afterMarks = selection.$from.nodeAfter?.marks ?? [];
          const atFormatBoundary = beforeMarks.some((before) =>
            INLINE_FORMAT_MARK_NAMES.has(before.type.name)
            && !afterMarks.some((after) => after.type === before.type),
          );
          if (!atFormatBoundary) return false;

          nextView.dispatch(
            state.tr
              .setStoredMarks([])
              .insertText(" ", selection.from)
              .setStoredMarks(activeMarks),
          );
          return true;
        },
      },
      view: (view) => {
        let failed = false;
        let documentRevision = 0;
        let synchronizedRevision = -1;
        let encodedDoc: ProseNode | undefined;
        let encodedMarkdown: string | undefined;
        const flush = (notify = true) => {
          cancelPending();
          if (composing || view.composing) return null;
          try {
            // 文档为不可变对象；契约版本绑定本插件生命周期，选区/重复 flush 复用已验证结果。
            const markdown = view.state.doc === encodedDoc && encodedMarkdown !== undefined
              ? encodedMarkdown
              : serializeEditorMarkdown(ctx, view.state.doc, { markdownContractVersion, textColorVersion, textFontVersion });
            encodedDoc = view.state.doc;
            encodedMarkdown = markdown;
            const changed = failed || documentRevision !== synchronizedRevision;
            synchronizedRevision = documentRevision;
            const initialized = previousMarkdown !== undefined;
            previousMarkdown = markdown;
            const recovered = failed;
            failed = false;
            if (recovered || !initialized) onSyncErrorChange?.(false);
            if (changed || !notify) onValid?.();
            if (changed && notify) onChange(markdown);
            return markdown;
          } catch (error) {
            failed = true;
            onSyncErrorChange?.(true);
            onError?.(error);
            return null;
          }
        };
        flushPending = () => { flush(); };
        schedulePending = () => {
          if (composing || view.composing) return;
          clearTimeout(pendingSync);
          pendingSync = setTimeout(() => { flush(); }, 120);
          if (repeatingDelete) {
            clearTimeout(maximumSync);
            maximumSync = undefined;
          } else if (maximumSync === undefined) {
            maximumSync = setTimeout(() => { flush(); }, 500);
          }
        };
        flush(false);
        onReady?.(() => flush());
        return {
          update: (nextView, previousState) => {
            if (nextView.state.doc === previousState.doc) return;
            documentRevision++;
            onDocumentChange?.();
            schedulePending?.();
          },
          destroy: () => {
            cancelPending();
            repeatingDelete = false;
            clearTimeout(compositionEnd);
            schedulePending = undefined;
            flushPending = undefined;
            onReady?.(null);
          },
        };
      },
    });
  });
}
