import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { mockPathname, mockUseAuth, mockConversations } = vi.hoisted(() => ({
  mockPathname: vi.fn(),
  mockUseAuth: vi.fn(),
  mockConversations: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => mockUseAuth() }));
vi.mock("@/api/hooks/use-direct-conversations", () => ({
  useDirectConversations: (...args: unknown[]) => mockConversations(...args),
}));

import { MessageCenterTabs } from "@/components/message/message-center-tabs";
import { UnreadCountsProvider } from "@/components/layout/unread-counts-context";
import { DirectConversationList } from "@/components/message/direct-conversation-list";
import { DirectMessagesFrame } from "@/components/message/direct-messages-frame";
import { ConversationLoading } from "@/components/message/conversation-loading";

beforeEach(() => {
  vi.clearAllMocks();
  mockPathname.mockReturnValue("/messages");
  mockUseAuth.mockReturnValue({ user: { id: "u1" } });
});

afterEach(() => cleanup());

function query(overrides: Record<string, unknown> = {}) {
  return {
    data: { pages: [{ data: [], meta: { cursor: null, hasMore: false } }] },
    isLoading: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
    ...overrides,
  };
}

describe("MessageCenterTabs", () => {
  test("展示私聊与通知各自徽标并标记当前页签", () => {
    render(
      <UnreadCountsProvider notificationCount={4} directMessageCount={3}>
        <MessageCenterTabs />
      </UnreadCountsProvider>,
    );
    expect(screen.getByRole("link", { name: "私聊 3 条未读" })).toHaveAttribute("href", "/messages");
    expect(screen.getByRole("link", { name: "通知 4 条未读" })).toHaveAttribute("href", "/notifications");
    expect(screen.getByRole("link", { name: "私聊 3 条未读" })).toHaveClass("border-brand-strong");
  });

  test("通知页签激活且 99 以上显示 99+", () => {
    mockPathname.mockReturnValue("/notifications");
    render(
      <UnreadCountsProvider notificationCount={120} directMessageCount={0}>
        <MessageCenterTabs />
      </UnreadCountsProvider>,
    );
    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "通知 99+ 条未读" })).toHaveClass("border-brand-strong");
  });
});

describe("DirectConversationList", () => {
  test("合并普通会话与收到的请求，并渲染方向、未读徽标和加载更多", async () => {
    const fetchNextPage = vi.fn();
    mockConversations.mockImplementation((view: string) => view === "INBOX" ? query({
      data: { pages: [{ data: [{
        id: "c1",
        status: "PENDING",
        requestDirection: "OUTGOING",
        otherUser: { id: "u2", username: "用户二", avatar: null, isDeactivated: false },
        lastMessage: {
          id: "m1",
          senderId: "u1",
          contentPreview: null,
          hasImage: true,
          isRecalled: false,
          createdAt: "2026-08-06T20:00:00Z",
        },
        unreadCount: 105,
        archivedAt: null,
        lastMessageAt: "2026-08-06T20:00:00Z",
        createdAt: "2026-08-06T19:00:00Z",
        canSend: false,
        canAccept: false,
        canDecline: false,
        isBlocked: false,
      }], meta: { cursor: "c1", hasMore: true } }] },
      hasNextPage: true,
      fetchNextPage,
    }) : view === "REQUESTS" ? query({
      data: { pages: [{ data: [{
        id: "c2",
        status: "PENDING",
        requestDirection: "INCOMING",
        otherUser: { id: "u3", username: "请求用户", avatar: null, isDeactivated: false },
        lastMessage: {
          id: "m2",
          senderId: "u3",
          contentPreview: "你好，可以聊聊吗？",
          hasImage: false,
          isRecalled: false,
          createdAt: "2026-08-07T20:00:00Z",
        },
        unreadCount: 0,
        archivedAt: null,
        lastMessageAt: "2026-08-07T20:00:00Z",
        createdAt: "2026-08-07T20:00:00Z",
        canSend: false,
        canAccept: true,
        canDecline: true,
        isBlocked: false,
      }], meta: { cursor: null, hasMore: false } }] },
    }) : query());
    render(<DirectConversationList selectedId="c1" />);
    expect(mockConversations).toHaveBeenCalledWith("INBOX", "u1", { poll: true });
    expect(mockConversations).toHaveBeenCalledWith("REQUESTS", "u1", { poll: true });
    expect(mockConversations).toHaveBeenCalledWith("ARCHIVED", "u1", { poll: false });
    expect(screen.getByRole("link", { name: /用户二/ })).toHaveAttribute("href", "/messages/c1");
    expect(screen.getByRole("link", { name: /用户二/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /请求用户/ })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: /请求用户/ })).toHaveAttribute("href", "/messages/c2");
    expect(screen.getByText(/等待接受/)).toHaveTextContent("[图片]");
    expect(screen.getByText(/消息请求/)).toHaveTextContent("你好，可以聊聊吗？");
    expect(screen.getByText("99+")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "加载更多" }));
    expect(fetchNextPage).toHaveBeenCalled();
  });

  test("没有归档时隐藏文件夹，有归档时在顶部显示并可进入新列表", async () => {
    mockConversations.mockImplementation((view: string) => view === "ARCHIVED" ? query({
      data: { pages: [{ data: [{
        id: "archived-1",
        status: "ACCEPTED",
        requestDirection: "NONE",
        otherUser: { id: "u4", username: "归档用户", avatar: null, isDeactivated: false },
        lastMessage: null,
        unreadCount: 0,
        archivedAt: "2026-08-07T20:00:00Z",
        lastMessageAt: "2026-08-07T20:00:00Z",
        createdAt: "2026-08-07T19:00:00Z",
        canSend: true,
        canAccept: false,
        canDecline: false,
        isBlocked: false,
      }], meta: { cursor: null, hasMore: false } }] },
    }) : query());
    render(<DirectConversationList />);
    expect(screen.getByRole("button", { name: /已归档/ })).toHaveTextContent("1 个会话");
    expect(screen.queryByRole("link", { name: /归档用户/ })).not.toBeInTheDocument();

    const user = userEvent.setup();
    const folder = screen.getByRole("button", { name: /已归档/ });
    folder.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "返回聊天列表" })).toHaveFocus();
    expect(screen.getByRole("link", { name: /归档用户/ })).toHaveAttribute(
      "href",
      "/messages/archived-1",
    );
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: /已归档/ })).toHaveFocus();
    expect(screen.queryByRole("link", { name: /归档用户/ })).not.toBeInTheDocument();
  });

  test("兼容旧响应时隐藏会话预览中的邀请 token", () => {
    mockConversations.mockImplementation((view: string) => view === "INBOX" ? query({
      data: { pages: [{ data: [{
        id: "invite-preview",
        status: "ACCEPTED",
        requestDirection: "NONE",
        otherUser: { id: "u5", username: "邀请用户", avatar: null, isDeactivated: false },
        lastMessage: {
          id: "m5",
          senderId: "u5",
          contentPreview: "请用 [入口](/join/AbCdEfGh_123-XYZ)",
          hasImage: false,
          isRecalled: false,
          createdAt: "2026-08-07T20:00:00Z",
        },
        unreadCount: 0,
        archivedAt: null,
        lastMessageAt: "2026-08-07T20:00:00Z",
        createdAt: "2026-08-07T19:00:00Z",
        canSend: true,
        canAccept: false,
        canDecline: false,
        isBlocked: false,
      }], meta: { cursor: null, hasMore: false } }] },
    }) : query());

    render(<DirectConversationList />);
    expect(screen.getByText("请用 邀请传送门")).toBeInTheDocument();
    expect(screen.queryByText(/AbCdEfGh/u)).not.toBeInTheDocument();
  });

  test("没有归档会话时不显示归档文件夹", () => {
    mockConversations.mockReturnValue(query());
    render(<DirectConversationList />);
    expect(screen.getByText("暂无私聊")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /已归档/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "请求" })).not.toBeInTheDocument();
  });

  test.each([true, false])("归档首次失败可单独重试，保留主列表和内容区（已有聊天 %s）", async (hasChats) => {
    const retryArchived = vi.fn();
    const retryMain = vi.fn();
    const chat = { id: "c1", otherUser: { id: "u2", username: "林间灯" }, unreadCount: 0 };
    let folder = query({ data: undefined, isError: true, refetch: retryArchived });
    mockConversations.mockImplementation((view: string) => view === "ARCHIVED" ? folder : query({
      data: { pages: [{ data: hasChats && view === "INBOX" ? [chat] : [] }] },
      refetch: retryMain,
    }));
    const page = <DirectConversationList overview={hasChats}>私聊正文</DirectConversationList>;
    const rendered = render(page);
    expect(screen.getByText("私聊正文")).toBeVisible();
    expect(screen.queryByText("暂无私聊")).not.toBeInTheDocument();
    if (hasChats) expect(screen.getByRole("link", { name: /林间灯/ })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "重试加载已归档私聊" }));
    expect(retryArchived).toHaveBeenCalledOnce();
    expect(retryMain).not.toHaveBeenCalled();
    folder = query({ data: { pages: [{ data: [{ id: "archived" }] }] } });
    rendered.rerender(<DirectConversationList overview={hasChats}>私聊正文</DirectConversationList>);
    expect(screen.getByRole("button", { name: /^已归档/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: "重试加载已归档私聊" })).not.toBeInTheDocument();
    if (hasChats) expect(screen.getByRole("link", { name: /林间灯/ })).toBeVisible();
  });

  test("错误态可重试，加载态不展示空文案", async () => {
    const refetch = vi.fn();
    mockConversations.mockImplementation((view: string) => view === "INBOX"
      ? query({ isError: true, refetch })
      : query());
    const rendered = render(<DirectConversationList />);
    await userEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalled();
    rendered.unmount();

    mockConversations.mockReturnValue(query({ isLoading: true }));
    render(<DirectConversationList />);
    expect(screen.queryByText("暂无私聊")).not.toBeInTheDocument();
  });
});

describe("DirectMessagesFrame", () => {
  test("只有私聊首页合并空面板，新会话入口仍能直接写消息", () => {
    mockConversations.mockReturnValue(query());
    const view = render(<DirectMessagesFrame>选择一条私聊</DirectMessagesFrame>);
    expect(screen.getByText("暂无私聊")).toBeVisible();
    expect(screen.getByText("在对方主页点击「私聊」即可开始对话")).toBeVisible();
    expect(screen.queryByText("选择一条私聊")).not.toBeInTheDocument();
    const list = screen.getByRole("complementary", { name: "私聊列表" });
    mockPathname.mockReturnValue("/messages/new/u2");
    view.rerender(<DirectMessagesFrame>给对方发消息</DirectMessagesFrame>);
    expect(screen.getByRole("complementary", { name: "私聊列表" })).toBe(list);
    expect(screen.getByText("给对方发消息")).toBeVisible();
    expect(screen.queryByText(/在对方主页点击/)).not.toBeInTheDocument();
  });

  test("主列表为空时等待归档，归档失败时只重试失败项", async () => {
    const refetch = vi.fn();
    const retryInbox = vi.fn();
    let folder = query({ isLoading: true });
    mockConversations.mockImplementation((view: string) => view === "ARCHIVED" ? folder : query({ refetch: retryInbox }));
    const view = render(<DirectMessagesFrame>选择一条私聊</DirectMessagesFrame>);
    expect(screen.getByRole("status", { name: "正在加载会话" })).toBeVisible();
    expect(screen.queryByText("暂无私聊")).not.toBeInTheDocument();
    folder = query({ isError: true, refetch });
    view.rerender(<DirectMessagesFrame>选择一条私聊</DirectMessagesFrame>);
    await userEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(retryInbox).not.toHaveBeenCalled();
    expect(screen.queryByText("选择一条私聊")).not.toBeInTheDocument();
    folder = query({ data: { pages: [{ data: [{ id: "archived" }] }] } });
    view.rerender(<DirectMessagesFrame>选择一条私聊</DirectMessagesFrame>);
    expect(screen.getByRole("button", { name: /已归档/ })).toBeVisible();
    expect(screen.getByText("选择一条私聊")).toBeVisible();
  });

  test("切换会话只替换内容区，不卸载列表或额外插入整页骨架", () => {
    mockConversations.mockReturnValue(query());
    const view = render(<DirectMessagesFrame>会话正文</DirectMessagesFrame>);
    const list = screen.getByRole("complementary", { name: "私聊列表" });
    mockPathname.mockReturnValue("/messages/c2");
    view.rerender(<DirectMessagesFrame><ConversationLoading /></DirectMessagesFrame>);
    expect(screen.getByRole("complementary", { name: "私聊列表" })).toBe(list);
    expect(screen.getByRole("region", { name: "私聊" })).toContainElement(
      screen.getByRole("status", { name: "正在加载会话" }),
    );
    expect(screen.queryByText("会话正文")).toBeNull();
    expect(view.container.querySelectorAll('[data-slot="page-shell"]')).toHaveLength(1);
  });

  test("从会话路径提取选中 ID 并展示子页面", () => {
    mockPathname.mockReturnValue("/messages/c1");
    mockConversations.mockReturnValue(query());
    const { container } = render(
      <DirectMessagesFrame><div>会话内容</div></DirectMessagesFrame>,
    );
    expect(screen.getByRole("heading", { name: "消息", level: 1 })).toBeVisible();
    expect(screen.getByRole("link", { name: "私聊" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "私聊" })).toContainElement(screen.getByText("会话内容"));
    expect(screen.getByText("会话内容")).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass(
      "h-screen",
      "min-h-0",
      "overflow-hidden",
    );
    expect(screen.getByText("会话内容").parentElement).toHaveClass("min-h-0", "flex-1");
  });
});

test("请求仍在加载时保留普通会话，失败只重试对应分页，失权后隐藏旧会话", async () => {
  const data = { pages: [{ data: [{ id: "c1", otherUser: { id: "u2", username: "晚风" }, unreadCount: 0 }] }] };
  const next = vi.fn();
  const retry = vi.fn();
  let inbox = query({ data });
  mockConversations.mockImplementation((view: string) => view === "INBOX"
    ? inbox : query({ isLoading: view === "REQUESTS" }));
  const view = render(<DirectConversationList overview />);
  const row = screen.getByRole("link", { name: /晚风/ });
  inbox = query({ data, isError: true, hasNextPage: true, isFetchNextPageError: true, fetchNextPage: next, refetch: retry });
  view.rerender(<DirectConversationList overview />);
  expect(row).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /更新失败/ }));
  expect(next).toHaveBeenCalledOnce();
  expect(retry).not.toHaveBeenCalled();
  for (const error of [{ status: 403 }, new TypeError("offline")]) {
    inbox = query({ data, isError: true, error });
    view.rerender(<DirectConversationList overview />);
    expect(screen.queryByText("晚风")).toBeNull();
  }
});
