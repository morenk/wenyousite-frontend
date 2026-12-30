/** SearchResults 组件测试：分类惰性加载、短词提示与楼层分页。 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render as testingLibraryRender,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { SearchResults } from "@/components/search/search-results";

const {
  mockUseSearchThreads,
  mockUseSearchUsers,
  mockUseSearchPosts,
  mockUseSearchMoments,
  mockFetchNextPage,
  mockMomentMasonry,
} = vi.hoisted(() => ({
  mockUseSearchThreads: vi.fn(),
  mockUseSearchUsers: vi.fn(),
  mockUseSearchPosts: vi.fn(),
  mockUseSearchMoments: vi.fn(),
  mockFetchNextPage: vi.fn(),
  mockMomentMasonry: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, onNavigate, ...props }: { children: React.ReactNode; href: string; onNavigate?: () => void }) => (
    <a href={href} onClick={onNavigate} {...props}>{children}</a>
  ),
}));

vi.mock("@/api/hooks/use-search", () => ({
  useSearchThreads: mockUseSearchThreads,
  useSearchUsers: mockUseSearchUsers,
  useSearchPosts: mockUseSearchPosts,
  useSearchMoments: mockUseSearchMoments,
  isPostSearchKeywordValid: (q: string) => Array.from(q.trim()).length >= 2,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock("@/components/moment/moment-masonry", () => ({
  MomentMasonry: (props: { moments: unknown[]; maxLanes?: number }) => {
    mockMomentMasonry(props);
    return <div>动态结果 {props.moments.length}</div>;
  },
}));

const thread = {
  id: "t1",
  title: "测试帖子",
  category: "RPG",
  status: "RECRUITING",
  visibility: "PUBLIC",
  published: true,
  pinned: false,
  tipTotal: "12",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
  deletedAt: null,
  owner: { id: "u1", username: "morenk", avatar: null, level: 3 },
  defaultSubthread: { id: "s1", title: "主贴", lastPostAt: null },
  topicTags: [],
  _count: { members: 1, posts: 2, players: 1 },
  preview: "统一后的主题帖正文预览",
  coverMedia: { url: "https://cdn.example.com/uploads/search-cover.jpg", animated: false, posterUrl: "https://cdn.example.com/uploads/search-cover_poster.webp" },
      coverImages: [
    "https://cdn.example.com/uploads/search-cover.jpg",
    "https://cdn.example.com/uploads/search-second.jpg",
  ],
};

const user = {
  id: "u1",
  username: "测试用户",
  avatar: null,
  bio: "一起写故事",
};

const post = {
  id: "p1",
  floorNumber: 1,
  content: "这是匹配的楼层内容",
  createdAt: "2026-01-01T00:00:00Z",
  author: { id: "u1", username: "morenk" },
  thread: { id: "t1", title: "测试帖子" },
  subthread: { id: "s1", title: "主讨论区" },
};

const idleQuery = {
  data: undefined,
  isLoading: false,
  isError: false,
  error: null,
  isPlaceholderData: false,
  refetch: vi.fn(),
};

function render(ui: ReactElement, searchParams = "") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return testingLibraryRender(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter hasMemory searchParams={searchParams}>{ui}</NuqsTestingAdapter>
    </QueryClientProvider>,
  );
}

describe("SearchResults", () => {
  beforeEach(() => {
    mockFetchNextPage.mockReset();
    mockMomentMasonry.mockClear();
    mockUseSearchThreads.mockImplementation((_q, enabled: boolean) =>
      enabled
        ? {
            ...idleQuery,
            data: {
              pages: [{
                data: [thread],
                meta: { cursor: null, hasMore: false },
              }],
            },
            hasNextPage: false,
            isFetchingNextPage: false,
            fetchNextPage: mockFetchNextPage,
          }
        : {
            ...idleQuery,
            hasNextPage: false,
            isFetchingNextPage: false,
            fetchNextPage: mockFetchNextPage,
          },
    );
    mockUseSearchUsers.mockImplementation((_q, enabled: boolean) =>
      enabled ? { ...idleQuery, data: [user] } : idleQuery,
    );
    mockUseSearchPosts.mockImplementation((_q, enabled: boolean) =>
      enabled
        ? {
            ...idleQuery,
            data: {
              pages: [{
                data: [post],
                meta: { cursor: "next", hasMore: true },
              }],
            },
            hasNextPage: true,
            isFetchingNextPage: false,
            fetchNextPage: mockFetchNextPage,
          }
        : {
            ...idleQuery,
            hasNextPage: false,
            isFetchingNextPage: false,
            fetchNextPage: mockFetchNextPage,
          },
    );
    mockUseSearchMoments.mockImplementation((_q, enabled: boolean) => ({
      ...idleQuery,
      data: enabled
        ? { pages: [{ data: [], meta: { cursor: null, hasMore: false } }] }
        : undefined,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
      error: null,
    }));
  });

  afterEach(() => cleanup());

  test("主题与楼层搜索摘要移除字体标记且不改变来源", () => {
    const source = '<span data-wenyou-font-v1="great-vibes">**ABC 搜索**</span>';
    const query = (data: unknown) => ({ ...idleQuery, data: { pages: [{ data: [data], meta: { cursor: null, hasMore: false } }] }, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: mockFetchNextPage });
    mockUseSearchThreads.mockReturnValue(query({ ...thread, preview: source }));
    mockUseSearchPosts.mockReturnValue(query({ ...post, content: source }));
    const { container } = render(<SearchResults keyword="搜索" />);
    for (const name of ["主题", "楼层，搜索正文及楼层"]) {
      fireEvent.click(screen.getByRole("tab", { name }));
      const panel = screen.getByRole("tabpanel", { name });
      expect(panel).toHaveTextContent("ABC 搜索");
      expect(within(panel).getByText("搜索", { selector: "mark" })).toBeVisible();
      expect(container.querySelector("[data-wenyou-font-v1], [style*='font-family']")).toBeNull();
    }
    expect(source).toContain('data-wenyou-font-v1="great-vibes"');
  });

  test("默认搜索主题并高亮标题，手机标签均为两个字", () => {
    render(<SearchResults keyword="测" />);
    expect(mockUseSearchThreads).toHaveBeenLastCalledWith("测", true, undefined);
    expect(mockUseSearchMoments).toHaveBeenLastCalledWith("测", false, undefined);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["动态", "主题", "楼层", "用户"]);
    expect(screen.getByRole("tab", { name: "主题" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("测", { selector: "mark" })).toBeVisible();
  });

  test("动态入口只启用动态，切换 Tab 后按需启用对应搜索", () => {
    render(<SearchResults keyword="测试" />, "?tab=moments");

    expect(document.querySelector('[data-slot="tabs"]')).toHaveClass(
      "w-full",
      "flex-col",
      "min-w-0",
    );
    expect(screen.getByRole("tabpanel")).toHaveClass("w-full", "min-w-0");
    expect(mockUseSearchMoments).toHaveBeenLastCalledWith("测试", true, undefined);
    expect(mockUseSearchThreads).toHaveBeenLastCalledWith("测试", false, undefined);
    expect(mockUseSearchUsers).toHaveBeenLastCalledWith("测试", false, undefined);
    expect(mockUseSearchPosts).toHaveBeenLastCalledWith("测试", false, undefined);
    expect(mockMomentMasonry).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxLanes: 3 }),
    );
    expect(screen.getByRole("tab", { name: "动态" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "动态" })).toHaveClass(
      "self-stretch",
    );
    expect(screen.getByRole("tab", { name: "动态" })).not.toHaveClass(
      "h-full",
    );

    fireEvent.click(screen.getByRole("tab", { name: "主题" }));
    expect(mockUseSearchThreads).toHaveBeenLastCalledWith("测试", true, undefined);
    expect(screen.getByRole("link", { name: "查看主题帖：测试帖子" })).toHaveAttribute(
      "href",
      "/threads/t1",
    );
    expect(screen.getByText("统一后的主题帖正文预览")).toBeInTheDocument();
    expect(screen.getByText("招募中")).toBeInTheDocument();
    expect(document.querySelector("[data-thread-cover='true'] img")).toHaveAttribute(
      "src",
      "https://cdn.example.com/uploads/search-cover_poster.webp",
    );
    expect(document.querySelectorAll("[data-thread-cover='true'] img")).toHaveLength(1);

    fireEvent.click(screen.getByRole("tab", { name: "用户" }));
    expect(mockUseSearchUsers).toHaveBeenLastCalledWith("测试", true, undefined);
    expect(screen.getByRole("link", { name: /测试\s*用户/ })).toHaveAttribute(
      "href",
      "/users/u1",
    );
    expect(screen.getByRole("link", { name: /测试\s*用户/ })).toHaveClass("w-full");
  });

  test("主题帖分类展示加载和错误状态，并允许重试", () => {
    mockUseSearchThreads.mockImplementation((_q, enabled: boolean) =>
      enabled ? { ...idleQuery, isLoading: true } : idleQuery,
    );
    const loadingView = render(<SearchResults keyword="测试" />);

    fireEvent.click(screen.getByRole("tab", { name: "主题" }));
    expect(
      screen.getByRole("status", { name: "正在加载主题帖" }),
    ).toBeInTheDocument();
    loadingView.unmount();

    const refetch = vi.fn();
    mockUseSearchThreads.mockImplementation((_q, enabled: boolean) =>
      enabled
        ? {
            ...idleQuery,
            isError: true,
            error: new Error("搜索失败"),
            refetch,
            hasNextPage: false,
            isFetchingNextPage: false,
            fetchNextPage: mockFetchNextPage,
          }
        : idleQuery,
    );
    render(<SearchResults keyword="测试" />);

    fireEvent.click(screen.getByRole("tab", { name: "主题" }));
    expect(screen.getByText("搜索失败")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test("楼层 Tab 不显示计数并可游标加载下一页", () => {
    render(<SearchResults keyword="测试" />);
    fireEvent.click(screen.getByRole("tab", { name: "楼层，搜索正文及楼层" }));

    expect(mockUseSearchPosts).toHaveBeenLastCalledWith("测试", true, undefined);
    expect(screen.getByRole("tab", { name: "楼层，搜索正文及楼层" })).toBeInTheDocument();
    expect(screen.queryByText("1+")).toBeNull();
    expect(screen.getByText("这是匹配的楼层内容")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /测试帖子/ })).toHaveAttribute(
      "href",
      "/threads/t1?post=p1",
    );
    expect(screen.getByRole("link", { name: /测试帖子/ })).toHaveClass("w-full");

    fireEvent.click(screen.getByRole("button", { name: "加载更多楼层" }));
    expect(mockFetchNextPage).toHaveBeenCalledTimes(1);
  });

  test("楼层搜索使用历史作者与服务端提及投影，普通文字和定位保持原样", () => {
    mockUseSearchPosts.mockReturnValue({
      ...idleQuery,
      data: { pages: [{ data: [{
        ...post,
        content: "白鸦 [@白鸦](/users/u2)",
        author: { ...post.author, rpIdentity: { id: "rp1", nickname: "夜渡", avatar: null } },
        mentionIdentities: [{ userId: "u2", label: "白鸦", displayName: "小明", identityId: null }],
      }], meta: { cursor: null, hasMore: false } }] },
      hasNextPage: false, isFetchingNextPage: false, fetchNextPage: mockFetchNextPage,
    });
    render(<SearchResults keyword="白鸦" />);
    fireEvent.click(screen.getByRole("tab", { name: "楼层，搜索正文及楼层" }));
    expect(screen.getByRole("link", { name: /夜渡/ })).toHaveTextContent("白鸦 [@小明]");
    expect(screen.getByText("白鸦", { selector: "mark" })).toBeVisible();
    expect(screen.getByText(/夜渡 · #1/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /夜渡/ })).toHaveAttribute("href", "/threads/t1?post=p1");
    expect(screen.queryByText(/morenk/)).not.toBeInTheDocument();
  });

  test("单字符切到楼层 Tab 时提示补充关键词且不启用请求", () => {
    render(<SearchResults keyword="字" />);
    fireEvent.click(screen.getByRole("tab", { name: "楼层，搜索正文及楼层" }));

    expect(mockUseSearchPosts).toHaveBeenLastCalledWith("字", false, undefined);
    expect(screen.getByText("正文及楼层搜索至少需要 2 个字符")).toBeInTheDocument();
    expect(screen.queryByText("这是匹配的楼层内容")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "搜用户" }));
    expect(mockUseSearchUsers).toHaveBeenLastCalledWith("字", true, undefined);
  });

  test("长正文优先显示包含关键词的片段，链接不携带关键词", () => {
    mockUseSearchPosts.mockReturnValue({
      ...idleQuery,
      data: { pages: [{ data: [{ ...post, kind: "BODY", content: "甲".repeat(200) + "**灯塔**在海上" }] }] },
    });
    render(<SearchResults keyword="灯塔" />, "?tab=posts");
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/threads/t1?subthread=s1");
    expect(link).toHaveTextContent("…甲甲甲甲甲甲甲灯塔在海上");
    expect(link).not.toHaveTextContent("甲".repeat(12));
    expect(within(link).getByText("灯塔", { selector: "mark" })).toBeVisible();
  });

  test("关键词变化时保留旧结果但分类不显示计数", () => {
    mockUseSearchThreads.mockReturnValue({
      ...idleQuery,
      data: {
        pages: [{
          data: [thread],
          meta: { cursor: null, hasMore: false },
        }],
      },
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
      isPlaceholderData: true,
    });

    render(<SearchResults keyword="新关键词" />);
    fireEvent.click(screen.getByRole("tab", { name: "主题" }));

    expect(screen.getByRole("link", { name: "查看主题帖：测试帖子" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "正在更新列表" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "主题 1" })).toBeNull();
  });
});
