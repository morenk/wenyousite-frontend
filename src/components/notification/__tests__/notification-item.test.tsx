/** NotificationItem 组件测试：类型图标/未读高亮/跳转/标记已读/删除 */

import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { mockUseNotificationActions, auth } = vi.hoisted(() => ({
  auth: { user: { id: "u1" } },
  mockUseNotificationActions: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));

vi.mock("@/api/hooks/use-notification-actions", () => ({
  useNotificationActions: () => mockUseNotificationActions(),
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual("@tanstack/react-query");
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
  };
});

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { toast } from "sonner";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { NotificationItem } from "@/components/notification/notification-item";
import type { NotificationItem as NotificationItemData } from "@/api/hooks/use-notifications";

function renderWithQC(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={qc}><ConfirmProvider>{children}</ConfirmProvider></QueryClientProvider>
    ),
  });
}

function baseNotification(
  overrides: Partial<NotificationItemData> = {},
): NotificationItemData {
  return {
    id: "n1",
    type: "reply",
    content: "morenk 回复了：内容",
    payload: null,
    target: { kind: "post", state: "ACTIVE", threadId: "t1", postId: "p1", userId: null },
    postId: "p1",
    threadId: "t1",
    fromUserId: "u2",
    isRead: false,
    createdAt: "2026-01-01T00:00:00Z",
    post: { id: "p1", floorNumber: 1, parentPostId: null },
    thread: { id: "t1", title: "测试帖" },
    fromUser: { id: "u2", username: "morenk", avatar: null, level: 1 },
    ...overrides,
  };
}

describe("NotificationItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.user.id = "u1";
    mockUseNotificationActions.mockReturnValue({
      markRead: { mutate: vi.fn(), isPending: false, mutateAsync: vi.fn().mockResolvedValue(undefined) },
      remove: { mutate: vi.fn(), isPending: false, mutateAsync: vi.fn().mockResolvedValue(undefined) },
      markAllRead: { mutate: vi.fn(), isPending: false },
    });
  });

  afterEach(() => cleanup());

  test("字体正文通知摘要使用默认字体并保留源载体", () => {
    const content = '<span data-wenyou-font-v1="great-vibes">**ABC 通知**</span>';
    const notification = baseNotification({ content });
    const { container } = renderWithQC(<NotificationItem notification={notification} />);
    expect(screen.getByText("ABC 通知")).toBeInTheDocument();
    expect(container.querySelector("[data-wenyou-font-v1], [style*='font-family']")).toBeNull();
    expect(notification.content).toBe(content);
  });

  test("渲染文案与时间，未读时有跳转链接", () => {
    renderWithQC(<NotificationItem notification={baseNotification()} />);
    expect(screen.getByText("morenk 回复了：内容")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/threads/t1?post=p1");
  });

  test("楼层通知仅在关联主题与有效目标一致时展示来源", () => {
    const item = baseNotification();
    const view = renderWithQC(<NotificationItem notification={item} />);
    expect(screen.getByRole("link")).toHaveTextContent("测试帖");
    view.rerender(<NotificationItem notification={{
      ...item, payload: { schemaVersion: 1, actorName: "阿月", action: "mention", subthreadTitle: "序章" },
    }} />);
    expect(screen.getByRole("link")).toHaveTextContent("在「序章」提到了你");
    expect(screen.queryByText(/测试帖/)).not.toBeInTheDocument();
    view.rerender(<NotificationItem notification={{ ...item, content: "阿月在测试帖发布了回复" }} />);
    expect(screen.getByRole("link").textContent?.match(/测试帖/g)).toHaveLength(1);
    view.rerender(<NotificationItem notification={{ ...item, thread: { id: "other", title: "其他主题" } }} />);
    expect(screen.queryByText(/其他主题/)).not.toBeInTheDocument();
    view.rerender(<NotificationItem notification={{
      ...item, target: { ...item.target, state: "CONTENT_DELETED" },
    }} />);
    expect(screen.queryByText(/测试帖/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  test("结构化 reply 保持中性动作并忽略回复目标字段", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          content: "旧版完整文案",
          payload: {
            schemaVersion: 1,
            action: "reply",
            actorName: "新用户名",
            replyTargetUserId: "target-user",
            replyTargetName: "阿忠",
            preview: "结构化预览",
          },
        })}
      />,
    );
    expect(screen.getByText("新用户名")).toBeInTheDocument();
    expect(screen.getByText("回复了")).toBeInTheDocument();
    expect(screen.getByText(/结构化预览/)).toBeInTheDocument();
    expect(screen.queryByText("阿忠")).not.toBeInTheDocument();
    expect(screen.queryByText("旧版完整文案")).not.toBeInTheDocument();
  });

  test("RP 通知继续以账号为主，角色名仅作辅助且定位仍按发言 ID", () => {
    renderWithQC(<NotificationItem notification={baseNotification({
      payload: {
        schemaVersion: 1, action: "reply", actorName: "小明", preview: "回复内容",
        rpIdentity: { id: "rp1", nickname: "白鸦", avatar: null },
      },
    })} />);
    expect(screen.getByText("小明")).toHaveClass("font-medium");
    expect(screen.getByText("以「白鸦」")).toHaveClass("text-muted-foreground");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/threads/t1?post=p1");
  });

  test("结构化 new_reply 显示楼中楼订阅更新文案", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          type: "new_post",
          content: "旧版完整文案",
          payload: {
            schemaVersion: 1,
            action: "new_reply",
            actorName: "楼主",
            preview: "新的楼中楼内容",
          },
        })}
      />,
    );

    expect(screen.getByText("楼主")).toBeInTheDocument();
    expect(screen.getByText("发布了楼中楼回复")).toBeInTheDocument();
    expect(screen.getByText(/新的楼中楼内容/)).toBeInTheDocument();
    expect(screen.queryByText("旧版完整文案")).not.toBeInTheDocument();
  });

  test("楼中楼通知直接进入独立阅读页", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          postId: "r1",
          target: { kind: "post", state: "ACTIVE", threadId: "t1", postId: "r1", userId: null },
          post: { id: "r1", floorNumber: null, parentPostId: "p1" },
        })}
      />,
    );
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/threads/t1/posts/p1/replies?post=r1",
    );
  });

  test("动态主评论通知携带评论定位参数", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          postId: null,
          threadId: null,
          momentId: "moment-1",
          momentCommentId: "comment-root",
          target: {
            kind: "moment",
            state: "ACTIVE",
            threadId: null,
            postId: null,
            momentId: "moment-1",
            momentCommentId: "comment-root",
            userId: null,
          },
          post: null,
          thread: null,
          moment: { id: "moment-1", title: "测试动态" },
          momentComment: { id: "comment-root", parentCommentId: null },
        })}
      />,
    );

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/moments/moment-1?comment=comment-root#moment-comment-comment-root",
    );
  });

  test("动态楼中楼通知同时携带主评论与具体回复定位参数", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          postId: null,
          threadId: null,
          momentId: "moment-1",
          momentCommentId: "reply-108",
          target: {
            kind: "moment",
            state: "ACTIVE",
            threadId: null,
            postId: null,
            momentId: "moment-1",
            momentCommentId: "reply-108",
            userId: null,
          },
          post: null,
          thread: null,
          moment: { id: "moment-1", title: "测试动态" },
          momentComment: { id: "reply-108", parentCommentId: "comment-root" },
        })}
      />,
    );

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/moments/moment-1?comment=comment-root&reply=reply-108#moment-comment-reply-108",
    );
  });

  test("动态评论已删除时不再提供失效的定位链接", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          postId: null,
          threadId: null,
          momentId: null,
          momentCommentId: null,
          target: {
            kind: "none",
            state: "CONTENT_DELETED",
            threadId: null,
            postId: null,
            momentId: null,
            momentCommentId: null,
            userId: null,
          },
          post: null,
          thread: null,
          moment: { id: "moment-1", title: "测试动态" },
          momentComment: {
            id: "comment-deleted",
            parentCommentId: null,
            deletedAt: "2026-01-02T00:00:00Z",
          },
        })}
      />,
    );

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("该评论已删除")).toBeInTheDocument();
  });

  test("未读点击触发标记已读", async () => {
    const user = userEvent.setup();
    const markReadMutate = vi.fn();
    mockUseNotificationActions.mockReturnValue({
      markRead: { mutate: markReadMutate, isPending: false, mutateAsync: markReadMutate },
      remove: { mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() },
      markAllRead: { mutate: vi.fn(), isPending: false },
    });

    renderWithQC(<NotificationItem notification={baseNotification()} />);
    await user.click(screen.getByRole("link"));

    expect(markReadMutate).toHaveBeenCalledWith("n1");
  });

  test("已读不触发标记已读", async () => {
    const user = userEvent.setup();
    const markReadMutate = vi.fn();
    mockUseNotificationActions.mockReturnValue({
      markRead: { mutate: markReadMutate, isPending: false, mutateAsync: markReadMutate },
      remove: { mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() },
      markAllRead: { mutate: vi.fn(), isPending: false },
    });

    renderWithQC(<NotificationItem notification={baseNotification({ isRead: true })} />);
    await user.click(screen.getByRole("link"));

    expect(markReadMutate).not.toHaveBeenCalled();
  });

  test("历史图片通知不展示 Milkdown 的 1.00 alt", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          content: "morenk 回复了：1.00",
          payload: { schemaVersion: 1, action: "reply", preview: "1.00" },
        })}
      />,
    );
    expect(screen.queryByText(/1\.00/)).not.toBeInTheDocument();
    expect(screen.getByText("morenk 回复了：")).toBeInTheDocument();
  });

  test("历史图文通知移除图片 Markdown 但保留正文", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          content: "morenk 回复了：![1.00]()\n\n玛～利～亚～",
          payload: { schemaVersion: 1, action: "reply", preview: "![1.00]()\n\n玛～利～亚～" },
        })}
      />,
    );
    expect(screen.queryByText(/1\.00/)).not.toBeInTheDocument();
    expect(screen.getByText(/玛～利～亚～/)).toBeInTheDocument();
  });

  test("组合代码通知保留字面反斜杠和图片语法", () => {
    const preview = "*`a\\*b ![图](https://example.com/a.png)`*";
    renderWithQC(<NotificationItem notification={baseNotification({
      content: `morenk 回复了：${preview}`,
      payload: { schemaVersion: 1, action: "reply", preview },
    })} />);
    expect(screen.getByText("morenk 回复了：a\\*b ![图](https://example.com/a.png)")).toBeInTheDocument();
  });

  test("Milkdown 转义残留的反斜杠在通知文案中被还原为标点", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          content: "玛利亚666 回复了：\\>",
          payload: { schemaVersion: 1, action: "reply", preview: "\\>" },
        })}
      />,
    );
    expect(screen.getByText("玛利亚666 回复了：>")).toBeInTheDocument();
    expect(screen.queryByText(/\\>/)).not.toBeInTheDocument();
  });

  test("Milkdown 转义残留的反斜杠在标签类文案中被清除", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          content: "morenk 回复了：\\<div>代码\\</div>",
          payload: { schemaVersion: 1, action: "reply", preview: "\\<div>代码\\</div>" },
        })}
      />,
    );
    expect(screen.getByText("morenk 回复了：<div>代码</div>")).toBeInTheDocument();
    expect(screen.queryByText(/\\</)).not.toBeInTheDocument();
  });

  test("Milkdown 硬换行反斜杠在通知文案中被清除", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          content: "玛利亚666 回复了：<看看呢>\\\n>看看呢<",
          payload: null,
        })}
      />,
    );
    expect(screen.getByText(/玛利亚666 回复了：<看看呢>/)).toBeInTheDocument();
    expect(screen.queryByText(/看看呢>\\/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\\/)).not.toBeInTheDocument();
  });

  test("follow 类型无 threadId 时跳转用户主页", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          type: "follow",
          target: { kind: "user", state: "ACTIVE", threadId: null, postId: null, userId: "u2" },
          threadId: null,
          postId: null,
          content: "morenk 关注了你",
        })}
      />,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/users/u2");
  });

  test("system 通知无可点目标", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          type: "system",
          target: { kind: "none", state: "NO_TARGET", threadId: null, postId: null, userId: null },
          threadId: null,
          postId: null,
          fromUserId: null,
          fromUser: null,
          content: "欢迎使用温油站",
        })}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  test("主题帖已删除时不渲染跳转链接，展示已删除提示", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          target: { kind: "none", state: "CONTENT_DELETED", threadId: null, postId: null, userId: null },
          threadId: null,
          postId: null,
          isRead: false,
          thread: { id: "t1", title: "测试帖", deletedAt: "2026-01-02T00:00:00Z" },
        })}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("该内容已删除")).toBeInTheDocument();
  });

  test("父级被管理员隐藏时即使回复关联仍存活也不渲染链接", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          target: { kind: "none", state: "CONTENT_DELETED", threadId: null, postId: null, userId: null },
          threadId: null,
          postId: null,
          isRead: true,
          post: { id: "p1", floorNumber: null, parentPostId: "root-hidden" },
        })}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("该内容已删除")).toBeInTheDocument();
  });

  test("关注来源用户已注销时不渲染跳转链接，展示注销提示", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          type: "follow",
          target: { kind: "none", state: "USER_DEACTIVATED", threadId: null, postId: null, userId: null },
          threadId: null,
          postId: null,
          fromUserId: null,
          isRead: true,
          content: "morenk 关注了你",
          fromUser: { id: "u2", username: "morenk", avatar: null, level: 1, deletedAt: "2026-01-02T00:00:00Z" },
        })}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("该用户已注销")).toBeInTheDocument();
  });

  test("点击已删除历史只提示且不会重复标记已读", async () => {
    const user = userEvent.setup();
    const markReadMutate = vi.fn();
    mockUseNotificationActions.mockReturnValue({
      markRead: { mutate: markReadMutate, isPending: false, mutateAsync: markReadMutate },
      remove: { mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() },
      markAllRead: { mutate: vi.fn(), isPending: false },
    });

    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          target: { kind: "none", state: "CONTENT_DELETED", threadId: null, postId: null, userId: null },
          threadId: null,
          postId: null,
          isRead: false,
          thread: { id: "t1", title: "测试帖", deletedAt: "2026-01-02T00:00:00Z" },
        })}
      />,
    );
    await user.click(screen.getByText("该内容已删除"));

    expect(markReadMutate).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith("该内容已删除");
  });

  test("有操作者时显示头像（无头像则首字符占位）", () => {
    renderWithQC(<NotificationItem notification={baseNotification()} />);
    expect(screen.getByTestId("user-avatar-placeholder").textContent).toBe("M");
    expect(screen.getByRole("img", { name: "morenk头像" })).toHaveAttribute(
      "data-avatar-fallback",
      "first-readable-character",
    );
  });

  test("操作者有头像时渲染接口返回的母版", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          fromUser: { id: "u2", username: "morenk", avatar: "https://example.com/uploads/a.png", level: 1 },
        })}
      />,
    );
    expect(screen.getByRole("img")).toHaveAttribute(
      "src",
      "https://example.com/uploads/a.png",
    );
    expect(screen.queryByTestId("user-avatar-placeholder")).not.toBeInTheDocument();
  });

  test("系统通知（无操作者）保留类型图标", () => {
    renderWithQC(
      <NotificationItem
        notification={baseNotification({
          type: "system",
          target: { kind: "none", state: "NO_TARGET", threadId: null, postId: null, userId: null },
          fromUserId: null,
          fromUser: null,
          content: "欢迎使用温油站",
        })}
      />,
    );
    expect(screen.queryByTestId("user-avatar-placeholder")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  test.each(["取消", "Escape"])("%s 关闭删除确认，返回删除按钮，仍可打开原通知", async mode => {
    const user = userEvent.setup();
    const { remove, markRead } = mockUseNotificationActions();
    renderWithQC(<NotificationItem notification={baseNotification()} />);
    const button = screen.getByRole("button", { name: "删除通知" });
    button.focus();
    await user.keyboard("{Enter}");
    expect(remove.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog", { name: "删除这条通知？" })).toHaveTextContent("删除后无法恢复。");
    if (mode === "Escape") await user.keyboard("{Escape}");
    else await user.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(button).toHaveFocus());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(remove.mutateAsync).not.toHaveBeenCalled();
    expect(markRead.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText("未读")).toBeInTheDocument();

    await user.click(screen.getByRole("link"));
    expect(markRead.mutateAsync).toHaveBeenCalledWith("n1");
  });

  test("连续点删除只出现一次确认，等待期间不重复删除或打开", async () => {
    const user = userEvent.setup();
    const { remove, markRead } = mockUseNotificationActions();
    let finish!: () => void;
    const request = new Promise<void>(resolve => { finish = resolve; });
    remove.mutateAsync.mockReturnValueOnce(request);
    renderWithQC(<NotificationItem notification={baseNotification()} />);
    const button = screen.getByRole("button", { name: "删除通知" });
    expect(screen.getByRole("link")).toHaveAttribute("href");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(remove.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "删除" }));
    expect(remove.mutateAsync).toHaveBeenCalledWith("n1");
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByText("未读"));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(markRead.mutateAsync).not.toHaveBeenCalled();
    expect(remove.mutateAsync).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await request; });
  });

  test("无跳转目标的通知删除失败后提示并可重新确认", async () => {
    const user = userEvent.setup();
    const { remove } = mockUseNotificationActions();
    remove.mutateAsync.mockRejectedValueOnce({ message: "删除失败，请重试" });
    renderWithQC(<NotificationItem notification={baseNotification({
      type: "system", fromUser: null, target: { kind: "none", state: "NO_TARGET", threadId: null, postId: null, userId: null },
    })} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "删除通知" });
    await user.click(button);
    await user.click(screen.getByRole("button", { name: "删除" }));
    expect(toast.error).toHaveBeenCalledWith("删除失败，请重试");
    await waitFor(() => expect(button).toHaveFocus());
    expect(toast.success).not.toHaveBeenCalled();
    await user.click(button);
    expect(remove.mutateAsync).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "删除" }));
    expect(remove.mutateAsync).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  test.each(["切换账号", "替换通知"])("%s 后，旧确认不能删除任何通知", async mode => {
    const user = userEvent.setup();
    const { remove } = mockUseNotificationActions();
    const { rerender } = renderWithQC(<NotificationItem notification={baseNotification()} />);
    await user.click(screen.getByRole("button", { name: "删除通知" }));
    const confirm = screen.getByRole("button", { name: "删除" });
    if (mode === "切换账号") auth.user.id = "u3";
    const id = mode === "替换通知" ? "n2" : "n1";
    rerender(<NotificationItem notification={baseNotification({ id })} />);
    await user.click(confirm);
    expect(remove.mutateAsync).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "删除通知" }));
    await user.click(screen.getByRole("button", { name: "删除" }));
    expect(remove.mutateAsync).toHaveBeenCalledTimes(1);
    expect(remove.mutateAsync).toHaveBeenCalledWith(id);
  });
});
