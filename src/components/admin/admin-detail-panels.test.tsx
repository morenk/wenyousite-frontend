import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminContentDetail, AdminUser } from "@/api/hooks/use-admin";
const mocks = vi.hoisted(() => ({
  detail: { data: undefined as AdminContentDetail | undefined, isLoading: false, isError: false, refetch: vi.fn() },
  sessionError: false, userError: false, userLoading: false, refetchUser: vi.fn(),
  confirm: vi.fn(),
  hide: vi.fn(), restore: vi.fn(), sanction: vi.fn(), revoke: vi.fn(),
  returnTo: "/station/content?authorId=user-1&type=post",
}));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams({ returnTo: mocks.returnTo }) }));
vi.mock("@/api/hooks/use-admin", () => ({
  useAdminContentDetail: () => mocks.detail,
  useAdminTaxonomy: () => ({ data: { categories: [{ slug: "RPG", name: "角色扮演" }], tags: [] } }),
  useAdminContentActions: () => ({ hide: { mutateAsync: mocks.hide, isPending: false }, restore: { mutateAsync: mocks.restore, isPending: false } }),
  useAdminSession: () => ({ sessionStatus: mocks.sessionError ? "unavailable" : "authenticated", isError: mocks.sessionError, data: { user: { id: "reviewer", role: "ADMIN" } } }),
  useAdminUserActions: () => ({ sanction: { mutateAsync: mocks.sanction, isPending: false }, revoke: { mutateAsync: mocks.revoke, isPending: false } }),
  useAdminUserDetail: () => ({ data: { id: "user-1", username: "正常用户", email: "user@example.test", role: "USER", moderationStatus: "ACTIVE", currentSanction: null, bio: "公开简介", level: 3, createdAt: "2026-09-20", lastActiveDate: null, contentCounts: { thread: 2, post: 3, moment: 4, moment_comment: 5 } }, isError: mocks.userError, isLoading: mocks.userLoading, refetch: mocks.refetchUser }),
}));
vi.mock("@/components/thread/markdown-content", () => ({ MarkdownContent: ({ content }: { content: string }) => <div data-testid="safe-markdown">{content}</div> }));
import { ContentDetailPanel } from "./content-detail-panel";
import { UserAccountState } from "./user-account-state";
import { UserDetailPanel } from "./user-detail-panel";
const item: AdminContentDetail = { id: "content-1", type: "post", title: null, summary: "公开正文", content: "公开正文", author: { id: "user-1", username: "正常用户" }, createdAt: "2026-09-20", updatedAt: "2026-09-20", hidden: false, parentHidden: false, canRestore: false, restoreBlockedReason: null, threadId: "thread-1", parentPostId: "parent-1", momentId: null, parentCommentId: null, category: "RPG", tags: [{ id: "tag-1", name: "旧标签", isActive: false }], version: null, mediaIds: [], media: [], auditLogs: [] };
beforeEach(() => { vi.clearAllMocks(); mocks.sessionError = false; mocks.detail.data = { ...item }; mocks.detail.isError = false; mocks.detail.isLoading = false; mocks.userError = false; mocks.userLoading = false; mocks.returnTo = "/station/content?authorId=user-1&type=post"; });
afterEach(cleanup);
describe("独立管理详情", () => {
  it("父级和作者入口保留列表来源，父级隐藏时禁止恢复", () => {
    mocks.detail.data = { ...item, hidden: true, parentHidden: true, restoreBlockedReason: "所属主题帖已隐藏" };
    render(<ContentDetailPanel type="post" id={item.id} />);
    expect(screen.getByRole("link", { name: "返回内容列表" })).toHaveAttribute("href", mocks.returnTo);
    expect(screen.getByRole("link", { name: "所属主题帖" })).toHaveAttribute("href", "/station/content/thread/thread-1?returnTo=" + encodeURIComponent(mocks.returnTo));
    expect(screen.getByRole("link", { name: "上级楼层" })).toHaveAttribute("href", "/station/content/post/parent-1?returnTo=" + encodeURIComponent(mocks.returnTo));
    expect(screen.getByRole("button", { name: "恢复" })).toBeDisabled();
    expect(screen.getByText("所属主题帖已隐藏")).toBeInTheDocument();
    expect(screen.getByText("#旧标签（停用）")).toBeInTheDocument();
  });
  it("详情加载与拒绝不会露出已缓存正文，可重试", async () => {
    mocks.detail.data = undefined; mocks.detail.isLoading = true;
    const view = render(<ContentDetailPanel type="post" id={item.id} />);
    expect(screen.getByRole("status")).toHaveTextContent("正在读取内容");
    mocks.detail.data = item; mocks.detail.isLoading = false; mocks.detail.isError = true;
    view.rerender(<ContentDetailPanel type="post" id={item.id} />);
    expect(screen.queryByText("公开正文")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "隐藏" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(mocks.detail.refetch).toHaveBeenCalledOnce();
  });
  it("隐藏失败保留理由，再次成功关闭表单", async () => {
    mocks.hide.mockRejectedValueOnce(new Error("暂时无法隐藏")).mockResolvedValueOnce({});
    const user = userEvent.setup();
    render(<ContentDetailPanel type="post" id={item.id} />);
    await user.click(screen.getByRole("button", { name: "隐藏" }));
    await user.type(screen.getByRole("textbox", { name: "理由" }), "复核后隐藏");
    await user.click(screen.getByRole("button", { name: "确认隐藏" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("暂时无法隐藏"));
    expect(screen.getByRole("textbox", { name: "理由" })).toHaveValue("复核后隐藏");
    await user.click(screen.getByRole("button", { name: "确认隐藏" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.hide).toHaveBeenLastCalledWith({ type: "post", id: item.id, reason: "复核后隐藏" });
  });
  it("恢复隐藏内容保留理由边界及失败后的输入", async () => {
    mocks.detail.data = { ...item, hidden: true, canRestore: true };
    mocks.restore.mockRejectedValueOnce(new Error("恢复失败")).mockResolvedValueOnce({});
    render(<ContentDetailPanel type="post" id={item.id} />);
    fireEvent.click(screen.getByRole("button", { name: "恢复" }));
    const reason = screen.getByRole("textbox", { name: "理由" });
    fireEvent.change(reason, { target: { value: "😀".repeat(501) } });
    fireEvent.click(screen.getByRole("button", { name: "确认恢复" }));
    await waitFor(() => expect(reason).toHaveAttribute("aria-invalid", "true"));
    expect(mocks.restore).not.toHaveBeenCalled();
    fireEvent.change(reason, { target: { value: "😀".repeat(500) } });
    fireEvent.click(screen.getByRole("button", { name: "确认恢复" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("恢复失败"));
    expect(reason).toHaveValue("😀".repeat(500));
    fireEvent.click(screen.getByRole("button", { name: "确认恢复" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.restore).toHaveBeenLastCalledWith({ type: "post", id: item.id, reason: "😀".repeat(500) });
    expect(mocks.hide).not.toHaveBeenCalled();
  });
  it("纯文本动态中的附件URL不吞掉附件，审计动作用中文", () => {
    mocks.detail.data = { ...item, type: "moment_comment", content: "# 字面正文 https://media.example.test/a.png", threadId: null, momentId: "moment-1", parentCommentId: "comment-1", media: [{ id: "media-1", url: "https://media.example.test/a.png", display: null }], auditLogs: [{ id: "audit-1", reportId: null, action: "THREAD_TAXONOMY_UPDATED", targetType: "THREAD", targetId: "thread-1", reason: "整理标签", metadata: {}, createdAt: "2026-09-20", actor: { id: "a", username: "管理员", role: "ADMIN" } }] };
    render(<ContentDetailPanel type="moment_comment" id={item.id} />);
    expect(screen.getByText(/# 字面正文/)).toBeInTheDocument();
    expect(screen.getByTestId("safe-markdown")).toHaveTextContent("![附件 1](https://media.example.test/a.png)");
    expect(screen.getByRole("link", { name: "所属动态" })).toHaveAttribute("href", "/station/content/moment/moment-1?returnTo=" + encodeURIComponent(mocks.returnTo));
    expect(screen.getByText("整理分类与标签")).toBeInTheDocument();
  });
  it("账号处罚草稿在会话复核失败时锁定，恢复后继续核对", async () => {
    const view = render(<UserDetailPanel id="user-1" />);
    fireEvent.click(screen.getByRole("button", { name: "修改状态" }));
    fireEvent.change(await screen.findByLabelText("处罚理由"), { target: { value: "待核对" } });
    mocks.sessionError = true;
    view.rerender(<UserDetailPanel id="user-1" />);
    expect(screen.getByRole("button", { name: "永久封禁" })).toBeDisabled();
    mocks.sessionError = false;
    view.rerender(<UserDetailPanel id="user-1" />);
    expect(screen.getByLabelText("处罚理由")).toHaveValue("待核对");
    expect(screen.getByRole("button", { name: "永久封禁" })).toBeEnabled();
    expect(mocks.sanction).not.toHaveBeenCalled();
  });

  it("用户详情显示四类关联入口，账号状态操作验证结束时间", async () => {
    mocks.sanction.mockResolvedValueOnce({});
    const user = userEvent.setup();
    render(<UserDetailPanel id="user-1" />);
    expect(screen.getByText("暂无记录")).toBeInTheDocument();
    for (const [type, label] of [["thread", "主题帖 2"], ["post", "楼层与回复 3"], ["moment", "动态 4"], ["moment_comment", "动态评论 5"]]) expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", `/station/content?type=${type}&authorId=user-1`);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "修改状态" }));
    await user.type(screen.getByLabelText("处罚理由"), "复核账号状态");
    await user.click(screen.getByRole("button", { name: "暂停账号" }));
    expect(await screen.findByText("暂停账号需要结束时间")).toBeInTheDocument();
    expect(screen.getByLabelText("暂停至")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("暂停至")).toHaveAccessibleDescription("暂停账号需要结束时间");
    fireEvent.change(screen.getByLabelText("暂停至"), { target: { value: "2050-10-01T12:00" } });
    await user.click(screen.getByRole("button", { name: "暂停账号" }));
    await waitFor(() => expect(mocks.sanction).toHaveBeenCalledOnce());
    expect(mocks.sanction.mock.calls[0][0]).toMatchObject({ id: "user-1", type: "SUSPENSION", reason: "复核账号状态" });
  });
  it("用户详情错误遮住缓存资料并允许重试", async () => {
    mocks.userError = true;
    render(<UserDetailPanel id="user-1" />);
    expect(screen.queryByText("公开简介")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(mocks.refetchUser).toHaveBeenCalledOnce();
  });
  it("账号暂停只在当前动作显示忙碌状态，其他动作禁用", async () => {
    let finish!: () => void;
    mocks.sanction.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<UserDetailPanel id="user-1" />);
    fireEvent.click(screen.getByRole("button", { name: "修改状态" }));
    fireEvent.change(screen.getByLabelText("处罚理由"), { target: { value: "复核账号状态" } });
    fireEvent.change(screen.getByLabelText("暂停至"), { target: { value: "2050-10-20T12:00" } });
    fireEvent.click(screen.getByRole("button", { name: "暂停账号" }));
    await waitFor(() => expect(mocks.sanction).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "暂停账号" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "永久封禁" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "永久封禁" })).not.toHaveAttribute("aria-busy", "true");
    fireEvent.click(screen.getByRole("button", { name: "永久封禁" }));
    expect(mocks.sanction).toHaveBeenCalledOnce();
    await act(async () => finish());
  });

});

const account: AdminUser = {
  id: "reader", role: "USER", email: "reader@example.test", username: "小河", moderationStatus: "ACTIVE", createdAt: "2026-08-01",
};

describe("账号状态变更", () => {
  it("过期时间不发请求，永久封禁需要明确复核且不提交旧结束时间", async () => {
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<UserAccountState user={account} />);
    fireEvent.click(screen.getByText("修改状态"));
    fireEvent.change(screen.getByLabelText("处罚理由"), { target: { value: "  重复违规 " } });
    fireEvent.change(screen.getByLabelText("暂停至"), { target: { value: "2001-01-01T00:00" } });
    fireEvent.click(screen.getByText("暂停账号"));
    expect(await screen.findByText("暂停结束时间必须晚于现在")).toBeInTheDocument();
    expect(mocks.sanction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("永久封禁"));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("小河"), destructive: true })));
    expect(mocks.sanction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("永久封禁"));
    await waitFor(() => expect(mocks.sanction).toHaveBeenCalledOnce());
    expect(mocks.sanction.mock.calls[0][0]).toStrictEqual({ id: "reader", type: "BAN", reason: "重复违规" });
  });

  it("展示有效期，解除必须填写独立理由。失败保留输入，切换用户清空", async () => {
    const endsAt = "2050-01-01T00:00:00.000Z";
    const currentSanction = { id: "case", type: "SUSPENSION" as const, startsAt: "2026-12-01", endsAt, reason: "违反规范", reportId: null };
    mocks.revoke.mockRejectedValueOnce(new Error("拒绝操作"));
    mocks.confirm.mockResolvedValueOnce(true);
    const view = render(<UserAccountState user={{ ...account, currentSanction, moderationStatus: "SUSPENDED" }} />);
    expect(view.container.querySelector("time")).toHaveAttribute("datetime", endsAt);
    fireEvent.click(screen.getByText("修改状态"));
    fireEvent.click(screen.getByText("解除处罚"));
    expect(await screen.findByText("请填写理由")).toBeInTheDocument();
    expect(mocks.revoke).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("解除理由"), { target: { value: "  复核无违规 " } });
    fireEvent.click(screen.getByText("解除处罚"));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith({ id: "reader", reason: "复核无违规" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("解除理由")).toHaveValue("  复核无违规 ");
    view.rerender(<UserAccountState user={{ ...account, id: "other" }} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByText("修改状态"));
    expect(screen.getByLabelText("处罚理由")).toHaveValue("");
  });

  it.each(["ADMIN", "SUPER_ADMIN"] as const)("普通管理员不能对 %s 展示修改入口", (role) => {
    render(<UserAccountState user={{ ...account, role }} />);
    expect(screen.queryByText("修改状态")).toBeNull();
  });
});
