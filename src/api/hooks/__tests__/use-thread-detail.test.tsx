/** useThreadDetail query hook 测试 */

import { beforeEach, describe, test, expect, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useThreadDetail, normalizeThreadDetail, useResolveThreadSubthread } from "@/api/hooks/use-thread-detail";
import { queryKeys } from "@/api/query-keys";
import type { RawThreadDetail } from "@/api/hooks/use-thread-detail";
import React from "react";

const { mockGET } = vi.hoisted(() => ({
  mockGET: vi.fn(),
}));

// 本文件验证恢复完成后的查询；真实恢复等待另由 detail-auth-initialization 覆盖。
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ isInitialized: true }) }));

vi.mock("@/api/client", () => ({
  apiClient: { GET: mockGET },
}));
vi.mock("@/api/use-viewer-scope", () => ({ useViewerScope: () => "anonymous" }));

function createHarness() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  Wrapper.displayName = "QueryClientWrapper";
  return { qc, Wrapper };
}

function createWrapper() {
  return createHarness().Wrapper;
}

const rawThread: RawThreadDetail = {
  id: "thread-1",
  title: "测试帖",
  ownerId: "u1",
  category: "RPG",
  status: "RECRUITING",
  visibility: "PUBLIC",
  published: true,
  publishedAt: "2026-01-01T00:00:00Z",
  pinned: false,
  pinnedAt: null,
  viewCount: 10,
  version: 1,
  likeCount: 5,
  defaultSubthreadId: "sub-1",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  deletedAt: null,
  owner: { id: "u1", username: "testuser", avatar: null },
  subthreads: [
    {
      id: "sub-1",
      threadId: "thread-1",
      title: "主帖",
      sortOrder: 0,
      postingPolicy: "PARTICIPANTS",
      version: 1,
      lastPostAt: null,
      deletedAt: null,
      createdAt: "2026-01-01T00:00:00Z",
      bodyPost: null,
      _count: { posts: 0 },
    },
  ],
  topicTags: [],
  _count: { members: 1, posts: 0 },
};

const responseData = {
  code: 0,
  message: "ok",
  data: rawThread,
};

beforeEach(() => vi.clearAllMocks());

describe("useThreadDetail", () => {
  test("loading 状态", () => {
    mockGET.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useThreadDetail("thread-1"), {
      wrapper: createWrapper(),
    });
    expect(result.current.isLoading).toBe(true);
  });

  test("成功加载并 normalize", async () => {
    mockGET.mockResolvedValue({ data: responseData, error: undefined });

    const { result } = renderHook(() => useThreadDetail("thread-1"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.title).toBe("测试帖");
    expect(result.current.data?.likeCount).toBe(5);
    expect(result.current.data?.defaultSubthread.id).toBe("sub-1");
  });

  test("重新读取详情采用真实总数，回退旧响应时不沿用过期计数", async () => {
    mockGET.mockResolvedValueOnce({ data: responseData });
    const { result } = renderHook(() => useThreadDetail("thread-1"), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.bookmarkCount).toBeUndefined();
    expect(result.current.data?.subscriberCount).toBeUndefined();

    for (const counts of [
      { bookmarkCount: 1201, subscriberCount: 23 },
      { bookmarkCount: 0, subscriberCount: 0 },
      {},
    ]) {
      mockGET.mockResolvedValueOnce({
        data: { ...responseData, data: { ...rawThread, ...counts } },
      });
      await act(async () => { await result.current.refetch(); });
      await waitFor(() => {
        expect(result.current.data?.bookmarkCount).toBe(counts.bookmarkCount);
        expect(result.current.data?.subscriberCount).toBe(counts.subscriberCount);
      });
    }
    expect(mockGET).toHaveBeenCalledTimes(4);
    expect(mockGET).toHaveBeenLastCalledWith("/api/v1/threads/{id}", {
      params: { path: { id: "thread-1" } },
    });
  });

  test("threadId 为 undefined 时不发起请求", () => {
    const { result } = renderHook(() => useThreadDetail(undefined), {
      wrapper: createWrapper(),
    });
    expect(result.current.isPending).toBe(true);
    expect(result.current.fetchStatus).toBe("idle");
  });

  test("API 404 错误", async () => {
    mockGET.mockRejectedValue({ statusCode: 404, message: "主题帖不存在" });

    const { result } = renderHook(() => useThreadDetail("bad-id"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  test("挂载时即使缓存仍新鲜也重新验证私密访问资格", async () => {
    const { qc, Wrapper } = createHarness();
    qc.setQueryData(
      queryKeys.threads.detailForViewer("thread-1", "anonymous"),
      normalizeThreadDetail(rawThread),
    );
    mockGET.mockResolvedValue({
      data: undefined,
      error: { code: 40402, message: "主题帖不存在" },
    });

    const { result } = renderHook(() => useThreadDetail("thread-1"), {
      wrapper: Wrapper,
    });

    expect(result.current.data?.title).toBe("测试帖");
    expect(result.current.isFetching).toBe(true);
    expect(result.current.isFetchedAfterMount).toBe(false);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mockGET).toHaveBeenCalledOnce();
  });

  test("返回正确的 defaultSubthread 匹配", async () => {
    const multiSub = {
      ...rawThread,
      defaultSubthreadId: "sub-2",
      subthreads: [
        ...rawThread.subthreads,
        {
          id: "sub-2",
          threadId: "thread-1",
          title: "设定区",
          sortOrder: 1,
          postingPolicy: "PARTICIPANTS" as const,
          version: 1,
          lastPostAt: null,
          deletedAt: null,
          createdAt: "2026-01-01T00:00:00Z",
          bodyPost: null,
          _count: { posts: 0 },
        },
      ],
    };
    mockGET.mockResolvedValue({
      data: { code: 0, message: "ok", data: multiSub },
      error: undefined,
    });

    const { result } = renderHook(() => useThreadDetail("thread-1"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.defaultSubthread.title).toBe("设定区");
  });
});

describe("搜索时复核子贴归属", () => {
  const key = queryKeys.threads.detailForViewer("thread-1", "anonymous");
  const updated = {
    ...rawThread,
    subthreads: [...rawThread.subthreads, { ...rawThread.subthreads[0], id: "sub-2" }],
  };

  function setup(data = updated) {
    const { qc, Wrapper } = createHarness();
    const initial = qc.setQueryData(key, normalizeThreadDetail(rawThread));
    mockGET.mockResolvedValueOnce({ data: { ...responseData, data } });
    const { result } = renderHook(() => useResolveThreadSubthread("thread-1"), { wrapper: Wrapper });
    const controller = new AbortController();
    return { qc, initial, controller, resolve: () => result.current("sub-2", controller.signal) };
  }

  test("复核独立于阅读查询，确认后仅更新同一查看者的目录", async () => {
    const { qc, initial, controller, resolve } = setup();
    const commit = await resolve();
    expect(mockGET).toHaveBeenCalledWith("/api/v1/threads/{id}", {
      params: { path: { id: "thread-1" } }, signal: controller.signal,
    });
    expect(qc.getQueryData(key)).toBe(initial);
    expect(commit?.()?.subthreads).toHaveLength(2);
    expect(qc.getQueryData(key)).toEqual(normalizeThreadDetail(updated));
    expect(qc.getQueryData(queryKeys.threads.detailForViewer("thread-1", "other"))).toBeUndefined();
  });

  test.each([rawThread, { ...updated, id: "other" }, {
    ...updated,
    subthreads: updated.subthreads.map((item) => ({ ...item, threadId: "other" })),
  }])("拒绝不匹配的主题或子贴 %#", async (data) => {
    const { qc, initial, resolve } = setup(data);
    expect(await resolve()).toBeUndefined();
    expect(qc.getQueryData(key)).toBe(initial);
  });

  test.each(["取消", "删除", "更新", "已包含目标"])("等待编辑确认时发生%s，不覆盖当前数据", async (action) => {
    const { qc, controller, resolve } = setup();
    const commit = await resolve();
    if (action === "取消") controller.abort();
    if (action === "删除") qc.removeQueries({ queryKey: key });
    if (action === "更新" || action === "已包含目标") {
      qc.setQueryData(key, normalizeThreadDetail({
        ...(action === "更新" ? rawThread : updated), title: "更新后的主题",
      }));
    }
    const current = qc.getQueryData(key);
    expect(commit?.()).toBe(action === "已包含目标" ? current : undefined);
    expect(qc.getQueryData(key)).toBe(current);
  });
});

describe("normalizeThreadDetail", () => {
  test.each([
    { bookmarkCount: 1201, subscriberCount: 23 },
    { bookmarkCount: 0, subscriberCount: 0 },
    { bookmarkCount: 7 },
    { subscriberCount: 8 },
    {},
  ])("收藏/订阅计数透传且不把缺失变成零：%j", (counts) => {
    const detail = normalizeThreadDetail({ ...rawThread, ...counts });
    expect(detail.bookmarkCount).toBe(counts.bookmarkCount);
    expect(detail.subscriberCount).toBe(counts.subscriberCount);
    expect(detail.likeCount).toBe(5);
    expect(detail.isBookmarked).toBe(false);
  });

  test("不带 subthreads", () => {
    const raw = { ...rawThread, subthreads: [], defaultSubthreadId: "any" };
    expect(() => normalizeThreadDetail(raw)).toThrow("未返回可用子贴");
  });

  test("defaultSubthreadId 为空时拒绝不完整响应", () => {
    const raw = {
      ...rawThread,
      defaultSubthreadId: "",
      subthreads: [
        { ...rawThread.subthreads[0], id: "first", title: "第一个" },
      ],
    };
    expect(() => normalizeThreadDetail(raw)).toThrow("缺少默认子贴");
  });
});
