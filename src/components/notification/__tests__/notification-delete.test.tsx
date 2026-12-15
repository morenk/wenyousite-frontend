import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationItem as NotificationData } from "@/api/hooks/use-notifications";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { NotificationItem } from "../notification-item";

const actions = vi.hoisted(() => ({
  markRead: { mutateAsync: vi.fn() },
  remove: { mutateAsync: vi.fn() },
}));
vi.mock("@/api/hooks/use-notification-actions", () => ({ useNotificationActions: () => actions }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "reader" } }) }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

const notice: NotificationData = {
  id: "message", type: "system", isRead: false, createdAt: "2026-12-10T09:00:00Z",
  content: "一\n二\n三\n四\n五", payload: { schemaVersion: 1, title: "读书会" },
  target: { state: "ACTIVE", kind: "thread", threadId: "t1", postId: null, userId: null },
  postId: null, threadId: null, fromUserId: null, post: null, thread: null, fromUser: null,
};

describe("站内信与删除确认互斥", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it.each([true, false])("确认及请求期间不能打开长文目标或触发已读，有目标 %s", async linked => {
    const user = userEvent.setup();
    let finish!: () => void;
    const request = new Promise<void>(resolve => { finish = resolve; });
    actions.remove.mutateAsync.mockReturnValueOnce(request);
    const data: NotificationData = linked ? notice : {
      ...notice, target: { ...notice.target, state: "NO_TARGET", kind: "none", threadId: null },
    };
    const { container } = render(<NotificationItem notification={data} />, { wrapper: ConfirmProvider });
    await user.click(screen.getByRole("button", { name: "展开全文" }));
    const trigger = screen.getByRole("button", { name: "删除通知" });
    const read = linked ? undefined : screen.getByRole("button", { name: "标为已读" });
    const verifyBlocked = () => {
      if (read) {
        expect(read).toBeDisabled();
        fireEvent.click(read);
      } else {
        expect(container.querySelector("a[href]")).toBeNull();
        fireEvent.click(screen.getByText("查看主题帖"));
      }
      expect(actions.markRead.mutateAsync).not.toHaveBeenCalled();
    };
    await user.click(trigger);
    verifyBlocked();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    if (read) expect(read).toBeEnabled();
    else expect(screen.getByRole("link")).toHaveAttribute("href", "/threads/t1");
    expect(screen.getByRole("button", { name: "收起全文" })).toBeVisible();
    expect(actions.remove.mutateAsync).not.toHaveBeenCalled();
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "删除" }));
    verifyBlocked();
    fireEvent.click(trigger);
    expect(actions.remove.mutateAsync).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await request; });
  });

  it("连续打开同一条未读通知只发一次已读请求", async () => {
    let finish!: () => void;
    const request = new Promise<void>(resolve => { finish = resolve; });
    actions.markRead.mutateAsync.mockReturnValueOnce(request);
    render(<NotificationItem notification={notice} />, { wrapper: ConfirmProvider });
    const link = screen.getByRole("link");
    fireEvent.click(link);
    fireEvent.click(link);
    await act(async () => { finish(); await request; });
    expect(actions.markRead.mutateAsync).toHaveBeenCalledTimes(1);
  });
});
