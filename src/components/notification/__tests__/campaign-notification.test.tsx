import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NotificationItem as NotificationData } from "@/api/hooks/use-notifications";
import { NotificationItem } from "../notification-item";

const state = vi.hoisted(() => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/api/hooks/use-notification-actions", () => ({
  useNotificationActions: () => ({ markRead: state, remove: { isPending: false } }),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/hooks/use-confirmed-delete", () => ({ useConfirmedDelete: () => ({ pending: false }) }));
vi.mock("sonner", () => ({ toast: { error: state.error, info: vi.fn() } }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

function announcement(changes: Partial<NotificationData> = {}): NotificationData {
  return {
    id: "notice-one",
    type: "system",
    content: "第一行\n第二行",
    payload: { schemaVersion: 1, title: "公告标题", campaignId: "campaign-one" },
    target: { kind: "none", state: "NO_TARGET", threadId: null, postId: null, userId: null },
    postId: null, threadId: null, fromUserId: null, post: null, thread: null, fromUser: null,
    createdAt: "2026-12-10T09:00:00Z", isRead: false,
    ...changes,
  };
}

describe("后台通知在用户收件箱的呈现", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.mutateAsync.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("分别呈现标题与完整纯文本正文，保留长文本、换行和字面符号", () => {
    const title = "开服·".repeat(20);
    const content = "日".repeat(900) + "\n**活动** <b>更新</b> [原文](https://example.invalid)";
    const { container } = render(<NotificationItem notification={announcement({
      payload: { schemaVersion: 1, title: " " + title + " " }, content,
    })} />);
    expect(screen.getByText(title)).toBeVisible();
    expect(screen.getByText(/日{900}/).textContent).toBe(content);
    expect(container.querySelector("b")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("相同标题和正文只出现一次，标题为空时仅保留原正文", () => {
    const { rerender } = render(<NotificationItem notification={announcement({ content: " 公告标题 " })} />);
    expect(screen.getAllByText("公告标题")).toHaveLength(1);
    rerender(<NotificationItem notification={announcement({ content: null })} />);
    expect(screen.getByText("公告标题")).toBeVisible();
    expect(screen.queryByText("（图片内容）")).toBeNull();
    rerender(<NotificationItem notification={announcement({ payload: { schemaVersion: 1, title: " " }, content: "旧通知" })} />);
    expect(screen.getByText("旧通知")).toBeVisible();
  });

  it("不把其他通知的同名字段或错误类型展示成后台标题", () => {
    const { rerender } = render(<NotificationItem notification={announcement({ type: "tip", content: "已收到打赏" })} />);
    expect(screen.getByText("已收到打赏")).toBeVisible();
    expect(screen.queryByText("公告标题")).toBeNull();
    rerender(<NotificationItem notification={announcement({
      payload: JSON.parse('{"schemaVersion":1,"title":{"value":"错误标题"}}'), content: "仍可阅读",
    })} />);
    expect(screen.getByText("仍可阅读")).toBeVisible();
    expect(screen.queryByText("错误标题")).toBeNull();
  });

  it("无跳转的系统通知可单条标为已读，重复操作被拦截，已读后不再显示按钮", async () => {
    const { rerender } = render(<NotificationItem notification={announcement()} />);
    const read = screen.getByRole("button", { name: "标为已读" });
    fireEvent.click(read);
    fireEvent.click(read);
    expect(state.mutateAsync).toHaveBeenCalledTimes(1);
    expect(state.mutateAsync).toHaveBeenCalledWith("notice-one");
    rerender(<NotificationItem notification={announcement({ isRead: true })} />);
    expect(screen.queryByRole("button", { name: "标为已读" })).toBeNull();
  });

  it("单条已读失败保留重试入口，反馈不透出内部错误", async () => {
    state.mutateAsync.mockRejectedValueOnce(new Error("internal"));
    render(<NotificationItem notification={announcement()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "标为已读" }));
    await waitFor(() => expect(state.error).toHaveBeenCalledWith("标记已读失败，请重试"));
    await user.click(screen.getByRole("button", { name: "标为已读" }));
    expect(state.mutateAsync).toHaveBeenCalledTimes(2);
  });

  it("有目标时标题和正文共用原链接，目标失效也保留可读内容", async () => {
    const target = { kind: "thread", state: "ACTIVE", threadId: "t1", postId: null, userId: null } as const;
    const view = render(<NotificationItem notification={announcement({ target })} />);
    const link = screen.getByRole("link", { name: /公告标题/ });
    expect(link).toHaveTextContent("查看主题帖");
    expect(link).toHaveAttribute("href", "/threads/t1");
    expect(screen.queryByRole("button", { name: "标为已读" })).toBeNull();
    fireEvent.click(link);
    expect(state.mutate).toHaveBeenCalledWith("notice-one");
    view.rerender(<NotificationItem notification={announcement({ target: { ...target, state: "CONTENT_DELETED" } })} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("公告标题")).toBeVisible();
    expect(screen.getByText(/已删除/)).toBeVisible();
  });
});
