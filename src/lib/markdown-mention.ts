import { parseMentionTarget } from "@/lib/mention";

type MentionMarkdownNode = {
  type?: string;
  url?: string;
  data?: object;
  children?: MentionMarkdownNode[];
  value?: string;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
};

/** 按原始 Markdown 标签判定，避免显示文字的格式、转义或实体在解析后混入提及。 */
export function mentionLinkSource(source: string, position: MentionMarkdownNode["position"]) {
  const start = position?.start?.offset;
  const end = position?.end?.offset;
  if (start === undefined || end === undefined) return null;
  const match = /^\[(@[^\]\r\n]{1,32})\]\((\/users\/[^)\r\n]+)\)$/u.exec(source.slice(start, end));
  if (!match) return null;
  const target = parseMentionTarget(match[2], match[1]);
  return target ? { target, label: match[1]! } : null;
}

/** v6 标签是昵称原文；外层格式照常解析，标签内的 *、反引号及实体保持字面。 */
export function remarkCanonicalMentions() {
  return (tree: MentionMarkdownNode, file: { value?: unknown }) => {
    const source = String(file.value ?? "");
    const visit = (node: MentionMarkdownNode) => {
      if (node.type === "link" && node.position?.start?.offset !== undefined && node.position.end?.offset !== undefined) {
        const mention = mentionLinkSource(source, node.position);
        // 显示相同的 [**@姓名**](…) 和 **[@姓名](…)** 只有后者具有提及语义。
        if (!mention && parseMentionTarget(node.url, "@_")) {
          node.data = { ...node.data, wenyouUserLink: true };
        }
        if (mention && mention.target.mode !== "LEGACY") {
          node.children = [{ type: "text", value: mention.label }];
          return;
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}
