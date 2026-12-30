"use client";

import { useEffect } from "react";
import { getDiscussionReadingTop } from "@/lib/discussion-target-reveal";
import { keywordPattern } from "@/lib/search-text";

type Kind = "thread" | "body" | "post" | "moment" | "user";
type Match = { kind: Kind; id: string; keyword: string };
let pending: Match | undefined;
let expiration: number | undefined;

// 帖内检索可能含有私密关键词。仅在当前文档内短暂交接，不拼进 URL 或持久化。
export function rememberSearchMatch(kind: Kind, id: string, keyword?: string) {
  window.clearTimeout(expiration);
  pending = keyword ? { kind, id, keyword } : undefined;
  if (pending) expiration = window.setTimeout(() => { pending = undefined; }, 30_000);
}

function targets(kind: Kind, id: string) {
  switch (kind) {
    case "thread": return [document.querySelector('[data-slot="thread-detail-header"] h1')];
    case "body": return [document.querySelector('[data-slot="subthread-body"] [data-slot="markdown-content"]')];
    case "post": return [document.getElementById(`floor-content-${id}`) ?? document.getElementById(`reply-content-${id}`)];
    case "moment": return [document.getElementById("moment-detail-title"), document.querySelector('[data-slot="moment-body"]')];
    case "user": return [document.querySelector('[data-slot="profile-name"]'), document.querySelector('[data-slot="profile-bio"]')];
  }
}

/** 在已渲染的正文中跨行内格式查找。Range 不改 DOM，也不占用用户选区。 */
export function findSearchRange(root: Element, keyword: string) {
  const pattern = keywordPattern(keyword);
  if (!pattern) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Node; offset: number }[] = [];
  let text = "";
  let block: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || !node.nodeValue || parent.closest('script,style,[hidden],[aria-hidden="true"],textarea,[contenteditable="true"],.sr-only')) continue;
    const next = parent.closest("p,li,td,th,pre,blockquote,h1,h2,h3,h4,h5,h6");
    if (next !== block && nodes.length) text += "\n";
    block = next;
    nodes.push({ node, offset: text.length });
    text += node.nodeValue;
  }
  const match = pattern.exec(text);
  if (!match) return;
  const end = match.index + match[0].length;
  const first = nodes.findLast(({ offset }) => offset <= match.index)!;
  const last = nodes.findLast(({ offset }) => offset < end)!;
  const range = document.createRange();
  range.setStart(first.node, match.index - first.offset);
  range.setEnd(last.node, end - last.offset);
  return range;
}

export function useSearchMatch(kind: Kind, id?: string) {
  useEffect(() => {
    const match = pending;
    if (!match || match.kind !== kind || match.id !== id) return;
    let highlight: Highlight | undefined;
    let timer: number | undefined;
    const clear = () => {
      if (highlight && CSS.highlights.get("search-match") === highlight) CSS.highlights.delete("search-match");
    };
    // 等定位遮罩揭开、正文焦点交接完成，再按命中文字修正长文滚动。
    const frame = requestAnimationFrame(() => {
      if (pending !== match) return;
      pending = undefined;
      window.clearTimeout(expiration);
      for (const root of targets(kind, id)) {
        if (!root) continue;
        const range = findSearchRange(root, match.keyword);
        if (!range) continue;
        const rect = range.getBoundingClientRect();
        const top = getDiscussionReadingTop();
        if (rect.height && (rect.top < top || rect.bottom > window.innerHeight - 96)) {
          window.scrollBy({ top: rect.top - Math.max(top, window.innerHeight / 3), behavior: "instant" });
        }
        if (typeof Highlight !== "undefined" && CSS.highlights) {
          highlight = new Highlight(range);
          CSS.highlights.set("search-match", highlight);
          timer = window.setTimeout(clear, 2_400);
        }
        break;
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      clear();
    };
  }, [id, kind]);
}
