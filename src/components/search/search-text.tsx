import { keywordPattern, searchExcerpt } from "@/lib/search-text";

export function SearchText({ text, keyword, context }: {
  text: string;
  keyword?: string;
  context?: number;
}) {
  if (!keyword) return text;
  const pattern = keywordPattern(keyword);
  if (!pattern) return text;
  const display = context === undefined ? text : searchExcerpt(text, keyword, context);
  const parts = [];
  let start = 0;
  for (const match of display.matchAll(pattern)) {
    parts.push(display.slice(start, match.index));
    parts.push(<mark className="bg-warning-soft text-foreground" key={match.index}>{match[0]}</mark>);
    start = match.index + match[0].length;
  }
  parts.push(display.slice(start));
  return <>{parts}</>;
}
