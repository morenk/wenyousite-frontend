/** 搜索页：输入框（URL ?q= 同步）+ 搜索结果 */

"use client";

import { Suspense, useRef } from "react";
import { useQueryState } from "nuqs";
import { Search } from "lucide-react";
import { SearchResults } from "@/components/search/search-results";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageShell } from "@/components/layout/page-shell";
import { PageRouteFallback } from "@/components/layout/page-route-fallback";
import { searchQueryParser, searchTabParser } from "@/lib/url-state";
import { PageHeader } from "@/components/layout/page-header";

const placeholders = {
  threads: "搜索主题",
  moments: "搜索动态",
  posts: "搜索正文及楼层",
  users: "搜索用户",
};

function SearchPageInner() {
  const [tab] = useQueryState("tab", searchTabParser);
  const [q, setQuery] = useQueryState("q", searchQueryParser.withOptions({
    history: "push",
    shallow: true,
  }));
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = inputRef.current?.value.trim() ?? "";
    void setQuery(value || null);
  };

  return (
    <PageShell width="feed">
      <PageHeader
        title="搜索"
        variant="compact"
        purpose="functional"
        toolbar={
          <form onSubmit={handleSubmit} className="flex items-center gap-2" role="search">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                key={q}
                defaultValue={q}
                ref={inputRef}
                autoFocus={!q}
                aria-label={placeholders[tab]}
                enterKeyHint="search"
                placeholder={placeholders[tab]}
                className="pl-9"
              />
            </div>
            <Button type="submit">搜索</Button>
          </form>
        }
      />

      <SearchResults keyword={q.trim()} />
    </PageShell>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={<PageRouteFallback variant="feed" />}
    >
      <SearchPageInner />
    </Suspense>
  );
}
