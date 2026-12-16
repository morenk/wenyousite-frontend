import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { usePost } from "@/api/hooks/use-post";
import { queryKeys } from "@/api/query-keys";
import { createQueryWrapper } from "@/test/query-client";

const { mockGET } = vi.hoisted(() => ({ mockGET: vi.fn() }));

// 本文件验证恢复完成后的查询；真实恢复等待另由 detail-auth-initialization 覆盖。
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ isInitialized: true }) }));

vi.mock("@/api/client", () => ({ apiClient: { GET: mockGET } }));
vi.mock("@/api/use-viewer-scope", () => ({ useViewerScope: () => "viewer-u1" }));

const post = {
  id: "p1",
  threadId: "t1",
  subthreadId: "s1",
  parentId: null,
  content: "楼层正文",
};

beforeEach(() => { mockGET.mockReset(); });

describe("usePost", () => {
  test("按访问者隔离缓存并请求帖子详情", async () => {
    mockGET.mockResolvedValue({
      data: { code: 0, message: "ok", data: post },
      error: undefined,
    });
    const { client, Wrapper } = createQueryWrapper();
    const { result } = renderHook(() => usePost("p1"), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockGET).toHaveBeenCalledWith("/api/v1/posts/{id}", {
      params: { path: { id: "p1" } },
      signal: expect.any(AbortSignal),
    });
    expect(client.getQueryData(queryKeys.posts.detailForViewer("p1", "viewer-u1"))).toEqual(post);
  });

  test("切换目标和离开页面只中止已失去订阅的读请求", async () => {
    const requests: AbortSignal[] = [];
    mockGET.mockImplementation((_path, { signal }) => {
      requests.push(signal);
      return new Promise(() => {});
    });
    const { Wrapper } = createQueryWrapper();
    const view = renderHook((id: string) => usePost(id), { wrapper: Wrapper, initialProps: "p1" });
    await waitFor(() => expect(requests).toHaveLength(1));
    view.rerender("p2");
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[0]?.aborted).toBe(true);
    expect(requests[1]?.aborted).toBe(false);
    view.unmount();
    expect(requests[1].aborted).toBe(true);
  });

  test("在同一页切换到刚缓存的目标仍重新校验权限", async () => {
    const { client, Wrapper } = createQueryWrapper();
    client.setQueryData(queryKeys.posts.detailForViewer("p2", "viewer-u1"), { ...post, id: "p2" });
    mockGET.mockResolvedValueOnce({ data: { data: post } })
      .mockResolvedValueOnce({ error: { code: 40403, message: "内容不存在" } });
    const view = renderHook((id: string) => usePost(id), { wrapper: Wrapper, initialProps: "p1" });
    await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
    view.rerender("p2");
    expect(view.result.current.isFetching).toBe(true);
    expect(view.result.current.isFetchedAfterMount).toBe(false);
    await waitFor(() => expect(view.result.current.isError).toBe(true));
    expect(mockGET).toHaveBeenCalledTimes(2);
  });

  test("缺少 ID 时禁用请求", () => {
    const { Wrapper } = createQueryWrapper();
    const { result } = renderHook(() => usePost(), { wrapper: Wrapper });

    expect(result.current.fetchStatus).toBe("idle");
    expect(mockGET).not.toHaveBeenCalled();
  });

  test("API 错误与空响应都进入错误态", async () => {
    const apiError = { code: 40300, message: "无权查看" };
    mockGET.mockResolvedValueOnce({ data: undefined, error: apiError });
    const first = createQueryWrapper();
    const apiResult = renderHook(() => usePost("p1"), { wrapper: first.Wrapper });
    await waitFor(() => expect(apiResult.result.current.error).toEqual(apiError));

    mockGET.mockResolvedValueOnce({ data: undefined, error: undefined });
    const second = createQueryWrapper();
    const emptyResult = renderHook(() => usePost("p2"), { wrapper: second.Wrapper });
    await waitFor(() => {
      expect(emptyResult.result.current.error).toEqual(new Error("帖子详情响应为空"));
    });
  });
});
