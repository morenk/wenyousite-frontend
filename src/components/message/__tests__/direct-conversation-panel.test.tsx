import { cleanup, render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  conversationQuery: vi.fn(),
  history: vi.fn(),
  actions: vi.fn(),
  blockActions: vi.fn(),
  confirm: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  virtualScrollToIndex: vi.fn(),
  virtualScrollToEnd: vi.fn(),
  virtualScrollToOffset: vi.fn(),
  virtualContainerRef: vi.fn(),
  virtualOptions: vi.fn(),
  recallCallback: vi.fn(),
}));

vi.mock("@tanstack/react-virtual", () => ({
  elementScroll: vi.fn(),
  useVirtualizer: (options: { count: number }) => {
    const ready = mocks.virtualOptions(options) !== false;
    return {
      getVirtualItems: () => Array.from({ length: ready ? options.count : 0 }, (_, index) => ({
        index,
        key: `row-${index}`,
        start: index * 100,
      })),
      getTotalSize: () => options.count * 100,
      measureElement: vi.fn(),
      containerRef: mocks.virtualContainerRef,
      scrollToIndex: mocks.virtualScrollToIndex,
      scrollToEnd: mocks.virtualScrollToEnd,
      scrollToOffset: mocks.virtualScrollToOffset,
    };
  },
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/api/hooks/use-direct-conversations", () => ({
  useDirectConversation: () => mocks.conversationQuery(),
}));
vi.mock("@/api/hooks/use-direct-messages", () => ({
  useDirectMessages: () => mocks.history(),
}));
vi.mock("@/api/hooks/use-direct-message-actions", () => ({
  useDirectMessageActions: () => mocks.actions(),
}));
vi.mock("@/api/hooks/use-block-actions", () => ({
  useBlockActions: (id: string) => mocks.blockActions(id),
}));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));
vi.mock("@/components/message/direct-message-composer", () => ({
  DirectMessageComposer: ({ onSend }: { onSend: (value: { content: string; clientRequestId: string }) => void }) => (
    <button
      type="button"
      onClick={() => onSend({ content: "新消息", clientRequestId: "client-id" })}
    >
      测试发送
    </button>
  ),
}));
vi.mock("@/components/message/direct-message-bubble", () => ({
  DirectMessageBubble: ({
    message,
    hideRequestImage,
    canRecall,
    onRecall,
  }: {
    message: { id: string; content: string | null };
    hideRequestImage: boolean;
    canRecall: boolean;
    onRecall: (messageId: string) => void;
  }) => {
    mocks.recallCallback(onRecall);
    return (
      <div>
        <span>{message.content ?? message.id}</span>
        {hideRequestImage && <span>图片已隐藏</span>}
        {canRecall && (
          <button type="button" onClick={() => onRecall(message.id)}>撤回 {message.id}</button>
        )}
      </div>
    );
  },
}));

import { setAuthSession, clearAuthSession } from "@/lib/auth-store";
const actor = { id: "u1", username: "本人", email: "me@example.test", role: "USER", avatar: null };
import { DirectConversationPanel } from "@/components/message/direct-conversation-panel";

function mutation() {
  return { mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue({}), isPending: false };
}

const baseConversation = {
  id: "c1",
  status: "ACCEPTED" as const,
  requestDirection: "NONE" as const,
  otherUser: { id: "u2", username: "用户二", avatar: null, isDeactivated: false },
  lastMessage: null,
  unreadCount: 1,
  archivedAt: null,
  lastMessageAt: "2026-08-06T20:00:00Z",
  createdAt: "2026-08-06T19:00:00Z",
  canSend: true,
  canAccept: false,
  canDecline: false,
  isBlocked: false,
};

let actionSet: ReturnType<typeof makeActions>;
let blockSet: { block: ReturnType<typeof mutation>; unblock: ReturnType<typeof mutation>; reconcile: ReturnType<typeof mutation>; isPending: boolean; needsReconciliation: boolean };

function makeActions() {
  return {
    send: mutation(),
    handleRequest: mutation(),
    setArchived: mutation(),
    markRead: mutation(),
    recall: mutation(),
  };
}

function setConversation(overrides: Record<string, unknown> = {}) {
  mocks.conversationQuery.mockReturnValue({
    data: { ...baseConversation, ...overrides },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
}

// happy-dom 不计算虚拟行位置。按消息顺序模拟滚动容器与实际已挂载的行。
function measureLog(scrollTop = 600, clientHeight = 400) {
  const log = screen.getByRole("log", { name: "消息记录" });
  Object.defineProperties(log, {
    scrollHeight: { configurable: true, value: 1_000 },
    clientHeight: { configurable: true, writable: true, value: clientHeight },
    scrollTop: { configurable: true, writable: true, value: scrollTop },
  });
  const bounds = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this === log) return new DOMRect(0, 20, 300, log.clientHeight);
    const row = this.parentElement;
    if (log.contains(this) && row?.hasAttribute("data-index") && row.lastElementChild === this) {
      const after = log.querySelectorAll("[data-index]").length - 1 - Number(row.dataset.index);
      return new DOMRect(0, 20 + log.scrollHeight - log.scrollTop - 90 * (after + 1), 300, 80);
    }
    return bounds.call(this);
  });
  return log;
}

function scrollLog(log: HTMLElement, top: number) {
  log.scrollTop = top;
  act(() => { log.dispatchEvent(new Event("scroll", { bubbles: true })); });
}

async function painted() {
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
}

beforeEach(() => {
  vi.clearAllMocks();
  setAuthSession(actor, "test-token");
  actionSet = makeActions();
  blockSet = { block: mutation(), unblock: mutation(), reconcile: mutation(), isPending: false, needsReconciliation: false };
  mocks.actions.mockReturnValue(actionSet);
  mocks.virtualOptions.mockReturnValue(true);
  mocks.blockActions.mockReturnValue(blockSet);
  mocks.confirm.mockResolvedValue(true);
  setConversation();
  mocks.history.mockReturnValue({
    messages: [
      {
        id: "m1",
        conversationId: "c1",
        senderId: "u2",
        recipientId: "u1",
        content: "收到的消息",
        recalledAt: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: "m2",
        conversationId: "c1",
        senderId: "u1",
        recipientId: "u2",
        content: "我的消息",
        recalledAt: null,
        createdAt: new Date().toISOString(),
      },
    ],
    isLoading: false,
    isError: false,
    hasNextPage: true,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetchLatest: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DirectConversationPanel", () => {
  test("消息区域还没有高度或距底部仍有一段时不提前标读", async () => {
    render(<DirectConversationPanel conversationId="c1" />);
    const log = measureLog(1_000, 0);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();

    Object.defineProperty(log, "clientHeight", { value: 400 });
    scrollLog(log, 568);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    scrollLog(log, 599.5);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m1", expect.anything()));
  });

  test("虚拟行延后挂载时不提前标读，首屏渲染完成后无需手动滚动", async () => {
    mocks.virtualOptions.mockReturnValue(false);
    const view = render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    mocks.virtualOptions.mockReturnValue(true);
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m1", expect.anything());
  });

  test("隐藏的标签页不标读，回到前台时只标记一次当前实际显示的对方消息", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m1", expect.anything()));
    document.dispatchEvent(new Event("visibilitychange"));
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledOnce();
  });

  test("上翻时收到增量，点击回到底部后要等真实滚动到尾才标读", async () => {
    setConversation({ unreadCount: 0 });
    const history = mocks.history();
    const view = render(<DirectConversationPanel conversationId="c1" />);
    const log = measureLog();
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    scrollLog(log, 100);

    setConversation({ unreadCount: 1 });
    mocks.history.mockReturnValue({ ...history, messages: [...history.messages, { ...history.messages[0], id: "m3" }] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "回到最新消息" }));
    await painted();
    expect(history.refetchLatest).toHaveBeenCalledOnce();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    scrollLog(log, 600);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m3", expect.anything()));
  });

  test("自己先发出的消息和较早历史不触发标读，增量先于详情轮询到达时使用对方消息", async () => {
    setConversation({ unreadCount: 0 });
    const history = mocks.history();
    const view = render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    await painted();
    const mine = { ...history.messages[1], id: "m4" };
    const earlier = { ...history.messages[0], id: "m0" };
    mocks.history.mockReturnValue({ ...history, messages: [earlier, ...history.messages, mine] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();

    const incoming = { ...history.messages[0], id: "m3" };
    mocks.history.mockReturnValue({ ...history, messages: [earlier, ...history.messages, incoming, mine] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m3", expect.anything()));
    setConversation({ unreadCount: 1 });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledOnce();
  });

  test("时间线虽已到底但对方消息仍在视口外，不误报已读", async () => {
    render(<DirectConversationPanel conversationId="c1" />);
    const log = measureLog(920, 80);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    Object.defineProperty(log, "clientHeight", { value: 400 });
    scrollLog(log, 600);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m1", expect.anything()));
  });

  test.each(["离开", "切换账号", "切换会话"])("实际显示前%s会取消未提交的已读动作", async (action) => {
    const view = render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    if (action === "离开") view.unmount();
    if (action === "切换账号") setAuthSession({ ...actor, id: "other" }, "other-token");
    if (action === "切换会话") view.rerender(<DirectConversationPanel conversationId="c2" />);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
  });

  test("自己的长消息挡住对方消息时，先上翻看到，再到底才标读", async () => {
    render(<DirectConversationPanel conversationId="c1" />);
    const log = measureLog(920, 80);
    await painted();
    scrollLog(log, 820);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    scrollLog(log, 920);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m1", expect.anything()));
  });

  test("上次标读尚未返回时先等候，随后只提交最新已显示的对方消息", async () => {
    const history = mocks.history();
    const view = render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledOnce());
    const first = actionSet.markRead.mutate.mock.calls[0][1] as { onError: () => void };
    actionSet.markRead.isPending = true;
    mocks.history.mockReturnValue({ ...history, messages: [...history.messages, { ...history.messages[0], id: "m3" }] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledOnce();
    actionSet.markRead.isPending = false;
    setConversation({ unreadCount: 0 });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenLastCalledWith("m3", expect.anything()));
    first.onError();
    document.dispatchEvent(new Event("visibilitychange"));
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledTimes(2);
  });

  test("离线时不排队提交已读，联网后按当前可见内容标记", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledExactlyOnceWith("m1", expect.anything()));
  });

  test("账号已切换但旧面板仍在重绘时不借新账号标读", async () => {
    const view = render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    setAuthSession({ ...actor, id: "other" }, "other-token");
    mocks.history.mockReturnValue({ ...mocks.history(), messages: [...mocks.history().messages] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
  });

  test("会话详情就绪前不提前消耗首次定位或标记已读", async () => {
    mocks.conversationQuery.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const view = render(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.virtualScrollToEnd).not.toHaveBeenCalled();
    expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
    setConversation();
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.virtualScrollToEnd).toHaveBeenCalledWith({ behavior: "auto" });
    measureLog();
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledOnce());
  });

  test("已接受会话展示历史、标记已读并支持发送、加载与归档", async () => {
    const history = mocks.history();
    mocks.history.mockReturnValue(history);
    render(<DirectConversationPanel conversationId="c1" />);

    measureLog();
    expect(screen.getByRole("link", { name: /用户二/ })).toHaveAttribute("href", "/users/u2");
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({ onError: expect.any(Function) }),
    ));
    await userEvent.click(screen.getByRole("button", { name: "测试发送" }));
    expect(actionSet.send.mutateAsync).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "查看更早消息" }));
    expect(history.fetchNextPage).toHaveBeenCalled();
    await userEvent.click(screen.getByTitle("归档"));
    expect(actionSet.setArchived.mutateAsync).toHaveBeenCalledWith(true);
    expect(mocks.toastSuccess).not.toHaveBeenCalledWith("已归档");
  });

  test("本人十分钟内消息可撤回", async () => {
    render(<DirectConversationPanel conversationId="c1" />);
    const recall = await screen.findByRole("button", { name: "撤回 m2" });
    await userEvent.click(recall);
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "撤回消息" }));
    expect(actionSet.recall.mutateAsync).toHaveBeenCalledWith("m2");
    expect(mocks.toastSuccess).toHaveBeenCalledWith("消息已撤回");
  });

  test("同一会话轮询刷新复用撤回回调，已打开的确认仍然有效", async () => {
    let confirm!: (value: boolean) => void;
    mocks.confirm.mockImplementationOnce(() => new Promise<boolean>((resolve) => { confirm = resolve; }));
    const view = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(await screen.findByRole("button", { name: "撤回 m2" }));
    const onRecall = mocks.recallCallback.mock.lastCall?.[0];
    expect(onRecall).toBeTypeOf("function");

    setConversation({ unreadCount: 0 });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.recallCallback.mock.lastCall?.[0]).toBe(onRecall);
    await act(async () => { confirm(true); });
    expect(actionSet.recall.mutateAsync).toHaveBeenCalledWith("m2");
    expect(mocks.toastSuccess).toHaveBeenCalledWith("消息已撤回");
  });

  test.each([
    { reduced: false, behavior: "smooth" },
    { reduced: true, behavior: "instant" },
  ])("本人新消息只跟随一次，减少动画 $reduced，回执和补到的来信不抢上翻位置", ({ reduced, behavior }) => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    vi.spyOn(window, "matchMedia").mockReturnValue({ ...media, matches: reduced });
    const initialHistory = mocks.history();
    mocks.history.mockReturnValue(initialHistory);
    const view = render(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.virtualScrollToEnd).toHaveBeenCalledWith({ behavior: "auto" });
    mocks.virtualScrollToEnd.mockClear();
    const log = measureLog();

    mocks.history.mockReturnValue({
      ...initialHistory,
      messages: [
        ...initialHistory.messages,
        {
          id: "optimistic:client-id",
          senderId: "u1",
          recipientId: "u2",
          content: "立即显示",
          recalledAt: null,
          createdAt: new Date().toISOString(),
          deliveryState: "sending",
        },
      ],
    });
    view.rerender(<DirectConversationPanel conversationId="c1" />);

    expect(mocks.virtualScrollToOffset).toHaveBeenCalledExactlyOnceWith(log.scrollHeight, { behavior });
    scrollLog(log, 0);
    const confirmed = { ...initialHistory.messages[1], id: "confirmed", content: "立即显示" };
    mocks.history.mockReturnValue({ ...initialHistory, messages: [...initialHistory.messages, confirmed] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    const incoming = { ...initialHistory.messages[0], id: "incoming" };
    mocks.history.mockReturnValue({ ...initialHistory, messages: [...initialHistory.messages, incoming, confirmed] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.virtualScrollToOffset).toHaveBeenCalledOnce();
    expect(mocks.virtualScrollToEnd).not.toHaveBeenCalled();
    expect(log.scrollTop).toBe(0);
    expect(screen.getByRole("button", { name: "回到最新消息" })).toBeVisible();
  });

  test.each([true, false])("未单独绘制待发送行时，已确认消息只跟随正在读末尾的会话（到底 %s）", (atEnd) => {
    const initial = mocks.history();
    const view = render(<DirectConversationPanel conversationId="c1" />);
    const log = measureLog();
    if (!atEnd) scrollLog(log, 0);
    mocks.virtualScrollToEnd.mockClear();
    mocks.history.mockReturnValue({
      ...initial,
      messages: [...initial.messages, { ...initial.messages[1], id: "ack" }],
    });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.virtualScrollToEnd).not.toHaveBeenCalled();
    if (atEnd) {
      expect(mocks.virtualScrollToOffset).toHaveBeenCalledExactlyOnceWith(log.scrollHeight, { behavior: "auto" });
    } else {
      expect(mocks.virtualScrollToOffset).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "回到最新消息" })).toBeVisible();
    }
  });

  test("长记录使用直接 DOM 定位且数据不变时复用测量回调", () => {
    const view = render(<DirectConversationPanel conversationId="c1" />);
    const initialOptions = mocks.virtualOptions.mock.calls.at(-1)?.[0] as {
      directDomUpdates: boolean;
      directDomUpdatesMode: string;
      getItemKey: (index: number) => string | number;
    };

    expect(initialOptions).toEqual(expect.objectContaining({
      directDomUpdates: true,
      directDomUpdatesMode: "transform",
    }));
    expect(mocks.virtualContainerRef).toHaveBeenCalledWith(expect.any(HTMLDivElement));

    view.rerender(<DirectConversationPanel conversationId="c1" />);
    const rerenderedOptions = mocks.virtualOptions.mock.calls.at(-1)?.[0] as {
      getItemKey: (index: number) => string | number;
    };
    expect(rerenderedOptions.getItemKey).toBe(initialOptions.getItemKey);
  });

  test("离开底部时返回入口会刷新并一次定位到最新消息", async () => {
    const history = mocks.history();
    mocks.history.mockReturnValue(history);
    render(<DirectConversationPanel conversationId="c1" />);
    mocks.virtualScrollToEnd.mockClear();

    const messageLog = screen.getByRole("log", { name: "消息记录" });
    Object.defineProperties(messageLog, {
      scrollHeight: { configurable: true, value: 1_000 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    });
    messageLog.dispatchEvent(new Event("scroll", {
      bubbles: true,
    }));

    const jumpButton = await screen.findByRole("button", { name: "回到最新消息" });
    await userEvent.click(jumpButton);
    expect(mocks.virtualScrollToEnd).toHaveBeenCalledWith({ behavior: "auto" });
    expect(history.refetchLatest).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "回到最新消息" })).not.toBeInTheDocument();

    messageLog.scrollTop = 600;
    messageLog.dispatchEvent(new Event("scroll", { bubbles: true }));
    expect(screen.queryByRole("button", { name: "回到最新消息" })).not.toBeInTheDocument();
  });

  test("高度测量完成后内容已全部可见时，无需滚动也会收起返回最新入口", async () => {
    const watched = new Map<Element, () => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly callback: () => void) {}
      observe(target: Element) { watched.set(target, this.callback); }
      disconnect() {
        for (const [element, callback] of watched) if (callback === this.callback) watched.delete(element);
      }
    });
    try {
      const view = render(<DirectConversationPanel conversationId="c1" />);
      const log = screen.getByRole("log", { name: "消息记录" });
      const timeline = log.firstElementChild!;
      Object.defineProperties(log, {
        scrollHeight: { configurable: true, value: 900 },
        clientHeight: { configurable: true, value: 450 },
      });
      act(() => watched.get(timeline)!());
      expect(log.scrollTop).toBe(450);
      // 向下校准的原生 scroll 可能先于 ResizeObserver 到达，此时行高仍在改变。
      Object.defineProperty(log, "scrollHeight", { value: 1_180 });
      log.scrollTop = 580;
      act(() => { log.dispatchEvent(new Event("scroll", { bubbles: true })); });
      expect(screen.queryByRole("button", { name: "回到最新消息" })).not.toBeInTheDocument();
      Object.defineProperty(log, "scrollHeight", { value: 1_320 });
      act(() => watched.get(timeline)!());
      expect(log.scrollTop).toBe(870);
      // Firefox 可能先回调 ResizeObserver，随后虚拟列表按多条估算行重新写入旧位置。
      const options = mocks.virtualOptions.mock.calls.at(-1)![0];
      log.scrollTop = 486;
      options.scrollToFn(450, { adjustments: 36 }, { scrollElement: log });
      act(() => { log.dispatchEvent(new Event("scroll", { bubbles: true })); });
      expect(log.scrollTop).toBe(870);
      expect(screen.queryByRole("button", { name: "回到最新消息" })).not.toBeInTheDocument();
      // 目标超过原生滚动上限，随后又有时间行撑高消息。
      options.scrollToFn(1_050, {}, { scrollElement: log });
      Object.defineProperty(log, "scrollHeight", { value: 1_372 });
      act(() => watched.get(timeline)!());
      expect(log.scrollTop).toBe(922);
      log.scrollTop = 0;
      Object.defineProperty(log, "scrollHeight", { value: 1_500 });
      act(() => { log.dispatchEvent(new Event("scroll", { bubbles: true })); });
      act(() => watched.get(timeline)!());
      expect(log.scrollTop).toBe(0);
      expect(screen.getByRole("button", { name: "回到最新消息" })).toBeVisible();
      Object.defineProperty(log, "scrollHeight", { value: 450 });
      act(() => watched.get(timeline)!());
      expect(screen.queryByRole("button", { name: "回到最新消息" })).not.toBeInTheDocument();
      expect(watched.has(log)).toBe(true);
      view.unmount();
      expect(watched.has(log)).toBe(false);
      expect(watched.has(timeline)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("切换会话时重新按首次进入定位到底部", () => {
    const history = mocks.history();
    mocks.history.mockReturnValue(history);
    const view = render(<DirectConversationPanel conversationId="c1" />);
    expect(mocks.virtualScrollToEnd).toHaveBeenCalledWith({ behavior: "auto" });
    mocks.virtualScrollToEnd.mockClear();

    view.rerender(<DirectConversationPanel conversationId="c2" />);

    expect(mocks.virtualScrollToEnd).toHaveBeenCalledWith({ behavior: "auto" });
  });

  test("连续消息按五分钟间隔合并为居中时间线节点", async () => {
    vi.spyOn(Date, "now").mockReturnValue(new Date(new Date(2026, 7, 7, 15, 0, 0).toISOString()).getTime());
    const history = mocks.history();
    mocks.history.mockReturnValue({
      ...history,
      messages: [
        { ...history.messages[0], id: "timeline-1", createdAt: new Date(2026, 7, 7, 14, 0, 0).toISOString() },
        { ...history.messages[1], id: "timeline-2", createdAt: new Date(2026, 7, 7, 14, 2, 0).toISOString() },
        { ...history.messages[0], id: "timeline-3", createdAt: new Date(2026, 7, 7, 14, 7, 0).toISOString() },
      ],
    });
    const { container } = render(<DirectConversationPanel conversationId="c1" />);

    await waitFor(() => expect(container.querySelectorAll("time")).toHaveLength(2));
    expect(container.querySelectorAll("time")[0]).toHaveTextContent("1 小时前");
    expect(container.querySelectorAll("time")[1]).toHaveTextContent("53 分钟前");
    for (const time of container.querySelectorAll("time")) {
      expect(time).toHaveAttribute("title", "2026-08-07");
      expect(time).toHaveAccessibleName("2026-08-07");
    }
  });

  test("收到的待处理请求可接受、拒绝且隐藏陌生图片", async () => {
    setConversation({
      status: "PENDING",
      requestDirection: "INCOMING",
      canSend: false,
      canAccept: true,
      canDecline: true,
    });
    render(<DirectConversationPanel conversationId="c1" />);
    expect(screen.getByText("发来的消息请求")).toBeInTheDocument();
    expect(screen.getByText("图片已隐藏")).toBeInTheDocument();
    const request = screen.getByRole("group", { name: "消息请求" });
    expect(request).toHaveTextContent("发来的消息请求");
    expect(request).toContainElement(screen.getByRole("button", { name: "拒绝" }));
    expect(request).toContainElement(screen.getByRole("button", { name: "接受" }));
    expect(screen.queryByRole("button", { name: "测试发送" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "接受" }));
    expect(actionSet.handleRequest.mutateAsync).toHaveBeenCalledWith("ACCEPT");
    await userEvent.click(screen.getByRole("button", { name: "拒绝" }));
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "拒绝消息请求" }));
    expect(actionSet.handleRequest.mutateAsync).toHaveBeenCalledWith("DECLINE");
  });

  describe.each(["拒绝", "撤回"])("%s操作", (operation) => {
    test.each(["换会话再返回", "切换账号再返回", "更换对方", "离页"])("%s后原确认失效", async (change) => {
      let confirm!: (value: boolean) => void;
      mocks.confirm.mockImplementationOnce(() => new Promise<boolean>((resolve) => { confirm = resolve; }));
      if (operation === "拒绝") {
        setConversation({ status: "PENDING", requestDirection: "INCOMING", canSend: false, canDecline: true });
      }
      const view = render(<DirectConversationPanel conversationId="c1" />);
      const name = operation === "拒绝" ? "拒绝" : "撤回 m2";
      await userEvent.click(await screen.findByRole("button", { name }));
      expect(mocks.confirm).toHaveBeenCalledOnce();
      if (change === "换会话再返回") {
        view.rerender(<DirectConversationPanel conversationId="c2" />);
        view.rerender(<DirectConversationPanel conversationId="c1" />);
      } else if (change === "切换账号再返回") {
        setAuthSession({ ...actor, id: "new-user" }, "other-token");
        setAuthSession(actor, "new-token");
      } else if (change === "更换对方") {
        setConversation({ otherUser: { ...baseConversation.otherUser, id: "u3" } });
        view.rerender(<DirectConversationPanel conversationId="c1" />);
      } else view.unmount();

      await act(async () => { confirm(true); });
      expect(actionSet.handleRequest.mutateAsync).not.toHaveBeenCalled();
      expect(actionSet.recall.mutateAsync).not.toHaveBeenCalled();
      expect(mocks.toastSuccess).not.toHaveBeenCalled();
      expect(mocks.toastError).not.toHaveBeenCalled();
    });
  });

  test("拉黑需确认，已存在任一方向拉黑时隐藏会话且不误导为可解除", async () => {
    const first = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByRole("button", { name: "拉黑" }));
    expect(blockSet.block.mutateAsync).toHaveBeenCalled();
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "拉黑用户" }));
    expect(mocks.toastSuccess).not.toHaveBeenCalledWith("已拉黑");
    first.unmount();

    setConversation({ isBlocked: true, canSend: false });
    render(<DirectConversationPanel conversationId="c1" />);
    expect(screen.getByText("无法加载该会话")).toBeInTheDocument();
    expect(screen.queryByText(/历史消息仅供查看/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "取消拉黑" })).not.toBeInTheDocument();
  });

  test("归档会话可恢复，注销/等待/拒绝/取消均展示对应只读原因", async () => {
    setConversation({ archivedAt: "2026-08-06T20:00:00Z" });
    const archived = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByTitle("取消归档"));
    expect(actionSet.setArchived.mutateAsync).toHaveBeenCalledWith(false);
    archived.unmount();

    for (const [overrides, text] of [
      [{ canSend: false, otherUser: { ...baseConversation.otherUser, isDeactivated: true } }, "该用户已注销"],
      [{ status: "PENDING", requestDirection: "OUTGOING", canSend: false }, "对方接受消息请求后"],
      [{ status: "DECLINED", canSend: false }, "该消息请求已被拒绝"],
      [{ status: "CANCELED", canSend: false }, "该消息请求已取消"],
    ] as const) {
      setConversation(overrides);
      const view = render(<DirectConversationPanel conversationId="c1" />);
      expect(screen.getByText(new RegExp(text))).toBeInTheDocument();
      view.unmount();
    }
  });

  test("加载、详情错误、历史错误与空历史状态可见", async () => {
    mocks.conversationQuery.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const loading = render(<DirectConversationPanel conversationId="c1" />);
    expect(screen.queryByText("用户二")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "正在加载会话" })).toBeInTheDocument();
    loading.unmount();

    const refetch = vi.fn();
    mocks.conversationQuery.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    const error = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalled();
    error.unmount();

    setConversation();
    const retryHistory = vi.fn();
    mocks.history.mockReturnValue({
      messages: [], isLoading: false, isError: true, hasNextPage: false, refetch: retryHistory,
    });
    const historyError = render(<DirectConversationPanel conversationId="c1" />);
    expect(screen.getByText("消息加载失败")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(retryHistory).toHaveBeenCalledOnce();
    historyError.unmount();

    mocks.history.mockReturnValue({
      messages: [], isLoading: false, isError: false, hasNextPage: false,
    });
    render(<DirectConversationPanel conversationId="c1" />);
    expect(screen.getByText("暂无可显示的消息")).toBeInTheDocument();
  });

  test("较早消息续页临时失败时原地重试，权限失效时隐藏旧消息", async () => {
    const history = { ...mocks.history(), isError: true, isFetchNextPageError: true };
    mocks.history.mockReturnValue({ ...history, error: new TypeError("offline") });
    const view = render(<DirectConversationPanel conversationId="c1" />);
    expect(screen.getByText("收到的消息")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "重试加载更早消息" }));
    expect(history.fetchNextPage).toHaveBeenCalledOnce();
    mocks.history.mockReturnValue({ ...history, error: { status: 403, code: 40300 } });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    expect(screen.queryByText("收到的消息")).not.toBeInTheDocument();
    expect(screen.getByText("消息加载失败")).toBeVisible();
  });

  test("取消确认或 mutation 失败不会误报成功", async () => {
    mocks.confirm.mockResolvedValueOnce(false);
    const first = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByRole("button", { name: "拉黑" }));
    expect(blockSet.block.mutateAsync).not.toHaveBeenCalled();
    first.unmount();

    actionSet.setArchived.mutateAsync.mockRejectedValueOnce({ message: "archive failed" });
    render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByTitle("归档"));
    expect(mocks.toastError).toHaveBeenCalledWith("archive failed");
  });

  test("已读失败不会被 mutation 重渲染或普通滚动连发，重新到底后仅重试一次", async () => {
    const history = mocks.history();
    mocks.actions.mockImplementation(() => ({ ...actionSet, markRead: { ...actionSet.markRead } }));
    const view = render(<DirectConversationPanel conversationId="c1" />);
    const log = measureLog();
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledTimes(1));
    const options = actionSet.markRead.mutate.mock.calls[0][1] as { onError: () => void };
    options.onError();
    mocks.history.mockReturnValue({ ...history, messages: [...history.messages] });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    scrollLog(log, 600);
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledOnce();

    scrollLog(log, 250);
    await painted();
    scrollLog(log, 600);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledTimes(2));
    expect(actionSet.markRead.mutate).toHaveBeenLastCalledWith("m1", expect.anything());
  });

  test("已读失败只在会话详情成功刷新或标签页恢复时重试", async () => {
    const query = mocks.conversationQuery();
    mocks.conversationQuery.mockReturnValue({ ...query, dataUpdatedAt: 10 });
    const view = render(<DirectConversationPanel conversationId="c1" />);
    measureLog();
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledOnce());
    const rejectLatest = () => (actionSet.markRead.mutate.mock.calls.at(-1)![1] as { onError: () => void }).onError();
    rejectLatest();
    mocks.conversationQuery.mockReturnValue({ ...query, dataUpdatedAt: 10 });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledOnce();
    mocks.conversationQuery.mockReturnValue({ ...query, dataUpdatedAt: 20 });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledTimes(2));
    rejectLatest();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await painted();
    expect(actionSet.markRead.mutate).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(actionSet.markRead.mutate).toHaveBeenCalledTimes(3));
    expect(actionSet.markRead.mutate).toHaveBeenLastCalledWith("m1", expect.anything());
  });

  test("接受、拉黑和撤回失败时展示后端错误且不提示成功", async () => {
    setConversation({
      status: "PENDING",
      requestDirection: "INCOMING",
      canSend: false,
      canAccept: true,
      canDecline: true,
    });
    actionSet.handleRequest.mutateAsync.mockRejectedValueOnce({ message: "accept failed" });
    const pending = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByRole("button", { name: "接受" }));
    expect(mocks.toastError).toHaveBeenCalledWith("accept failed");
    expect(mocks.toastSuccess).not.toHaveBeenCalledWith("已接受消息请求");
    pending.unmount();

    setConversation();
    blockSet.block.mutateAsync.mockRejectedValueOnce({ message: "block failed" });
    const accepted = render(<DirectConversationPanel conversationId="c1" />);
    await userEvent.click(screen.getByRole("button", { name: "拉黑" }));
    expect(mocks.toastError).toHaveBeenCalledWith("block failed");

    actionSet.recall.mutateAsync.mockRejectedValueOnce({ message: "recall failed" });
    await userEvent.click(await screen.findByRole("button", { name: "撤回 m2" }));
    expect(mocks.toastError).toHaveBeenCalledWith("recall failed");
    expect(mocks.toastSuccess).not.toHaveBeenCalledWith("消息已撤回");
    accepted.unmount();
  });
});


afterEach(() => clearAuthSession());
test("私聊页共享忙碌禁用拉黑，结果不明时提供只读核实", async () => {
  blockSet.isPending = true;
  const view = render(<DirectConversationPanel conversationId="c1" />);
  expect(screen.getByRole("button", { name: "拉黑" })).toBeDisabled();
  blockSet.isPending = false;
  blockSet.needsReconciliation = true;
  view.rerender(<DirectConversationPanel conversationId="c1" />);
  await userEvent.click(screen.getByRole("button", { name: "刷新核实" }));
  expect(blockSet.reconcile.mutateAsync).toHaveBeenCalledOnce();
  expect(blockSet.block.mutateAsync).not.toHaveBeenCalled();
  expect(mocks.confirm).not.toHaveBeenCalled();
});
test("私聊缓存重置后只保留目标ID用于核实", async () => {
  const view = render(<DirectConversationPanel conversationId="c1" />);
  blockSet.needsReconciliation = true;
  mocks.conversationQuery.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
  view.rerender(<DirectConversationPanel conversationId="c1" />);
  expect(mocks.blockActions).toHaveBeenLastCalledWith("u2");
  await userEvent.click(screen.getByRole("button", { name: "刷新核实" }));
  expect(blockSet.reconcile.mutateAsync).toHaveBeenCalledOnce();
});
test.each(["account", "conversation"])("私聊旧拉黑确认在%s变化后不能提交", async (change) => {
  let resolve!: (value: boolean) => void;
  mocks.confirm.mockImplementation(() => new Promise<boolean>((done) => { resolve = done; }));
  const view = render(<DirectConversationPanel conversationId="c1" />);
  await userEvent.click(screen.getByRole("button", { name: "拉黑" }));
  if (change === "account") act(() => setAuthSession({ ...actor, id: "new-user" }, "new-token"));
  else {
    setConversation({ id: "c2", otherUser: { ...baseConversation.otherUser, id: "u3" } });
    view.rerender(<DirectConversationPanel conversationId="c2" />);
  }
  await act(async () => resolve(true));
  expect(blockSet.block.mutateAsync).not.toHaveBeenCalled();
});

test("详情和历史刷新临时失败保留气泡，重试失败项，失权后仍隐藏旧正文", async () => {
  const history = { ...mocks.history(), isError: true, refetch: vi.fn(), error: new TypeError("offline") };
  const detail = { ...mocks.conversationQuery(), isError: true, error: new TypeError("offline") };
  mocks.history.mockReturnValue(history);
  mocks.conversationQuery.mockReturnValue(detail);
  const view = render(<DirectConversationPanel conversationId="c1" />);
  expect(screen.getByText("收到的消息")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "更新失败，重试" }));
  expect(history.refetch).toHaveBeenCalledOnce();
  expect(detail.refetch).toHaveBeenCalledOnce();
  expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
  for (const error of [{ code: 40300 }, new TypeError("offline")]) {
    mocks.history.mockReturnValue({ ...history, error });
    view.rerender(<DirectConversationPanel conversationId="c1" />);
    expect(screen.queryByText("收到的消息")).toBeNull();
    expect(screen.queryByText("测试发送")).toBeNull();
  }
});

test("未读数轮询不抢滚动，请求不当作已接受会话标读", async () => {
  setConversation({ status: "PENDING", requestDirection: "INCOMING", canSend: false });
  const view = render(<DirectConversationPanel conversationId="c1" />);
  const log = measureLog();
  await act(async () => { await new Promise(requestAnimationFrame); });
  expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
  mocks.virtualScrollToEnd.mockClear();
  mocks.virtualScrollToOffset.mockClear();
  log.scrollTop = 80;
  setConversation({ unreadCount: 12 });
  view.rerender(<DirectConversationPanel conversationId="c1" />);
  expect(log.scrollTop).toBe(80);
  expect(mocks.virtualScrollToEnd).not.toHaveBeenCalled();
  expect(mocks.virtualScrollToOffset).not.toHaveBeenCalled();
});

test("增量短暂失败只重试同步，增量失权立即隐藏历史", async () => {
  const history = { ...mocks.history(), updatesError: true, retrySync: vi.fn() };
  mocks.history.mockReturnValue(history);
  const view = render(<DirectConversationPanel conversationId="c1" />);
  expect(screen.getByText("收到的消息")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "更新失败，重试" }));
  expect(history.retrySync).toHaveBeenCalledOnce();
  mocks.history.mockReturnValue({ ...history, syncErrors: [{ status: 404 }] });
  view.rerender(<DirectConversationPanel conversationId="c1" />);
  expect(screen.queryByText("收到的消息")).toBeNull();
});

test("首条未读使用服务端锚点，后续轮询不抢滚动，主动返回仍定位进入时那条", async () => {
  setConversation({ firstUnreadMessageId: "m1" });
  const view = render(<DirectConversationPanel conversationId="c1" />);
  expect(mocks.virtualScrollToIndex).toHaveBeenCalledWith(1, { align: "start", behavior: "auto" });
  expect(mocks.virtualScrollToEnd).not.toHaveBeenCalled();
  const log = measureLog(100);
  setConversation({ firstUnreadMessageId: "m2", unreadCount: 2 });
  view.rerender(<DirectConversationPanel conversationId="c1" />);
  await painted();
  expect(actionSet.markRead.mutate).not.toHaveBeenCalled();
  expect(log.scrollTop).toBe(100);
  expect(mocks.virtualScrollToIndex).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "回到首条未读" }));
  expect(mocks.virtualScrollToIndex).toHaveBeenCalledTimes(2);
  expect(mocks.virtualScrollToIndex).toHaveBeenLastCalledWith(1, { align: "start", behavior: "auto" });
});
