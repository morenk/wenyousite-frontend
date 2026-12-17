import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  useSearchMoments,
  useSearchPosts,
  useSearchThreads,
  useSearchUsers,
  useThreadSearchPosts,
} from "@/api/hooks/use-search";

const { mockGET } = vi.hoisted(() => ({
  mockGET: vi.fn(),
}));

vi.mock("@/api/client", () => ({
  apiClient: { GET: mockGET },
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
}

const thread = {
  id: "t1",
  title: "测试帖子",
  category: "RPG" as const,
  status: "RECRUITING" as const,
  visibility: "PUBLIC" as const,
  published: true,
  pinned: false,
  tipTotal: "0",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
  deletedAt: null,
  owner: { id: "u1", username: "morenk", avatar: null, level: 1 },
  defaultSubthread: { id: "s1", title: "主贴", lastPostAt: null },
  topicTags: [],
  _count: { members: 1, posts: 2, players: 1 },
  preview: "正文预览",
  coverImages: [],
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
  content: "测试内容",
  createdAt: "2026-01-01T00:00:00Z",
  author: { id: "u1", username: "morenk" },
  thread: { id: "t1", title: "测试帖子" },
  subthread: { id: "s1", title: "主讨论区" },
};

describe("分类搜索 hooks", () => {
  beforeEach(() => {
    mockGET.mockReset();
  });

  test("主题帖与用户使用独立端点且可由 Tab 控制启用", async () => {
    mockGET
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [thread],
          meta: { cursor: null, hasMore: false },
        },
      })
      .mockResolvedValueOnce({ data: { code: 0, message: "ok", data: [user] } });

    const wrapper = createWrapper();
    const threads = renderHook(() => useSearchThreads("测试", true), { wrapper });
    const users = renderHook(() => useSearchUsers("测试", true), { wrapper });

    await waitFor(() => expect(threads.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(users.result.current.isSuccess).toBe(true));
    expect(mockGET).toHaveBeenCalledWith("/api/v1/search/threads", {
      signal: expect.any(AbortSignal),
      params: { query: { q: "测试", limit: 20 } },
    });
    expect(mockGET).toHaveBeenCalledWith("/api/v1/search/users", {
      signal: expect.any(AbortSignal),
      params: { query: { q: "测试" } },
    });
    expect(threads.result.current.data?.pages[0].data[0].title).toBe("测试帖子");
    expect(users.result.current.data?.[0].username).toBe("测试用户");
  });

  test("主题帖搜索按 meta.cursor 加载下一页", async () => {
    mockGET
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [thread],
          meta: { cursor: "thread-next", hasMore: true },
        },
      })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [{ ...thread, id: "t2" }],
          meta: { cursor: null, hasMore: false },
        },
      });

    const { result } = renderHook(() => useSearchThreads(" 测试 ", true), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    let nextPageResult: Awaited<
      ReturnType<typeof result.current.fetchNextPage>
    > | undefined;
    await act(async () => {
      nextPageResult = await result.current.fetchNextPage();
    });

    expect(mockGET).toHaveBeenNthCalledWith(2, "/api/v1/search/threads", {
      signal: expect.any(AbortSignal),
      params: {
        query: { q: "测试", limit: 20, cursor: "thread-next" },
      },
    });
    expect(nextPageResult?.data?.pages).toHaveLength(2);
    expect(nextPageResult?.hasNextPage).toBe(false);
  });

  test.each([
    ["主题帖", useSearchThreads],
    ["用户", useSearchUsers],
    ["动态", useSearchMoments],
    ["楼层", useSearchPosts],
    ["帖内搜索", function useThreadSearch(keyword: string) { return useThreadSearchPosts("t1", keyword, true); }],
  ] as const)("%s 搜索先换词再离开时取消无人等待的读取", async (_, useResults) => {
    mockGET.mockReturnValue(new Promise(() => {}));
    const { rerender, unmount } = renderHook((keyword) => {
      useResults(keyword, true);
    }, { wrapper: createWrapper(), initialProps: "港口", reactStrictMode: true });
    await waitFor(() => expect(mockGET).toHaveBeenCalledOnce());
    const first = mockGET.mock.calls[0][1].signal;
    rerender("灯塔");
    expect(first?.aborted).toBe(true);
    await waitFor(() => expect(mockGET).toHaveBeenCalledTimes(2));
    const second = mockGET.mock.calls[1][1].signal;
    expect(second.aborted).toBe(false);
    unmount();
    expect(second.aborted).toBe(true);
  });

  test("相同关键词仍有其他视图读取时不提前中断", async () => {
    mockGET.mockReturnValue(new Promise(() => {}));
    const wrapper = createWrapper();
    const first = renderHook(() => useThreadSearchPosts("t1", "灯塔", true), { wrapper });
    const second = renderHook(() => useThreadSearchPosts("t1", "灯塔", true), { wrapper });
    await waitFor(() => expect(mockGET).toHaveBeenCalledOnce());
    const signal = mockGET.mock.calls[0][1].signal;
    first.unmount();
    expect(signal?.aborted).toBe(false);
    second.unmount();
    expect(signal.aborted).toBe(true);
  });

  test("未激活分类不请求", () => {
    const { result } = renderHook(() => useSearchUsers("测试", false), {
      wrapper: createWrapper(),
    });
    expect(result.current.fetchStatus).toBe("idle");
    expect(mockGET).not.toHaveBeenCalled();
  });

  test("楼层短词不请求", () => {
    const { result } = renderHook(() => useSearchPosts("字", true), {
      wrapper: createWrapper(),
    });
    expect(result.current.fetchStatus).toBe("idle");
    expect(mockGET).not.toHaveBeenCalled();
  });

  test("楼层搜索按 meta.cursor 加载下一页", async () => {
    mockGET
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [post],
          meta: { cursor: "next-cursor", hasMore: true },
        },
      })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [{ ...post, id: "p2" }],
          meta: { cursor: null, hasMore: false },
        },
      });

    const { result } = renderHook(() => useSearchPosts("测试", true), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGET).toHaveBeenNthCalledWith(1, "/api/v1/search/posts", {
      signal: expect.any(AbortSignal),
      params: { query: { q: "测试", limit: 20, includeBody: true } },
    });

    let nextPageResult: Awaited<ReturnType<typeof result.current.fetchNextPage>> | undefined;
    await act(async () => {
      nextPageResult = await result.current.fetchNextPage();
    });
    expect(mockGET).toHaveBeenNthCalledWith(2, "/api/v1/search/posts", {
      signal: expect.any(AbortSignal),
      params: {
        query: { q: "测试", limit: 20, includeBody: true, cursor: "next-cursor" },
      },
    });
    expect(nextPageResult?.data?.pages).toHaveLength(2);
    expect(nextPageResult?.hasNextPage).toBe(false);
  });

  test("全站楼层换词保留同一查看者的结果，切换查看者后不复用", async () => {
    mockGET.mockResolvedValueOnce({
      data: { data: [post], meta: { cursor: "old", hasMore: true } },
    }).mockReturnValue(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ keyword, viewer }) => useSearchPosts(keyword, true, viewer),
      { wrapper: createWrapper(), initialProps: { keyword: "测试", viewer: "u1" } },
    );
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    rerender({ keyword: "新词", viewer: "u1" });
    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.data?.pages[0].data[0].id).toBe("p1");
    rerender({ keyword: "新词", viewer: "u2" });
    expect(result.current.data).toBeUndefined();
  });

  test.each([
    { threadId: "t2", keyword: "测试", viewer: "u1" },
    { threadId: "t1", keyword: "换词", viewer: "u1" },
    { threadId: "t1", keyword: "测试", viewer: "u2" },
  ])("帖内搜索切换查询范围时不展示旧楼层或沿用游标 %j", async (next) => {
    mockGET.mockResolvedValueOnce({
      data: { data: [post], meta: { cursor: "old", hasMore: true } },
    }).mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ threadId, keyword, viewer }) => useThreadSearchPosts(threadId, keyword, true, viewer),
      { wrapper: createWrapper(), initialProps: { threadId: "t1", keyword: "测试", viewer: "u1" } },
    );
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    rerender(next);
    expect(result.current.data).toBeUndefined();
    expect(result.current.hasNextPage).toBe(false);
  });

  test("帖内楼层搜索复用游标协议并携带主题帖路径参数", async () => {
    mockGET
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [post],
          meta: { cursor: "thread-next", hasMore: true },
        },
      })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          message: "ok",
          data: [{ ...post, id: "p2" }],
          meta: { cursor: null, hasMore: false },
        },
      });

    const { result } = renderHook(
      () => useThreadSearchPosts("t1", " 测试 ", true),
      { wrapper: createWrapper() },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGET).toHaveBeenNthCalledWith(
      1,
      "/api/v1/threads/{threadId}/search/posts",
      {
        signal: expect.any(AbortSignal),
        params: {
          path: { threadId: "t1" },
          query: { q: "测试", limit: 20, includeBody: true },
        },
      },
    );

    await act(async () => {
      await result.current.fetchNextPage();
    });
    expect(mockGET).toHaveBeenNthCalledWith(
      2,
      "/api/v1/threads/{threadId}/search/posts",
      {
        signal: expect.any(AbortSignal),
        params: {
          path: { threadId: "t1" },
          query: { q: "测试", limit: 20, includeBody: true, cursor: "thread-next" },
        },
      },
    );
  });
  test("切换查看者时不复用旧搜索结果或占位数据", async () => {
    mockGET.mockResolvedValueOnce({ data: { data: [post], meta: { cursor: null, hasMore: false } } });
    const { result, rerender } = renderHook(
      ({ viewerId }) => useSearchPosts("测试", true, viewerId),
      { wrapper: createWrapper(), initialProps: { viewerId: "alice" } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages[0].data).toHaveLength(1);
    let finish!: () => void;
    mockGET.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ data: { data: [], meta: { cursor: null, hasMore: false } } });
    }));
    rerender({ viewerId: "bob" });
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(mockGET).toHaveBeenCalledTimes(2));
    expect(result.current.data).toBeUndefined();
    await act(async () => finish());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages[0].data).toEqual([]);
  });

});
