import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useDirectConversation,
  useDirectConversationLookup,
  useDirectConversations,
} from "@/api/hooks/use-direct-conversations";
import { useDirectMessages } from "@/api/hooks/use-direct-messages";
import { useNotifications } from "@/api/hooks/use-notifications";
import { queryKeys } from "@/api/query-keys";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", () => ({ apiClient: { GET: get } }));

let client: QueryClient;
function Wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function page(id: string, cursor: string | null = null) {
  return { data: [{ id }], meta: { cursor, hasMore: !!cursor } };
}

function pending(_path: string, { signal }: { signal?: AbortSignal }) {
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

describe("消息页导航过程中未完成的读取", () => {
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    get.mockReset().mockImplementation(pending);
  });
  afterEach(() => {
    cleanup();
    client.clear();
  });

  it("同一轮渲染内离开通知，不发出已取消的首屏请求", async () => {
    const view = renderHook(() => useNotifications({ userId: "u1" }), { wrapper: Wrapper });
    view.unmount();
    await act(async () => {});
    expect(get).not.toHaveBeenCalled();
  });

  it("两个视图共用会话详情和历史，最后一个切换会话时才中止旧读取", async () => {
    function useConversation(id: string) {
      useDirectConversation(id, "u1");
      useDirectMessages(id, "u1");
    }
    const first = renderHook(useConversation, { wrapper: Wrapper, initialProps: "c1", reactStrictMode: true });
    const second = renderHook(useConversation, { wrapper: Wrapper, initialProps: "c1" });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    first.unmount();
    expect(get.mock.calls.some(([, request]) => request.signal?.aborted)).toBe(false);
    second.rerender("c2");
    await waitFor(() => expect(get).toHaveBeenCalledTimes(4));
    expect(get.mock.calls.map(([, request]) => [request.params.path.id, !!request.signal?.aborted]))
      .toEqual([["c1", true], ["c1", true], ["c2", false], ["c2", false]]);
  });

  it("离开私聊会中止会话列表和联系人状态的请求", async () => {
    const view = renderHook(() => {
      useDirectConversations("INBOX", "u1");
      useDirectConversationLookup("u2", "u1");
    }, { wrapper: Wrapper, reactStrictMode: true });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    view.unmount();
    expect(get.mock.calls.filter(([, request]) => request.signal?.aborted)).toHaveLength(2);
  });

  it("新鲜历史复用已加载的两页，只请求增量和过期的近期对账，离开时均中止", async () => {
    const key = queryKeys.directMessages.messages("u1", "c1");
    const cached = { pages: [page("m2", "m2"), page("m1")], pageParams: [undefined, "m2"] };
    client.setQueryData(key, cached);
    client.setQueryData(queryKeys.directMessages.reconciliation("u1", "c1"), [], { updatedAt: Date.now() - 61_000 });
    const view = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper, reactStrictMode: true });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(get.mock.calls.map(([, request]) => request.params.query))
      .toEqual(expect.arrayContaining([{ limit: 50, after: "m2" }, { limit: 50 }]));
    view.unmount();
    expect(get.mock.calls.filter(([, request]) => request.signal?.aborted)).toHaveLength(2);
    expect(client.getQueryData(key)).toEqual(cached);
  });

  it("切换通知筛选时停止旧分类的三页刷新，返回后按新游标加载完整列表", async () => {
    const key = queryKeys.notifications.list("reply", "u1");
    const cached = {
      pages: [page("n3", "a"), page("n2", "b"), page("n1")],
      pageParams: [undefined, "a", "b"],
    };
    client.setQueryData(key, cached, { updatedAt: Date.now() - 11_000 });
    client.setQueryData(queryKeys.notifications.list("mention", "u1"), cached);
    let finish!: () => void;
    get.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ data: page("n4", "x") });
    })).mockImplementation(async (_path, { params }) => ({
      data: params.query.cursor === "x" ? page("n3", "y") : params.query.cursor ? page("n2") : page("n4", "x"),
    }));
    const view = renderHook((type: string) => useNotifications({ userId: "u1", type }),
      { wrapper: Wrapper, initialProps: "reply" });
    await waitFor(() => expect(get).toHaveBeenCalledOnce());
    view.rerender("mention");
    // 即使传输层晚到的首屏仍然返回，也不应再逐页刷新隐藏的分类。
    await act(async () => finish());
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][1].signal.aborted).toBe(true);
    expect(client.getQueryData(key)).toEqual(cached);
    view.rerender("reply");
    await waitFor(() => expect(view.result.current.isFetching).toBe(false));
    expect(get.mock.calls.slice(1).map(([, request]) => request.params.query.cursor))
      .toEqual([undefined, "x", "y"]);
    expect(view.result.current.data?.pages[0]?.data[0]?.id).toBe("n4");
  });
});
