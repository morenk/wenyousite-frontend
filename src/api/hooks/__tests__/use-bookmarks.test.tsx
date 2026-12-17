/** useBookmarks hook 测试 */

import { describe, test, expect, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBookmarks } from "@/api/hooks/use-bookmarks";
import React from "react";

const { mockGET } = vi.hoisted(() => ({
  mockGET: vi.fn(),
}));

vi.mock("@/api/client", () => ({
  apiClient: { GET: mockGET },
}));

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
}

const sample = {
  id: "t1",
  title: "收藏帖",
  category: "RPG",
  status: "RECRUITING",
  visibility: "PUBLIC",
  published: true,
  pinned: false,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  deletedAt: null,
  owner: { id: "u1", username: "morenk", avatar: null },
  _count: { members: 1, posts: 2 },
  bookmarkId: "bm1",
  bookmarkFolderId: "cfolderdefault000000000001",
};

describe("useBookmarks", () => {
  test("成功获取收藏列表", async () => {
    mockGET.mockResolvedValue({
      data: { code: 0, message: "ok", data: [sample], meta: { cursor: "t1", hasMore: false } },
      error: undefined,
    });

    const { result } = renderHook(() => useBookmarks(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGET).toHaveBeenCalledWith("/api/v1/bookmarks", {
      signal: expect.any(AbortSignal),
      params: { query: { limit: "10" } },
    });
    const pages = result.current.data?.pages ?? [];
    expect(pages[0]?.data[0].title).toBe("收藏帖");
    expect(pages[0]?.data[0].bookmarkId).toBe("bm1");
  });

  test("hasMore 为 true 时 getNextPageParam 返回 cursor", async () => {
    mockGET.mockResolvedValue({
      data: { code: 0, message: "ok", data: [sample], meta: { cursor: "next", hasMore: true } },
      error: undefined,
    });

    const { result } = renderHook(() => useBookmarks(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hasNextPage).toBe(true);
  });

  test("按收藏夹筛选时传 folderId", async () => {
    mockGET.mockResolvedValue({
      data: { code: 0, message: "ok", data: [sample], meta: { cursor: null, hasMore: false } },
      error: undefined,
    });

    const { result } = renderHook(
      () => useBookmarks("cfolderdefault000000000001"),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockGET).toHaveBeenCalledWith("/api/v1/bookmarks", {
      signal: expect.any(AbortSignal),
      params: {
        query: {
          limit: "10",
          folderId: "cfolderdefault000000000001",
        },
      },
    });
  });
});

test("useBookmarks 原样续接游标，缺少数据安全结束且接口错误不变为空页", async () => {
  mockGET.mockReset().mockResolvedValueOnce({
    data: { code: 0, message: "ok", data: [], meta: { cursor: "opaque+/=cursor", hasMore: true } },
  }).mockResolvedValueOnce({});
  const { result, unmount } = renderHook(() => useBookmarks("folder-1"), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  await result.current.fetchNextPage();
  await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
  expect(mockGET).toHaveBeenLastCalledWith("/api/v1/bookmarks", {
    signal: expect.any(AbortSignal),
    params: { query: { limit: "10", cursor: "opaque+/=cursor", folderId: "folder-1" } },
  });
  expect(result.current.data?.pages[1]).toEqual({ code: 0, message: "ok", data: [], meta: { cursor: null, hasMore: false } });
  expect(result.current.hasNextPage).toBe(false);
  unmount();
  const error = { code: 403, message: "无权读取" };
  mockGET.mockResolvedValue({ error });
  const denied = renderHook(() => useBookmarks("folder-1"), { wrapper: createWrapper() });
  await waitFor(() => expect(denied.result.current.isError).toBe(true));
  expect(denied.result.current.error).toBe(error);
  expect(denied.result.current.data).toBeUndefined();
});

test("切换收藏夹时停止旧夹续页，返回后沿用已读页与原游标", async () => {
  const first = { data: [sample], meta: { cursor: "next+/=", hasMore: true } };
  const last = { data: [], meta: { cursor: null, hasMore: false } };
  mockGET.mockReset()
    .mockResolvedValueOnce({ data: first })
    .mockImplementationOnce((_path, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }))
    .mockResolvedValue({ data: last });

  const { result, rerender } = renderHook((folder) => useBookmarks(folder), {
    initialProps: "reading",
    reactStrictMode: true,
    wrapper: createWrapper(),
  });
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  act(() => { void result.current.fetchNextPage(); });
  await waitFor(() => expect(mockGET).toHaveBeenCalledTimes(2));
  const oldSignal = mockGET.mock.calls[1][1].signal;
  expect(oldSignal.aborted).toBe(false);
  rerender("archive");
  expect(oldSignal.aborted).toBe(true);
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.pages).toEqual([last]);

  rerender("reading");
  expect(result.current.data?.pages).toEqual([first]);
  expect(result.current.isError).toBe(false);
  expect(mockGET).toHaveBeenCalledTimes(3);
  await act(async () => { await result.current.fetchNextPage(); });
  await waitFor(() => expect(result.current.data?.pages).toEqual([first, last]));
  expect(mockGET.mock.lastCall![1].params.query).toEqual({
    limit: "10", folderId: "reading", cursor: "next+/=",
  });
});
