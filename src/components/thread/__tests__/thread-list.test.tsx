/** ThreadList 组件测试：loading/error/empty/data 四态 + 回调 */

import { describe, test, expect, vi, afterEach } from "vitest";
import {
  render as testingLibraryRender,
  screen,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import * as preview from "@/lib/markdown-preview";
import { ThreadList } from "@/components/thread/thread-list";
import type { ThreadCardData } from "@/api/hooks/use-threads";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

afterEach(() => cleanup());

function render(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return testingLibraryRender(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

const sampleThread: ThreadCardData = {
  id: "t1",
  title: "测试帖",
  category: "RPG",
  categoryInfo: { slug: "RPG", name: "角色扮演", isActive: true },
  status: "RECRUITING",
  visibility: "PUBLIC",
  published: true,
  pinned: false,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  deletedAt: null,
  tipTotal: "0",
  owner: { id: "u1", username: "author", avatar: null, level: 1 },
  defaultSubthread: { id: "s1", title: "主帖", lastPostAt: null },
  topicTags: [],
  _count: { members: 1, players: 1, posts: 1 },
  preview: "预览内容",
  coverImages: [],
  coverMedia: null,
};

describe("ThreadList", () => {
  test("loading 状态显示骨架屏", () => {
    render(
      <ThreadList
        threads={[]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={true}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByRole("status", { name: "正在加载主题帖" })).toBeInTheDocument();
    expect(document.querySelectorAll("[data-slot='skeleton']")).toHaveLength(21);
  });

  test("空列表显示 EmptyState", () => {
    render(
      <ThreadList
        threads={[]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText("还没有主题帖")).toBeInTheDocument();
  });

  test("搜索场景可复用列表并覆盖空态文案", () => {
    render(
      <ThreadList
        threads={[]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
        emptyTitle="没有匹配的主题帖"
      />,
    );
    expect(screen.getByText("没有匹配的主题帖")).toBeInTheDocument();
  });

  test("错误状态显示重试按钮", () => {
    const onRetry = vi.fn();
    render(
      <ThreadList
        threads={[]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={new Error("网络错误")}
        onLoadMore={() => {}}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText("加载失败")).toBeInTheDocument();
    expect(screen.getByText("重试")).toBeInTheDocument();
  });

  test("数据列表渲染 ThreadCard", () => {
    render(
      <ThreadList
        threads={[sampleThread]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText("测试帖")).toBeInTheDocument();
    expect(screen.getByText("author")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="category-marker"]')).toBeNull();
  });

  test("无更多数据时显示'没有更多了'", () => {
    render(
      <ThreadList
        threads={[sampleThread]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText("没有更多了")).toBeInTheDocument();
  });

  test("加载更多时显示 spinner", () => {
    render(
      <ThreadList
        threads={[sampleThread]}
        hasNextPage={true}
        isFetchingNextPage={true}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    const spinners = document.querySelectorAll(".lucide-loader-circle");
    expect(spinners.length).toBeGreaterThanOrEqual(1);
  });

  test("筛选刷新时保留旧内容并暂停旧分页提示", () => {
    render(
      <ThreadList
        threads={[sampleThread]}
        hasNextPage={true}
        isFetchingNextPage={false}
        isLoading={false}
        isRefreshing
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );

    expect(screen.getByText("测试帖")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "正在更新列表" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "主题帖列表" }).parentElement).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.queryByText("没有更多了")).not.toBeInTheDocument();
  });

  test("点击重试按钮调用 onRetry", () => {
    const onRetry = vi.fn();
    render(
      <ThreadList
        threads={[]}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={new Error("err")}
        onLoadMore={() => {}}
        onRetry={onRetry}
      />,
    );
    fireEvent.click(screen.getByText("重试"));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  test("多条数据正确渲染", () => {
    const threads = [
      { ...sampleThread, id: "t1", title: "帖1" },
      { ...sampleThread, id: "t2", title: "帖2" },
      { ...sampleThread, id: "t3", title: "帖3" },
    ];
    render(
      <ThreadList
        threads={threads}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText("帖1")).toBeInTheDocument();
    expect(screen.getByText("帖2")).toBeInTheDocument();
    expect(screen.getByText("帖3")).toBeInTheDocument();
  });

  test("重复 id 兜底去重：同一帖只渲染一次", () => {
    const threads = [
      { ...sampleThread, id: "t1", title: "重复帖" },
      { ...sampleThread, id: "t1", title: "重复帖" },
      { ...sampleThread, id: "t2", title: "正常帖" },
    ];
    const { container } = render(
      <ThreadList
        threads={threads}
        hasNextPage={false}
        isFetchingNextPage={false}
        isLoading={false}
        error={null}
        onLoadMore={() => {}}
        onRetry={() => {}}
      />,
    );
    // 同一 id 只渲染一次（按标题出现次数断言）
    expect(screen.getAllByText("重复帖").length).toBe(1);
    expect(screen.getAllByText("正常帖").length).toBe(1);
    expect(container.querySelectorAll("a[href*='/threads/t1']").length).toBe(1);
  });
});

 test("已有主题的刷新失败保留卡片且可重试，权限失效隐藏旧内容", () => {
   const retry = vi.fn();
   const props = { threads: [sampleThread], isLoading: false, hasNextPage: true, isFetchingNextPage: false, onLoadMore: vi.fn(), onRetry: retry };
   const { rerender } = render(<ThreadList {...props} error={new Error("offline")} />);
   expect(screen.getByText("测试帖")).toBeInTheDocument();
   fireEvent.click(screen.getByRole("button", { name: "重试" }));
   expect(retry).toHaveBeenCalledTimes(1);
   rerender(<ThreadList {...props} error={{ code: 40100 }} />);
   expect(screen.queryByText("测试帖")).not.toBeInTheDocument();
 });

test("追加分页只处理新增和更新的主题摘要", () => {
  const format = vi.spyOn(preview, "formatMarkdownPreview");
  try {
    const client = new QueryClient();
    const rows = Array.from({ length: 20 }, (_, index) => ({
      ...sampleThread, id: String(index), preview: "摘要" + index,
    }));
    const list = (threads: ThreadCardData[], pending = false) => (
      <QueryClientProvider client={client}>
        <ThreadList threads={threads} isLoading={false} error={null} hasNextPage
          isFetchingNextPage={pending} onLoadMore={vi.fn()} onRetry={vi.fn()} />
      </QueryClientProvider>
    );
    const { rerender } = testingLibraryRender(list(rows));
    expect(format).toHaveBeenCalledTimes(20);
    rerender(list(rows, true));
    rerender(list([...rows, { ...sampleThread, id: "20", preview: "新主题摘要" }]));
    expect(screen.getByText("新主题摘要")).toBeInTheDocument();
    expect(format).toHaveBeenCalledTimes(21);
    rerender(list([...rows, { ...sampleThread, id: "0", preview: "已编辑" }]));
    expect(screen.getByText("已编辑")).toBeInTheDocument();
    expect(screen.queryByText("摘要0")).toBeNull();
    expect(format).toHaveBeenCalledTimes(22);
  } finally {
    format.mockRestore();
  }
});

test("首页只提升第一张卡片的可信静态封面加载优先级", () => {
  const threads = ["甲", "乙"].map((id) => ({
    ...sampleThread, id, coverImages: ["/" + id + ".gif"],
    coverMedia: { url: "/" + id + ".gif", animated: true, posterUrl: "/" + id + ".webp" },
  }));
  const { container } = render(
    <ThreadList threads={threads} prioritizeFirstCover isLoading={false} error={null}
      hasNextPage={false} isFetchingNextPage={false} onLoadMore={vi.fn()} onRetry={vi.fn()} />,
  );
  const [first, second] = container.querySelectorAll("img[data-cover-poster]");
  expect(first).toHaveAttribute("fetchpriority", "high");
  expect(second).not.toHaveAttribute("fetchpriority", "high");
  expect(second).toHaveAttribute("loading", "lazy");
  expect(container.querySelector("[data-cover-animation]")).toBeNull();
});
