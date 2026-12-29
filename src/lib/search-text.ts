/** 搜索按字面量匹配，保留原始文本的 UTF-16 坐标供 DOM Range 使用。 */
export function keywordPattern(keyword: string) {
  const escaped = keyword.trim().replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return escaped ? new RegExp(escaped, "giu") : null;
}

/** 先在已授权的纯文本里查找，再截取上下文；避免在大字窄栏中把命中截到折叠行。 */
export function searchExcerpt(text: string, keyword: string, before = 7) {
  const match = keywordPattern(keyword)?.exec(text);
  if (!match) return text;
  // 长正文只展开命中两侧的有限窗口，双倍长度兼容 UTF-16 代理对。
  const after = 68;
  const end = match.index + match[0].length;
  const prefix = Array.from(text.slice(Math.max(0, match.index - 2 * before - 1), match.index));
  const suffix = Array.from(text.slice(end, end + 2 * after + 1));
  return (prefix.length > before ? "…" : "") + prefix.slice(-before).join("") +
    match[0] + suffix.slice(0, after).join("") + (suffix.length > after ? "…" : "");
}
