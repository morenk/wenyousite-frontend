import type { Node } from "@milkdown/kit/prose/model";
import { parseMentionTarget } from "@/lib/mention";
import { parseInternalReference } from "@/lib/internal-reference";

/** 提及和传送门在模型中是带链接的文字，但行内排版只能作用于普通文字和普通链接。 */
export function isFormattableText(node: Node): boolean {
  if (!node.isText) return false;
  const link = node.marks.find(mark => mark.type.name === "link");
  if (!link) return true;
  // 同一用户地址也能作为普通链接，只有原文明确区分时才跳过提及判定。
  if (link.attrs.sourceUserLink !== true && parseMentionTarget(link.attrs.href, node.text)) return false;
  return !parseInternalReference(link.attrs.href);
}
