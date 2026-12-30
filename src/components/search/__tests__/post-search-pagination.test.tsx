import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { SearchResults } from "@/components/search/search-results";
import { ThreadPostSearch } from "@/components/thread/thread-post-search";

const { mockGET } = vi.hoisted(() => ({ mockGET: vi.fn() }));

vi.mock("@/api/client", () => ({
  apiClient: {
    GET: (path: string, params: unknown) => !path.endsWith("/search/posts")
      ? Promise.resolve({ data: { data: [], meta: { hasMore: false } } })
      : mockGET(path, params),
  },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/moment/moment-masonry", () => ({ MomentMasonry: () => null }));
vi.mock("@/components/thread/thread-list", () => ({ ThreadList: () => null }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

function page(id: string, cursor: string | null) {
  return {
    data: {
      data: [{
        id: id === "首条结果" ? "p1" : "p2",
        floorNumber: 1,
        content: id,
        author: { id: "u1", username: "作者" },
        thread: { id: "t1", title: "主题帖" },
        subthread: { id: "s1", title: "主讨论区" },
      }],
      meta: { cursor, hasMore: !!cursor },
    },
  };
}

const loadMore = () => screen.getByRole("button", { name: "加载更多楼层" });

function search(scope: "全站" | "帖内") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      {scope === "全站"
        ? <NuqsTestingAdapter hasMemory><SearchResults keyword="测试" /></NuqsTestingAdapter>
        : <ThreadPostSearch threadId="t1" onClose={vi.fn()} />}
    </QueryClientProvider>,
  );
  if (scope === "全站") {
    fireEvent.click(screen.getByRole("tab", { name: "楼层，搜索正文及楼层" }));
  } else {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "测试" } });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  }
}

describe("楼层搜索分页恢复", () => {
  beforeEach(() => {
    mockGET.mockReset().mockResolvedValueOnce(page("首条结果", "cursor-2"));
  });
  afterEach(cleanup);

  test.each(["全站", "帖内"] as const)("%s 临时失败保留楼层，重试同一页且不重复发起", async (scope) => {
    const retry = Promise.withResolvers<ReturnType<typeof page>>();
    mockGET.mockRejectedValueOnce(new TypeError("offline")).mockReturnValueOnce(retry.promise);
    search(scope);
    const first = await screen.findByRole("link", { name: /首条结果/ });
    fireEvent.click(loadMore());
    const button = await screen.findByRole("button", { name: "加载失败，重试" });
    expect(screen.getByRole("link", { name: /首条结果/ })).toBe(first);
    expect(first).toHaveAttribute("href", "/threads/t1?post=p1");
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    expect(mockGET).toHaveBeenCalledTimes(3);
    expect(mockGET.mock.calls[1][1].params.query.cursor).toBe("cursor-2");
    const [failedPath, { signal: failedSignal, ...failedOptions }] = mockGET.mock.calls[1];
    const [retryPath, { signal: retrySignal, ...retryOptions }] = mockGET.mock.calls[2];
    expect([retryPath, retryOptions]).toEqual([failedPath, failedOptions]);
    expect(failedSignal).toBeInstanceOf(AbortSignal);
    expect(retrySignal).toBeInstanceOf(AbortSignal);
    expect(retrySignal).not.toBe(failedSignal);
    expect(retrySignal.aborted).toBe(false);

    retry.resolve(page("末条结果", null));
    expect(await screen.findByText("末条结果")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /首条结果/ })).toBe(first);
    expect(screen.queryByRole("button", { name: /加载/ })).toBeNull();
  });

  test.each([{ code: 40402 }, { status: 403 }, { code: 40007 }])(
    "资源不可见或游标失效时回到首屏重试 %j",
    async (error) => {
      mockGET.mockResolvedValueOnce({ error }).mockResolvedValueOnce(page("新结果", null));
      search("帖内");
      fireEvent.click(await screen.findByRole("button", { name: "加载更多楼层" }));
      const retry = await screen.findByRole("button", { name: "重试" });
      expect(screen.queryByText("首条结果")).toBeNull();
      fireEvent.click(retry);
      expect(await screen.findByText("新结果")).toBeInTheDocument();
      expect(mockGET.mock.calls[2][1].params.query).not.toHaveProperty("cursor");
    },
  );
});
