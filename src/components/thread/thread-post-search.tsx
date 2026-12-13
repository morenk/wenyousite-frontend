/** 主题帖详情内的楼层搜索面板，覆盖全部子贴并复用全站搜索结果列表。 */

"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  isPostSearchKeywordValid,
  useThreadSearchPosts,
} from "@/api/hooks/use-search";
import { PostSearchResultList } from "@/components/search/post-search-result-list";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface ThreadPostSearchProps {
  threadId: string;
  viewerId?: string;
  onClose: () => void;
  onSelect?: () => void;
}

export function ThreadPostSearch({
  threadId,
  viewerId,
  onClose,
  onSelect,
}: ThreadPostSearchProps) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState<string>();
  const keywordValid = keyword !== undefined
    && isPostSearchKeywordValid(keyword);
  const postsQuery = useThreadSearchPosts(threadId, keyword ?? "", keywordValid, viewerId);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setKeyword(input.trim());
  };

  return (
    <Card aria-label="帖内楼层搜索">
      <CardHeader className="border-b">
        <CardTitle>搜索本帖内容</CardTitle>
        <CardAction>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="关闭帖内搜索"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="flex gap-2" role="search" onSubmit={handleSubmit}>
          <Input
            type="search"
            role="searchbox"
            aria-label="搜索本帖楼层关键词"
            placeholder="输入至少 2 个字符"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            autoFocus
          />
          <Button type="submit">搜索</Button>
        </form>

        {keyword === undefined ? null : !keywordValid ? (
          <p role="alert" className="py-2 text-center text-sm text-muted-foreground">
            请输入至少 2 个字符
          </p>
        ) : (
          <PostSearchResultList query={postsQuery} context="thread" onSelect={onSelect} />
        )}
      </CardContent>
    </Card>
  );
}
