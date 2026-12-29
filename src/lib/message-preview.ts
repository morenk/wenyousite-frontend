/** 收件箱不让整篇长文成为链接。只截取预览，展开时始终回到原文。 */
export function messagePreview(content: unknown) {
  const body = typeof content === "string" ? content.trim() : "";
  const lines = body.split(/\r\n|[\r\n]/, 5);
  const preview = Array.from(lines.slice(0, 4).join("\n"));
  if (preview.length <= 140 && lines.length <= 4) return;
  return preview.slice(0, 140).join("").trimEnd() + "…";
}
