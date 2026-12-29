/** 主题帖详情内的楼层搜索面板，覆盖全部子贴并复用全站搜索结果列表。 */

"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogPopup, DialogPortal,
  DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import {
  isPostSearchKeywordValid,
  useThreadSearchPosts,
} from "@/api/hooks/use-search";
import { PostSearchResultList, type PostSearchSelection } from "@/components/search/post-search-result-list";
import type { FloorOrder } from "@/api/floor-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ThreadPostSearchProps {
  threadId: string;
  viewerId?: string;
  onClose: () => void;
  onSelect?: PostSearchSelection;
  onQueryChange?: () => void;
  floorOrder?: FloorOrder;
}

export function ThreadPostSearch({
  threadId,
  viewerId,
  onClose,
  onSelect,
  onQueryChange,
  floorOrder,
}: ThreadPostSearchProps) {
  const field = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState<string>();
  const keywordValid = keyword !== undefined
    && isPostSearchKeywordValid(keyword);
  const postsQuery = useThreadSearchPosts(threadId, keyword ?? "", keywordValid, viewerId);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onQueryChange?.();
    setKeyword(input.trim());
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport className="items-start pt-[12dvh] sm:pt-[15dvh]">
          <DialogPopup initialFocus={field} className="flex max-h-[75dvh] max-w-feed flex-col p-3 text-sm sm:p-4">
            <DialogTitle className="sr-only">搜索本帖内容</DialogTitle>
            <form className="flex shrink-0 items-center gap-2" role="search" aria-label="帖内正文及楼层搜索" onSubmit={handleSubmit}>
              <Input
                ref={field}
                type="search"
                role="searchbox"
                aria-label="搜索本帖正文及楼层"
                placeholder="搜正文及楼层"
                value={input}
                onChange={(event) => {
                  onQueryChange?.();
                  setInput(event.target.value);
                }}
                className="min-w-0 flex-1"
              />
              <Button type="submit" className="px-3">搜索</Button>
              <DialogCloseButton label="关闭帖内搜索" className="text-muted-foreground" />
            </form>
            {keyword === undefined ? null : !keywordValid ? (
              <p role="alert" className="pt-3 text-sm text-muted-foreground">请输入至少 2 个字符</p>
            ) : (
              <div className="mt-3 min-h-0 overflow-y-auto overscroll-contain">
                <PostSearchResultList keyword={keyword} query={postsQuery} context="thread" onSelect={onSelect} floorOrder={floorOrder} />
              </div>
            )}
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
