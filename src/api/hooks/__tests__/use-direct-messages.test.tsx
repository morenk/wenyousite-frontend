import React from "react";
import { QueryClient, QueryClientProvider, type InfiniteData } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import {
  appendDirectMessageToCache,
  reconcileDirectMessagesInCache,
  replaceDirectMessageInCache,
  useDirectMessages,
  type DirectMessage,
} from "@/api/hooks/use-direct-messages";
import { queryKeys } from "@/api/query-keys";
import { useDirectMessageActions, useStartDirectConversation } from "@/api/hooks/use-direct-message-actions";

const { mockGET, mockPOST } = vi.hoisted(() => ({ mockGET: vi.fn(), mockPOST: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: { GET: mockGET, POST: mockPOST } }));

function makeMessage(id: string, overrides: Partial<DirectMessage> = {}): DirectMessage {
  return {
    id,
    conversationId: "c1",
    senderId: "u1",
    recipientId: "u2",
    content: id,
    media: null,
    sticker: null,
    recalledAt: null,
    createdAt: `2026-08-06T20:00:0${id.slice(-1)}Z`,
    ...overrides,
  };
}

function messagesPage(data: DirectMessage[], cursor: string | null = null) {
  return { data: { data, meta: { cursor, hasMore: !!cursor } } };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { client, Wrapper };
}

const recalled = makeMessage("m1", { content: null, recalledAt: "2026-08-06T20:01:00Z" });

describe("direct message history", () => {
  test("缓存合并会替换已撤回消息、追加新消息并去重", () => {
    const client = new QueryClient();
    const key = queryKeys.directMessages.messages("u1", "c1");
    client.setQueryData(key, {
      pages: [{ data: [makeMessage("m1")], meta: { cursor: null, hasMore: false } }],
      pageParams: [undefined],
    } satisfies InfiniteData<unknown>);

    appendDirectMessageToCache(client, "u1", "c1", [
      makeMessage("m1", { content: null, recalledAt: "2026-08-06T20:01:00Z" }),
      makeMessage("m2"),
      makeMessage("m2"),
    ]);

    const cached = client.getQueryData<InfiniteData<{ data: DirectMessage[] }>>(key);
    expect(cached?.pages[0].data).toHaveLength(2);
    expect(cached?.pages[0].data[0].recalledAt).not.toBeNull();
  });

  test("空增量或尚未建立历史缓存时不创建伪缓存", () => {
    const client = new QueryClient();
    appendDirectMessageToCache(client, "u1", "c1", []);
    appendDirectMessageToCache(client, "u1", "c1", [makeMessage("m1")]);
    expect(client.getQueryData(queryKeys.directMessages.messages("u1", "c1"))).toBeUndefined();
  });

  test("最近页对账只更新已加载消息，不把窗口中更早的记录追加到底部", () => {
    const client = new QueryClient();
    const key = queryKeys.directMessages.messages("u1", "c1");
    const loaded = Array.from({ length: 30 }, (_, index) => makeMessage(`m${index + 21}`, {
      createdAt: new Date(Date.UTC(2026, 7, 6, 20, 0, index + 21)).toISOString(),
    }));
    const reconciliation = Array.from({ length: 50 }, (_, index) => makeMessage(`m${index + 1}`, {
      createdAt: new Date(Date.UTC(2026, 7, 6, 20, 0, index + 1)).toISOString(),
      ...(index === 20 ? { content: null, recalledAt: "2026-08-06T21:00:00Z" } : {}),
    }));
    client.setQueryData(key, {
      pages: [{ data: loaded, meta: { cursor: "m21", hasMore: true } }],
      pageParams: [undefined],
    } satisfies InfiniteData<unknown>);

    reconcileDirectMessagesInCache(client, "u1", "c1", reconciliation);

    const cached = client.getQueryData<InfiniteData<{ data: DirectMessage[] }>>(key);
    expect(cached?.pages[0].data.map((message) => message.id)).toEqual(
      loaded.map((message) => message.id),
    );
    expect(cached?.pages[0].data[0].recalledAt).toBe("2026-08-06T21:00:00Z");
  });

  test("重叠来源即使乱序写入缓存，暴露给时间线的消息仍保持时间正序", async () => {
    const newestWindow = Array.from({ length: 30 }, (_, index) => makeMessage(`m${index + 21}`, {
      createdAt: new Date(Date.UTC(2026, 7, 6, 20, 0, index + 21)).toISOString(),
    }));
    mockGET.mockImplementation(async (_path: string, options: {
      params: { query: { limit: number; after?: string } };
    }) => {
      const { after } = options.params.query;
      if (after) {
        return { data: { data: [], meta: { cursor: null, hasMore: false } } };
      }
      return { data: { data: newestWindow, meta: { cursor: null, hasMore: false } } };
    });
    const { client, Wrapper } = setup();
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.messages).toHaveLength(30));
    act(() => {
      appendDirectMessageToCache(client, "u1", "c1", [makeMessage("m20", {
        createdAt: new Date(Date.UTC(2026, 7, 6, 20, 0, 20)).toISOString(),
      })]);
    });

    await waitFor(() => expect(result.current.messages[0]?.id).toBe("m20"));
    expect(result.current.messages.at(-1)?.id).toBe("m50");
  });

  test("加载历史、按 after 增量同步并把分页按时间正序合并", async () => {
    mockGET.mockImplementation(async (_path: string, options: {
      params: { query: { cursor?: string; after?: string } };
    }) => {
      const { cursor, after } = options.params.query;
      if (after) {
        return { data: { data: [makeMessage("m2")], meta: { cursor: null, hasMore: false } } };
      }
      return cursor
        ? { data: { data: [makeMessage("m0")], meta: { cursor: null, hasMore: false } } }
        : { data: { data: [makeMessage("m1")], meta: { cursor: "m1", hasMore: true } } };
    });
    const { Wrapper } = setup();
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual(["m1", "m2"]));
    expect(mockGET).toHaveBeenCalledWith(
      "/api/v1/direct-conversations/{id}/messages",
      expect.objectContaining({
        params: expect.objectContaining({
          query: { limit: 50, after: "m1" },
        }),
      }),
    );
    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual([
      "m0",
      "m1",
      "m2",
    ]));
  });

  test("增量合并后立即使用新的消息游标继续追到真正最新", async () => {
    mockGET.mockImplementation(async (_path: string, options: {
      params: { query: { after?: string } };
    }) => {
      const { after } = options.params.query;
      if (!after) {
        return { data: { data: [makeMessage("m1")], meta: { cursor: null, hasMore: false } } };
      }
      if (after === "m1") {
        return { data: { data: [makeMessage("m2")], meta: { cursor: null, hasMore: false } } };
      }
      if (after === "m2") {
        return { data: { data: [makeMessage("m3")], meta: { cursor: null, hasMore: false } } };
      }
      return { data: { data: [], meta: { cursor: null, hasMore: false } } };
    });
    const { Wrapper } = setup();
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual([
      "m1",
      "m2",
      "m3",
    ]));
    expect(mockGET).toHaveBeenCalledWith(
      "/api/v1/direct-conversations/{id}/messages",
      expect.objectContaining({
        params: expect.objectContaining({ query: { limit: 50, after: "m2" } }),
      }),
    );
  });

  test("发送回执先到，不中断尚在读取的增量或跳过两次轮询之间的来信", async () => {
    const a = makeMessage("m1");
    const b = makeMessage("m2", { senderId: "u2", recipientId: "u1" });
    const c = makeMessage("m3");
    const afters: string[] = [];
    let finish!: () => void;
    mockGET.mockReset().mockImplementation(async (_path, { params: { query } }) => {
      if (!query.after) return messagesPage([a]);
      afters.push(query.after);
      if (query.after === a.id) {
        return new Promise(resolve => { finish = () => resolve(messagesPage([b, c])); });
      }
      return messagesPage([]);
    });
    mockPOST.mockResolvedValueOnce({ data: { data: c } });
    const { Wrapper } = setup();
    const { result } = renderHook(() => ({
      history: useDirectMessages("c1", "u1"),
      send: useDirectMessageActions("c1", "u1", "u2").send,
    }), { wrapper: Wrapper });

    await waitFor(() => expect(afters).toEqual([a.id]));
    await act(async () => {
      await result.current.send.mutateAsync({ clientRequestId: "send-c", content: c.content! });
    });
    await waitFor(() => expect(result.current.history.messages.map(m => m.id)).toEqual([a.id, c.id]));
    await act(async () => finish());
    await waitFor(() => expect(result.current.history.messages.map(m => m.id)).toEqual([a.id, b.id, c.id]));
    expect(afters).toEqual([a.id, c.id]);
    expect(mockGET).toHaveBeenCalledTimes(3);
  });

  test("切换账号后原账号收到回执，回来按 50 条连续补齐，保留更早的分页且不串号", async () => {
    const { client, Wrapper } = setup();
    const make = (n: number) => makeMessage(`m${n}`, {
      createdAt: new Date(Date.UTC(2026, 7, 6, 20, 0, n)).toISOString(),
    });
    const mine = queryKeys.directMessages.messages("u1", "c1");
    const other = queryKeys.directMessages.messages("u2", "c1");
    const olderPage = messagesPage([make(1)], "older").data;
    client.setQueryData(mine, {
      pages: [messagesPage([make(2)], "m2").data, olderPage], pageParams: [undefined, "m2"],
    });
    client.setQueryData(other, {
      pages: [messagesPage([makeMessage("other", { createdAt: make(2).createdAt })]).data], pageParams: [undefined],
    });
    const afters: string[] = [];
    const missing = Array.from({ length: 123 }, (_, index) => make(index + 3));
    let offline = true;
    mockGET.mockReset().mockImplementation(async (_path, { params: { query } }) => {
      afters.push(query.after);
      if (offline || query.after === "other") return messagesPage([]);
      const index = Number(query.after.slice(1)) - 2;
      const batch = missing.slice(index, index + query.limit);
      return messagesPage(batch, batch.length === 50 ? batch.at(-1)!.id : null);
    });
    const { result, rerender } = renderHook((user: string) => useDirectMessages("c1", user), {
      wrapper: Wrapper, initialProps: "u1",
    });
    await waitFor(() => expect(afters).toEqual(["m2"]));
    rerender("u2");
    await waitFor(() => expect(afters).toEqual(["m2", "other"]));
    act(() => replaceDirectMessageInCache(client, "u1", "c1", "optimistic:late", make(125)));
    expect(result.current.messages.map(m => m.id)).toEqual(["other"]);
    offline = false;
    rerender("u1");
    await waitFor(() => expect(result.current.messages.map(m => m.id)).toEqual(
      Array.from({ length: 125 }, (_, i) => `m${i + 1}`),
    ));
    expect(afters).toEqual(["m2", "other", "m2", "m52", "m102", "m125"]);
    expect(result.current.data?.pages[1]).toEqual(olderPage);
    expect(result.current.data?.pageParams).toEqual([undefined, "m2"]);
    expect(result.current.hasNextPage).toBe(true);
  });

  test("首次发起会话不伪造历史缓存，首次进入只加载一页并从已确认的末条同步", async () => {
    const { client, Wrapper } = setup();
    const first = makeMessage("m1");
    mockPOST.mockResolvedValueOnce({ data: { data: { conversation: { id: "c1" }, message: first } } });
    mockGET.mockReset().mockImplementation(async (_path, { params: { query } }) =>
      messagesPage(query.after ? [] : [first]));
    const start = renderHook(() => useStartDirectConversation("u1"), { wrapper: Wrapper });
    await act(async () => {
      await start.result.current.mutateAsync({ recipientId: "u2", clientRequestId: "first", content: "你好" });
    });
    expect(client.getQueryData(queryKeys.directMessages.messages("u1", "c1"))).toBeUndefined();
    const view = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });
    await waitFor(() => expect(mockGET).toHaveBeenCalledTimes(2));
    expect(mockGET.mock.calls.map(([, req]) => req.params.query)).toEqual([
      { limit: 30 }, { limit: 50, after: "m1" },
    ]);
    expect(view.result.current.messages).toEqual([first]);
  });

  test.each([true, false])("续页与增量交错到达，保留新消息且可恢复续页（临时失败 %s）", async (fail) => {
    const { Wrapper } = setup();
    let finishUpdates!: () => void;
    let finishOlder!: () => void;
    const older: string[] = [];
    const afters: string[] = [];
    mockGET.mockReset().mockImplementation(async (_path, { params: { query } }) => {
      if (query.cursor) {
        older.push(query.cursor);
        if (older.length > 1) return messagesPage([makeMessage("m0")]);
        return new Promise(resolve => {
          finishOlder = () => resolve(fail ? { error: new TypeError("offline") } : messagesPage([makeMessage("m0")]));
        });
      }
      if (!query.after) return messagesPage([makeMessage("m1")], "older");
      afters.push(query.after);
      if (query.after === "m1") {
        return new Promise(resolve => { finishUpdates = () => resolve(messagesPage([makeMessage("m2")])); });
      }
      return messagesPage([]);
    });
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });
    await waitFor(() => expect(afters).toEqual(["m1"]));
    act(() => { void result.current.fetchNextPage(); });
    await waitFor(() => expect(older).toEqual(["older"]));
    await act(async () => finishUpdates());
    await act(async () => finishOlder());
    await waitFor(() => expect(afters).toEqual(["m1", "m2"]));
    if (fail) {
      expect(result.current.isFetchNextPageError).toBe(true);
      expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m2"]);
      await act(async () => { await result.current.fetchNextPage(); });
    }
    await waitFor(() => expect(result.current.messages.map(m => m.id)).toEqual(["m0", "m1", "m2"]));
    expect(older).toEqual(fail ? ["older", "older"] : ["older"]);
    expect(result.current.isError).toBe(false);
  });

  test("权限失效后迟到的发送回执不会解除历史错误或恢复轮询", async () => {
    const { client, Wrapper } = setup();
    mockGET.mockReset().mockImplementation(async (_path, { params: { query } }) => {
      if (query.cursor) return { error: { code: 40300, status: 403 } };
      return query.after ? messagesPage([]) : messagesPage([makeMessage("m1")], "older");
    });
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });
    await waitFor(() => expect(mockGET).toHaveBeenCalledTimes(2));
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.isError).toBe(true));
    act(() => replaceDirectMessageInCache(client, "u1", "c1", "optimistic:late", makeMessage("m3")));
    await waitFor(() => expect(result.current.messages.at(-1)?.id).toBe("m3"));
    expect(result.current.error).toMatchObject({ status: 403 });
    expect(result.current.isError).toBe(true);
    expect(mockGET).toHaveBeenCalledTimes(3);
  });

  test("历史失败后重试已返回撤回占位，旧对账缓存不能恢复正文", async () => {
    const { client, Wrapper } = setup();
    const key = queryKeys.directMessages.messages("u1", "c1");
    client.setQueryData(queryKeys.directMessages.reconciliation("u1", "c1"), [makeMessage("m1", {
      media: {
        id: "image", url: "/old-image.jpg", thumbnailUrl: null, mediumUrl: null,
        contentType: "image/jpeg", width: 120, height: 80, animated: false,
      },
    })]);
    mockGET.mockReset().mockResolvedValueOnce({ error: new TypeError("offline") })
      .mockImplementation(async (_path, { params: { query } }) =>
        messagesPage(query.after ? [] : [recalled]));

    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    await act(async () => { await result.current.refetch(); });
    await waitFor(() => expect(mockGET).toHaveBeenCalledTimes(3));
    expect(client.getQueryData<InfiniteData<{ data: DirectMessage[] }>>(key)?.pages[0].data).toEqual([recalled]);
    expect(result.current.messages).toEqual([recalled]);
  });

  test.each(["增量", "发送回执", "同批重复"])("%s晚到也不能恢复已撤回内容", (source) => {
    const { client } = setup();
    const key = queryKeys.directMessages.messages("u1", "c1");
    const pending = makeMessage("optimistic:late1", { deliveryState: "sending" });
    const current = source === "同批重复" ? [makeMessage("m0")] : [makeMessage("m1"), pending];
    client.setQueryData(key, {
      pages: [messagesPage(current, "older").data, messagesPage(source === "同批重复" ? [] : [recalled]).data],
      pageParams: [undefined, "older"],
    });
    if (source === "发送回执") {
      replaceDirectMessageInCache(client, "u1", "c1", pending.id, makeMessage("m1"));
    } else if (source === "增量") {
      appendDirectMessageToCache(client, "u1", "c1", [makeMessage("m1"), makeMessage("m2")], "m1");
    } else {
      appendDirectMessageToCache(client, "u1", "c1", [recalled, makeMessage("m1")], "m0");
    }
    const history = client.getQueryData<InfiniteData<{ data: DirectMessage[] }>>(key)!;
    const messages = history.pages.flatMap((page) => page.data);
    const matches = messages.filter((message) => message.id === "m1");
    expect(matches.length).toBeGreaterThan(0);
    for (const message of matches) expect(message).toEqual(recalled);
    if (source === "发送回执") expect(messages).toEqual([recalled]);
    if (source === "增量") expect(messages).toContainEqual(makeMessage("m2"));
    expect(history.pageParams).toEqual([undefined, "older"]);
  });

  test.each(["首页", "较早页", "请求中对账"])("续页与%s的撤回记录重叠，展示和缓存均只保留占位", async (source) => {
    const { client, Wrapper } = setup();
    let finish!: () => void;
    mockGET.mockReset().mockImplementation(async (_path, { params: { query } }) => {
      if (query.after) return messagesPage([]);
      if (!query.cursor) return messagesPage([source === "首页" ? recalled : makeMessage("m1")], "older");
      return new Promise((resolve) => {
        finish = () => resolve(messagesPage([makeMessage("m0"), source === "较早页" ? recalled : makeMessage("m1")]));
      });
    });
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    act(() => { void result.current.fetchNextPage(); });
    await waitFor(() => expect(finish).toBeDefined());
    if (source === "请求中对账") {
      act(() => reconcileDirectMessagesInCache(client, "u1", "c1", [recalled]));
      await waitFor(() => expect(result.current.messages).toEqual([recalled]));
    }
    await act(async () => finish());
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.messages).toEqual([makeMessage("m0"), recalled]);
    expect(result.current.data?.pages.map((page) => page.data)).toEqual([[recalled], [makeMessage("m0"), recalled]]);
    expect(result.current.data?.pageParams).toEqual([undefined, "older"]);
  });

  test("低频对账会替换最近一页中已撤回的旧消息", async () => {
    mockGET.mockImplementation(async (_path: string, options: {
      params: { query: { limit: number; after?: string } };
    }) => {
      const { limit, after } = options.params.query;
      if (after) {
        return { data: { data: [], meta: { cursor: null, hasMore: false } } };
      }
      if (limit === 50) {
        return {
          data: {
            data: [makeMessage("m1", { content: null, recalledAt: "2026-08-06T20:01:00Z" })],
            meta: { cursor: null, hasMore: false },
          },
        };
      }
      return { data: { data: [makeMessage("m1")], meta: { cursor: null, hasMore: false } } };
    });
    const { client, Wrapper } = setup();
    const { result } = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(async () => {
      await client.invalidateQueries({
        queryKey: queryKeys.directMessages.reconciliation("u1", "c1"),
      });
    });
    await waitFor(() => expect(result.current.messages[0]?.recalledAt).not.toBeNull());
  });

  test("缺少会话 ID、API 错误与空响应均可识别", async () => {
    const { Wrapper } = setup();
    mockGET.mockResolvedValueOnce({ error: { message: "history failed" } });
    const failed = renderHook(() => useDirectMessages("c1", "u1"), { wrapper: Wrapper });
    await waitFor(() => expect(failed.result.current.isError).toBe(true));

    const second = setup();
    mockGET.mockResolvedValue({ data: undefined, error: undefined });
    const empty = renderHook(() => useDirectMessages("c2", "u1"), { wrapper: second.Wrapper });
    await waitFor(() => expect(empty.result.current.isError).toBe(true));
    expect(empty.result.current.error).toEqual(new Error("消息历史响应为空"));
  });
});

test("首条未读跨多页时含锚点起读，after 续读到重叠位置，向前只传最早 cursor", async () => {
  const { Wrapper } = setup();
  const messageAt = (i: number) => makeMessage("n" + i, {
    createdAt: new Date(Date.UTC(2026, 10, 20, 12, 0, i)).toISOString(),
  });
  const section = (first: number, count: number) => Array.from({ length: count }, (_, i) => messageAt(i + first));
  const seen: Array<Record<string, string>> = [];
  mockGET.mockReset().mockImplementation(async (_, { params: { query } }) => {
    seen.push(query);
    if (query.fromMessageId) return messagesPage(section(1, 50), "n50");
    if (query.after === "n50") return messagesPage(section(51, 50), "n100");
    if (query.after === "n100") return messagesPage(section(101, 30));
    if (query.after) return messagesPage([]);
    if (query.cursor === "n1") return messagesPage([messageAt(0)]);
    return messagesPage(section(101, 30), "n101");
  });
  const { result } = renderHook(() => useDirectMessages("c1", "u1", { firstUnread: "n1" }), { wrapper: Wrapper });
  await waitFor(() => expect(result.current.messages).toHaveLength(130));
  await act(async () => { await result.current.fetchNextPage(); });
  await waitFor(() => expect(result.current.messages.map(item => item.id)).toEqual(section(0, 131).map(item => item.id)));
  expect(seen).toContainEqual({ fromMessageId: "n1", limit: 50 });
  expect(seen).toContainEqual({ cursor: "n1", limit: 30 });
  expect(seen.every(q => [q.cursor, q.after, q.fromMessageId].filter(Boolean).length <= 1)).toBe(true);
});

test("原消息未在最近页时，引用撤回投影仍清理历史和所有引用，迟到回执不能还原", () => {
  const { client } = setup();
  const key = queryKeys.directMessages.messages("u1", "c1");
  const replyTo = { id: "m1", senderId: "u1", contentPreview: "保密原文", isRecalled: false };
  const quote = makeMessage("m2", { replyTo });
  client.setQueryData(key, {
    pages: [{ data: [quote, makeMessage("m3", { replyTo })] }, { data: [makeMessage("m1", { content: "保密原文" })] }],
    pageParams: [undefined, "m2"],
  });
  reconcileDirectMessagesInCache(client, "u1", "c1", [makeMessage("m2", {
    replyTo: { ...replyTo, isRecalled: true, contentPreview: null },
  })]);
  appendDirectMessageToCache(client, "u1", "c1", [quote]);
  const cached = client.getQueryData<InfiniteData<{data: DirectMessage[]}>>(key)!;
  expect(cached.pages[0].data.every(item => item.replyTo?.isRecalled && !item.replyTo.contentPreview)).toBe(true);
  expect(JSON.stringify(cached)).not.toContain("保密原文");
});
