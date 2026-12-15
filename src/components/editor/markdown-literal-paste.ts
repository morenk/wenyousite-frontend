import { MENTION_SOURCE_HREF_ATTRIBUTE, MENTION_SOURCE_LABEL_ATTRIBUTE, parseMentionTarget } from "@/lib/mention";
import { editorViewOptionsCtx, schemaCtx } from "@milkdown/core";
import {
  DOMParser,
  DOMSerializer,
  Fragment,
  type ParseRule,
  Slice,
  type Schema,
  type Mark,
} from "@milkdown/kit/prose/model";
import { Plugin, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { handleInternalReferenceUrlPaste } from "@/components/shared/internal-reference-editor-dom";
import {
  createSiteClipboardEnvelope,
  createSiteClipboardPayloadFromNodes,
  parseSiteClipboardHtml,
} from "@/lib/site-clipboard";
import { STICKER_INLINE_NODE_NAME } from "@/lib/sticker-inline";
import { WENYOU_ALIGNMENT_ATTRIBUTE } from "@/lib/markdown-alignment";
import { crossesEditorLinks } from "./editor-link-command";
import { withoutAutomaticTrailingContent } from "./editor-trailing-paragraph";
import { isPasteAllowedTextFont, readTextFont, TEXT_FONT_ATTRIBUTE, TEXT_FONT_V2_ATTRIBUTE, TEXT_FONT_SELECTOR, TEXT_FONT_MARK } from "@/lib/markdown-text-font";

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DIV", "FIGCAPTION", "FIGURE",
  "FOOTER", "HEADER", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "MAIN",
  "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TR", "UL",
]);
const NON_VISIBLE_HTML_TAGS = new Set([
  "HEAD", "NOSCRIPT", "SCRIPT", "STYLE", "SVG", "TEMPLATE",
]);

/** text/plain 缺失时，从 HTML 中提取稳定的 LF 文本，不执行其中的标签。 */
export function extractClipboardHtmlText(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  let output = "";
  const append = (value: string) => {
    output += value;
  };
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      append(node.textContent ?? "");
      return;
    }
    if (!(node instanceof HTMLElement)) {
      node.childNodes.forEach(visit);
      return;
    }
    if (NON_VISIBLE_HTML_TAGS.has(node.tagName)) return;
    if (node.tagName === "BR") {
      append("\n");
      return;
    }
    const before = output.length;
    node.childNodes.forEach(visit);
    if ((node.tagName === "TD" || node.tagName === "TH") && output.length > before) {
      append("\t");
    } else if (BLOCK_TAGS.has(node.tagName) && output.length > before && !output.endsWith("\n")) {
      append("\n");
    }
  };
  template.content.childNodes.forEach(visit);
  template.remove();
  return output.replace(/[\t ]+\n/gu, "\n").replace(/\n+$/u, "");
}

function createLiteralSlice(view: EditorView, text: string, marks: readonly Mark[]): Slice | null {
  const paragraph = view.state.schema.nodes.paragraph;
  if (!paragraph || !text) return null;
  const nodes = text.replace(/\r\n?/g, "\n").split("\n").map((line) =>
    paragraph.create(null, line ? view.state.schema.text(line, paragraph.allowedMarks(marks)) : undefined),
  );
  return new Slice(Fragment.fromArray(nodes), 0, 0);
}

function setSelectionNear(view: EditorView, position: number) {
  const clamped = Math.max(0, Math.min(position, view.state.doc.content.size));
  const selection = TextSelection.near(view.state.doc.resolve(clamped));
  if (!selection.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selection));
}

export function insertLiteralClipboardText(
  view: EditorView,
  text: string,
  position?: number,
): boolean {
  if (position !== undefined) setSelectionNear(view, position);
  const { selection, storedMarks } = view.state;
  const split = crossesEditorLinks(view.state.doc, selection.from, selection.to);
  const marks = (storedMarks ?? (selection.empty ? selection.$from.marks() : selection.$from.marksAcross(selection.$to)) ?? [])
    .filter(mark => mark.type.name !== TEXT_FONT_MARK && (!split || mark.type.name !== "link"));
  if (text && !/[\r\n]/u.test(text)) {
    view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.text(text, marks), false).scrollIntoView());
    return true;
  }
  const slice = createLiteralSlice(view, text, marks);
  if (!slice) return false;
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}

function finishHandledClipboardEvent(event: ClipboardEvent | DragEvent) {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function pasteStructuredSiteFragment(view: EditorView, html: string): boolean {
  const template = document.createElement("template");
  template.innerHTML = html;
  const envelope = template.content.firstElementChild;
  if (!envelope) return false;
  if (!view.state.schema.nodes["image-block"]) {
    envelope.querySelectorAll('img[data-type="image-block"]').forEach((image) => {
      image.replaceWith(document.createTextNode("[图片]"));
    });
  }
  if (!view.state.schema.nodes[STICKER_INLINE_NODE_NAME]) {
    envelope.querySelectorAll(`img[data-type="${STICKER_INLINE_NODE_NAME}"]`).forEach((image) => {
      image.replaceWith(document.createTextNode("[表情]"));
    });
  }
  const parser = createEditorClipboardParser(view);
  const hasTopLevelAlignment = Array.from(envelope.children).some((child) =>
    ["P", "H2", "H3"].includes(child.tagName)
      && child.hasAttribute(WENYOU_ALIGNMENT_ATTRIBUTE),
  );
  let slice = hasTopLevelAlignment
    ? new Slice(parser.parse(envelope, {
        preserveWhitespace: true,
        context: view.state.selection.$from,
      }).content, 0, 0)
    : parser.parseSlice(envelope, {
        preserveWhitespace: true,
        context: view.state.selection.$from,
      });
  view.someProp("transformPasted", (transform) => {
    slice = transform(slice, view, false);
  });
  if (slice.size === 0) return false;
  view.dispatch(
    view.state.tr
      .replaceSelection(slice)
      .scrollIntoView()
      .setMeta("paste", true)
      .setMeta("uiEvent", "paste"),
  );
  return true;
}

function handleSiteFragmentPaste(view: EditorView, event: ClipboardEvent, allowTextFont: boolean): boolean {
  const html = event.clipboardData?.getData("text/html") ?? "";
  const payload = parseSiteClipboardHtml(html);
  if (!payload) return false;
  // 粘贴会新建内容：退役字体只在原文载入／编辑时保源，不随复制新增。
  const template = document.createElement("template");
  template.innerHTML = payload.html;
  template.content.querySelectorAll(TEXT_FONT_SELECTOR).forEach(element => {
    if (!allowTextFont || !isPasteAllowedTextFont(readTextFont(element) ?? "")) {
      element.removeAttribute(TEXT_FONT_ATTRIBUTE); element.removeAttribute(TEXT_FONT_V2_ATTRIBUTE);
    }
  });
  const pastedHtml = template.innerHTML;
  const pasted = !allowTextFont || payload.source === "editor"
    || pastedHtml.includes(WENYOU_ALIGNMENT_ATTRIBUTE)
    ? pasteStructuredSiteFragment(view, pastedHtml)
    : view.pasteHTML(pastedHtml, event);
  if (!pasted) return false;
  finishHandledClipboardEvent(event);
  view.focus();
  return true;
}

/** 无本站 v1/v2 envelope 的内容一律按系统可见文字插入。 */
export function handleLiteralClipboardPaste(view: EditorView, event: ClipboardEvent): boolean {
  const clipboard = event.clipboardData;
  if (!clipboard) return false;
  if (clipboard.files?.length) {
    finishHandledClipboardEvent(event);
    return true;
  }
  const plain = clipboard.getData("text/plain");
  const html = clipboard.getData("text/html");
  const text = plain || extractClipboardHtmlText(html);
  if (!text) {
    if (!html) return false;
    finishHandledClipboardEvent(event);
    return true;
  }
  if (!insertLiteralClipboardText(view, text)) return false;
  finishHandledClipboardEvent(event);
  view.focus();
  return true;
}

function handleExternalDrop(view: EditorView, event: DragEvent): boolean {
  if (view.dragging) return false;
  const transfer = event.dataTransfer;
  if (!transfer) return false;
  if (transfer.files.length > 0) {
    finishHandledClipboardEvent(event);
    return true;
  }

  const plain = transfer.getData("text/plain");
  const html = transfer.getData("text/html");
  const text = plain || extractClipboardHtmlText(html);
  if (!text) {
    if (!html) return false;
    finishHandledClipboardEvent(event);
    return true;
  }
  const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
    ?? view.state.selection.from;
  setSelectionNear(view, position);

  const handled = insertLiteralClipboardText(view, text);
  if (!handled) return false;
  finishHandledClipboardEvent(event);
  view.focus();
  return true;
}

function markClipboardMention(anchor: HTMLAnchorElement) {
  const target = parseMentionTarget(anchor.getAttribute("href"), anchor.textContent);
  if (!target) return;
  anchor.setAttribute(MENTION_SOURCE_HREF_ATTRIBUTE, target.sourceHref);
  anchor.setAttribute(MENTION_SOURCE_LABEL_ATTRIBUTE, anchor.textContent!);
}

/** HTML 与纯文本均从同一批真实提及投影，不能用另一个同址同名节点猜来源。 */
function serializeClipboardContent(base: DOMSerializer, content: Fragment, document: Document) {
  const sources: HTMLAnchorElement[] = [];
  const serializer = new DOMSerializer(base.nodes, {
    ...base.marks,
    link(mark, inline) {
      const spec = base.marks.link!(mark, inline);
      if (mark.attrs.sourceUserLink || !parseMentionTarget(mark.attrs.href, "@_")) return spec;
      const result = DOMSerializer.renderSpec(document, spec);
      sources.push(result.dom as HTMLAnchorElement);
      return result;
    },
  });
  const fragment = serializer.serializeFragment(content, { document });
  sources.forEach(markClipboardMention);
  return fragment;
}

function createEditorClipboardSerializer(schema: Schema): DOMSerializer {
  const base = DOMSerializer.fromSchema(schema);
  return new class extends DOMSerializer {
    constructor() {
      super(base.nodes, base.marks);
    }

    override serializeFragment(
      fragment: Fragment,
      options: { document?: Document } = {},
      target?: HTMLElement | DocumentFragment,
    ) {
      const clipboardDocument = options.document ?? document.implementation.createHTMLDocument("");
      const content = withoutAutomaticTrailingContent(fragment);
      const serialized = serializeClipboardContent(base, content, clipboardDocument);
      // 原独立链接包住 label 的 marks；不把一次链接复制成多个相邻链接。
      let index = 0;
      content.forEach((node) => {
        const target = serialized.childNodes[index++];
        const link = node.firstChild?.marks.find((mark) => mark.type.name === "link" && mark.attrs.sourceLinkStandalone);
        if (node.type.name !== "paragraph" || !link || !(target instanceof Element)) return;
        const children = [];
        for (let i = 0; i < node.childCount; i++) {
          const child = node.child(i);
          if (!child.isText || !child.marks.some((mark) => mark.eq(link))) return;
          children.push(child.mark(child.marks.filter((mark) => mark.type.name !== "link")));
        }
        const anchor = clipboardDocument.createElement("a");
        anchor.setAttribute("href", link.attrs.href);
        if (link.attrs.title != null) anchor.setAttribute("title", link.attrs.title);
        anchor.append(base.serializeFragment(Fragment.fromArray(children), { document: clipboardDocument }));
        if (!link.attrs.sourceUserLink) markClipboardMention(anchor);
        target.replaceChildren(anchor);
      });
      const envelope = createSiteClipboardEnvelope(
        serialized.childNodes,
        "editor",
        clipboardDocument,
      );
      const output = target ?? clipboardDocument.createDocumentFragment();
      output.appendChild(envelope);
      return output;
    }
  }();
}

function createEditorClipboardParser(view: EditorView): DOMParser {
  const { schema, selection } = view.state;
  // 每个用户链接都是独立来源。避开选区两侧已占用的编号，连续粘贴也不能拼合两个同名提及。
  const neighbors = [selection.$from.nodeBefore, selection.$to.nodeAfter];
  let boundary = Math.min(0, ...neighbors.flatMap((node) =>
    node?.marks.filter((mark) => mark.type.name === "link").map((mark) => mark.attrs.sourceLinkBoundary ?? 0) ?? []));
  const base = DOMParser.fromSchema(schema);
  const rules: ParseRule[] = [];
  const imageBlockType = schema.nodes["image-block"];
  const stickerType = schema.nodes[STICKER_INLINE_NODE_NAME];
  if (stickerType) {
    rules.push({
      tag: `img[data-type="${STICKER_INLINE_NODE_NAME}"]`,
      node: stickerType.name,
      priority: 1_000,
      getAttrs: (element) => ({
        assetId: element.getAttribute("data-asset-id") ?? "",
        src: element.getAttribute("src") ?? "",
        alt: element.getAttribute("alt") ?? "表情",
      }),
    });
  }
  if (imageBlockType) {
    rules.push({
      tag: 'img[data-type="image-block"]',
      node: imageBlockType.name,
      priority: 1_000,
      getAttrs: (element) => ({
        src: element.getAttribute("src") ?? "",
        caption: element.getAttribute("caption") ?? "",
        ratio: Number(element.getAttribute("ratio") ?? "1"),
        textAlign: element.getAttribute(WENYOU_ALIGNMENT_ATTRIBUTE) === "center"
          || element.getAttribute(WENYOU_ALIGNMENT_ATTRIBUTE) === "right"
          ? element.getAttribute(WENYOU_ALIGNMENT_ATTRIBUTE)
          : "left",
      }),
    });
  }
  const sourceRules = base.rules.map((rule) => {
    if (typeof rule.tag !== "string" || rule.mark !== "link") return rule;
    return { ...rule, getAttrs(element: HTMLElement) {
      const attrs = rule.getAttrs?.(element) ?? rule.attrs ?? {};
      if (attrs === false) return false;
      const parent = element.parentElement;
      const target = parseMentionTarget(element.getAttribute("href"), "@_");
      const source = parseMentionTarget(element.getAttribute(MENTION_SOURCE_HREF_ATTRIBUTE), element.getAttribute(MENTION_SOURCE_LABEL_ATTRIBUTE));
      return {
        ...attrs,
        sourceLinkBoundary: target ? --boundary : null,
        sourceLinkStandalone: parent?.tagName === "P" && parent.childNodes.length === 1,
        // v6 仅接受成对保源属性。旧 bare 用户链接沿用原有识别规则。
        sourceUserLink: Boolean(target && target.mode !== "LEGACY" && !source),
      };
    } };
  });
  return new DOMParser(schema, [...rules, ...sourceRules]);
}

/** 所有复制、粘贴与外部拖放事务统一从 ProseMirror 插件入口进入文档。 */
export function createEditorMarkdownPastePlugin({ allowTextFont = true } = {}) {
 return $prose((ctx) => {
  const schema = ctx.get(schemaCtx);
  const baseSerializer = DOMSerializer.fromSchema(schema);
  ctx.update(editorViewOptionsCtx, (options) => ({
    ...options,
    clipboardSerializer: createEditorClipboardSerializer(schema),
    clipboardTextSerializer: (slice, view) => {
      // 复制需要来源URL，但临时img不得在活动document发起原件请求。
      const clipboardDocument = document.implementation.createHTMLDocument("");
      const serialized = serializeClipboardContent(baseSerializer, withoutAutomaticTrailingContent(slice.content), clipboardDocument);
      for (const anchor of serialized.querySelectorAll("a")) {
        const target = parseMentionTarget(anchor.getAttribute(MENTION_SOURCE_HREF_ATTRIBUTE), anchor.getAttribute(MENTION_SOURCE_LABEL_ATTRIBUTE));
        if (!target) continue;
        const source = Array.from(view.dom.querySelectorAll<HTMLAnchorElement>("a[data-mention-display]"))
          .find((item) => item.getAttribute("href") === target.sourceHref && item.textContent === anchor.textContent);
        if (source) {
          anchor.setAttribute("data-mention-display", source.dataset.mentionDisplay!);
        }
      }
      return createSiteClipboardPayloadFromNodes(
        serialized.childNodes,
        "editor",
        clipboardDocument,
      ).text;
    },
  }));

  return new Plugin({
    props: {
      handleDOMEvents: {
        paste: (view, event) => {
          if (event.clipboardData?.files?.length) {
            return handleLiteralClipboardPaste(view, event);
          }
          if (handleSiteFragmentPaste(view, event, allowTextFont)) return true;
          if (handleInternalReferenceUrlPaste(view, event)) {
            view.focus();
            return true;
          }
          return handleLiteralClipboardPaste(view, event);
        },
        drop: handleExternalDrop,
      },
    },
  });
});
}
export const editorMarkdownPastePlugin = createEditorMarkdownPastePlugin();
