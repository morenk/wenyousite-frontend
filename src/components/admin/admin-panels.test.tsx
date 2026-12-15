import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  confirm: vi.fn(),
  useAdminAppeals: vi.fn(),
  useResolveAdminAppeal: vi.fn(),
  useAdminAuditLogs: vi.fn(),
  useAdminSettings: vi.fn(),
  useUpdateAdminSettings: vi.fn(),
  useAdminTaxonomy: vi.fn(),
  useAdminTaxonomyActions: vi.fn(),
  useNotificationCampaigns: vi.fn(),
  useNotificationCampaignActions: vi.fn(),
  useAdminUsers: vi.fn(),
  useAdminUserActions: vi.fn(),
  useAdminDashboard: vi.fn(),
  useAdminHealth: vi.fn(),
  useAcceptAdminInvite: vi.fn(),
  useAdminCases: vi.fn(),
  useAdminCase: vi.fn(),
  useAdminContentActions: vi.fn(),
  useAdminHiddenContent: vi.fn(),
  useAdminContent: vi.fn(),
  useResolveAdminCase: vi.fn(),
  useAdminSession: vi.fn(),
  useAdminAccounts: vi.fn(),
  useAdminAccountActions: vi.fn(),
  useAdminUserSearch: vi.fn(),
}));

vi.mock("@/api/hooks/use-admin", () => hooks);
vi.mock("@/components/admin/high-risk-gate", () => ({ HighRiskGate: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => hooks.confirm }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("token=invite-token"),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { username: "tester" }, logout: vi.fn() }) }));

import { AppealsPanel } from "@/components/admin/appeals-panel";
import { AuditPanel } from "@/components/admin/audit-panel";
import { OperationsSettingsPanel } from "@/components/admin/operations-settings-panel";
import { TaxonomyPanel } from "@/components/admin/taxonomy-panel";
import { AnnouncementsPanel } from "@/components/admin/announcements-panel";
import { UsersPanel } from "@/components/admin/users-panel";
import { AdminDashboardPanel } from "@/components/admin/admin-dashboard-panel";
import { AdminInviteAcceptance } from "@/components/admin/admin-invite-acceptance";
import { CaseWorkbench } from "@/components/admin/case-workbench";
import { AdminAccountsPanel } from "@/components/admin/admin-accounts-panel";
import { ContentModerationPanel } from "@/components/admin/content-moderation-panel";

afterEach(cleanup);

function mutation() {
  return { mutateAsync: vi.fn(), isPending: false };
}

function renderWithUrl(panel: React.ReactNode, searchParams = "") {
  return render(
    <NuqsTestingAdapter searchParams={searchParams} hasMemory>
      {panel}
    </NuqsTestingAdapter>,
  );
}

describe("station panels", () => {
  beforeEach(() => {
    hooks.confirm.mockReset();
    hooks.useAdminAppeals.mockReturnValue({ data: { items: [], meta: { cursor: null, hasMore: false } }, isLoading: false, isFetching: false });
    hooks.useResolveAdminAppeal.mockReturnValue(mutation());
    hooks.useAdminAuditLogs.mockReturnValue({ data: { items: [], meta: { cursor: null, hasMore: false } }, isLoading: false, isFetching: false });
    hooks.useAdminSettings.mockReturnValue({
      data: {
        registrationPausedUntil: null,
        contentWritesPausedUntil: null,
        maintenanceTitle: null,
        maintenanceContent: null,
        maintenanceStartsAt: null,
        maintenanceEndsAt: null,
      },
      isLoading: false,
    });
    hooks.useUpdateAdminSettings.mockReturnValue(mutation());
    hooks.useAdminTaxonomy.mockReturnValue({ data: { categories: [], tags: [] }, isLoading: false });
    hooks.useAdminTaxonomyActions.mockReturnValue({ createCategory: mutation(), updateCategory: mutation(), createTag: mutation(), updateTag: mutation() });
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [], meta: { cursor: null, hasMore: false } }, isLoading: false, isFetching: false });
    hooks.useNotificationCampaignActions.mockReturnValue({ preview: mutation(), create: mutation(), cancel: mutation() });
    hooks.useAdminUsers.mockReturnValue({ data: { items: [], meta: { cursor: null, hasMore: false } }, isLoading: false, isFetching: false });
    hooks.useAdminUserActions.mockReturnValue({ sanction: mutation(), revoke: mutation() });
    hooks.useAcceptAdminInvite.mockReturnValue(mutation());
    hooks.useAdminHealth.mockReturnValue({ data: { status: "ok", info: { database: { status: "up" } } }, isLoading: false });
    hooks.useAdminDashboard.mockReturnValue({
      isLoading: false,
      data: {
        overview: {
          range: { from: "2026-08-01", to: "2026-08-09" },
          activity: { dau: 8, wau: 20, mau: 42 },
          snapshot: { totalUsers: 42, pendingReports: 3, activeSuspensions: 1, activeBans: 0 },
          current: { activeUsers: 20, newUsers: 4, publishedThreads: 3, newPosts: 9, newMoments: 2, newMomentComments: 1, reportsReceived: 3, reportsHandled: 2 },
          previous: { activeUsers: 18, newUsers: 2, publishedThreads: 4, newPosts: 7, newMoments: 1, newMomentComments: 0, reportsReceived: 1, reportsHandled: 1 },
        },
        timeseries: { items: [{ date: "2026-08-09", dau: 8, newUsers: 1, publishedThreads: 1, newPosts: 2, reportsReceived: 3, reportsHandled: 2 }] },
        distributions: {
          usersByRole: [],
          reportsByStatus: [],
          reportsByReason: [],
          threadsByCategory: [
            { key: "RPG", name: "角色扮演", isActive: false, count: 7 },
          ],
          activeSanctionsByType: [],
        },
        health: { status: "ok", info: { database: { status: "up" }, redis: { status: "up" } } },
      },
    });
    hooks.useAdminCases.mockReturnValue({ data: { items: [], meta: { cursor: null, hasMore: false } }, isLoading: false, isFetching: false });
    hooks.useAdminCase.mockReturnValue({ data: undefined, isLoading: false, isError: false });
    hooks.useAdminContentActions.mockReturnValue({ hide: mutation(), restore: mutation() });
    hooks.useAdminContent.mockReturnValue({ data: { items: [], meta: { cursor: null, hasMore: false } }, isLoading: false, isFetching: false, isError: false });
    hooks.useAdminHiddenContent.mockReturnValue({
      data: { items: [], meta: { cursor: null, hasMore: false } },
      isLoading: false,
      isFetching: false,
      isError: false,
    });
    hooks.useResolveAdminCase.mockReturnValue(mutation());
    hooks.useAdminSession.mockReturnValue({ sessionStatus: "authenticated", data: { user: { id: "admin-1", username: "admin", role: "SUPER_ADMIN" } } });
    hooks.useAdminAccounts.mockReturnValue({ data: { accounts: [], invites: [] }, isLoading: false, isError: false });
    hooks.useAdminAccountActions.mockReturnValue({ invite: mutation(), cancelInvite: mutation(), revoke: mutation(), transfer: mutation() });
    hooks.useAdminUserSearch.mockReturnValue({ data: [], isLoading: false });
  });

  it("renders the main empty states without inventing parallel UI primitives", () => {
    const panels = [
      <AppealsPanel key="appeals" />,
      <AuditPanel key="audit" />,
      <OperationsSettingsPanel key="operations" />,
      <TaxonomyPanel key="taxonomy" />,
      <AnnouncementsPanel key="announcements" />,
      <UsersPanel key="users" />,
      <AdminDashboardPanel key="dashboard" />,
      <AdminInviteAcceptance key="invite" />,
      <CaseWorkbench key="cases" />,
      <ContentModerationPanel key="content" />,
      <AdminAccountsPanel key="accounts" />,
    ];
    for (const panel of panels) {
      const view = renderWithUrl(panel);
      expect(view.container).not.toBeEmptyDOMElement();
      view.unmount();
    }
  });

  it("站务总览用当前名称展示分类分布并标记停用项", () => {
    renderWithUrl(<AdminDashboardPanel />);

    expect(screen.getByText("主题帖分类分布")).toBeInTheDocument();
    expect(screen.getByText("角色扮演")).toBeInTheDocument();
    expect(screen.queryByText("RPG")).not.toBeInTheDocument();
    expect(screen.getByText("已停用")).toBeInTheDocument();
  });

  it.each(["OPEN", "RESOLVED", "DISMISSED"])("%s 案件筛选为空时不声称所有举报已处理", (status) => {
    const view = renderWithUrl(<CaseWorkbench />, `?status=${status}`);
    expect(hooks.useAdminCases).toHaveBeenCalledWith(expect.objectContaining({ status }));
    const selected = status === "OPEN" ? "待处理" : status === "RESOLVED" ? "已处置" : "已驳回";
    expect(screen.getByRole("button", { name: selected, pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "状态" })).not.toBeInTheDocument();
    expect(screen.getByText("当前筛选下没有案件")).toBeInTheDocument();
    expect(screen.queryByText("这个队列已经清空")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
    view.unmount();
  });

  it("健康状态失败不挡住社区统计", () => {
    hooks.useAdminHealth.mockReturnValue({ isError: true, isLoading: false, refetch: vi.fn() });
    renderWithUrl(<AdminDashboardPanel />);
    expect(screen.getByText("用户总数")).toBeInTheDocument();
    expect(screen.getByText("42", { exact: true })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("状态读取失败");
  });

  it.each([
    { isLoading: true, isError: false, text: "正在读取内容…" },
    { isLoading: false, isError: true, text: "内容加载失败" },
  ])("内容列表资源状态：$text", ({ isLoading, isError, text }) => {
    hooks.useAdminContent.mockReturnValue({ isLoading, isError, isFetching: false, refetch: vi.fn() });
    renderWithUrl(<ContentModerationPanel />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "内容列表" })).toBeInTheDocument();
    if (isError) expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
  });

  it("所有远程列表使用契约筛选和 20 条游标分页", () => {
    renderWithUrl(<AppealsPanel />);
    renderWithUrl(<AuditPanel />);
    renderWithUrl(<AnnouncementsPanel />);
    renderWithUrl(<UsersPanel />);

    expect(hooks.useAdminAppeals).toHaveBeenCalledWith(expect.objectContaining({ status: "PENDING", limit: 20 }));
    expect(hooks.useAdminAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }), true);
    expect(hooks.useNotificationCampaigns).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }));
    expect(hooks.useAdminUsers).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }));
  });

  it("后台登记册统一使用带中文名称的传统表格", () => {
    const panels = [
      { panel: <CaseWorkbench />, name: "治理案件队列" },
      { panel: <AppealsPanel />, name: "申诉台账" },
      { panel: <UsersPanel />, name: "用户列表" },
      { panel: <AnnouncementsPanel />, name: "通知发送计划" },
      { panel: <AuditPanel />, name: "操作日志" },
      { panel: <ContentModerationPanel />, name: "内容列表" },
      { panel: <TaxonomyPanel />, name: "主题帖分类" },
      { panel: <AdminAccountsPanel />, name: "现有站务账号" },
    ];

    for (const { panel, name } of panels) {
      const view = renderWithUrl(panel);
      expect(within(view.container).getByRole("table", { name })).toBeInTheDocument();
      view.unmount();
    }
  });

  it("列表型站务页只保留全宽台账，不渲染常驻操作栏", () => {
    const panels = [
      <CaseWorkbench key="cases" />,
      <AppealsPanel key="appeals" />,
      <UsersPanel key="users" />,
      <AnnouncementsPanel key="announcements" />,
      <AdminAccountsPanel key="accounts" />,
      <ContentModerationPanel key="content" />,
    ];

    for (const panel of panels) {
      const view = renderWithUrl(panel);
      expect(view.container.querySelector('[data-layout="full-table"]')).toHaveClass("w-full");
      expect(view.container.querySelector('[data-slot="admin-action-rail"]')).not.toBeInTheDocument();
      view.unmount();
    }

    const operations = renderWithUrl(<OperationsSettingsPanel />);
    expect(operations.container.querySelector('[data-slot="admin-operations-workspace"]'))
      .toHaveClass("w-full");
    operations.unmount();
  });

  it("审计记录正文直接保留完整本地日期与时分", () => {
    const createdAt = new Date(2026, 7, 17, 11, 59, 31).toISOString();
    hooks.useAdminAuditLogs.mockReturnValue({
      data: {
        items: [{ id: "audit-time", action: "CONTENT_HIDDEN", targetType: "THREAD", targetId: "thread-1", reason: "违反站规", actor: { username: "站务" }, createdAt }],
        meta: { cursor: null, hasMore: false },
      },
      isLoading: false,
      isFetching: false,
    });
    const view = renderWithUrl(<AuditPanel />);
    const time = within(view.container).getByText("2026-08-17 11:59");
    expect(time).toHaveAttribute("datetime", createdAt);
    expect(time).toHaveAttribute("title", "2026-08-17 11:59");
    view.unmount();
  });

  it.each([
    { panel: <CaseWorkbench />, hook: hooks.useAdminCases },
    { panel: <AppealsPanel />, hook: hooks.useAdminAppeals },
    { panel: <UsersPanel />, hook: hooks.useAdminUsers },
    { panel: <AuditPanel />, hook: hooks.useAdminAuditLogs },
    { panel: <TaxonomyPanel />, hook: hooks.useAdminTaxonomy },
    { panel: <AdminAccountsPanel />, hook: hooks.useAdminAccounts },
    { panel: <OperationsSettingsPanel />, hook: hooks.useAdminSettings },
  ])("读取失败可在原处重试且不与空状态并列 %#", ({ panel, hook }) => {
    const refetch = vi.fn();
    hook.mockReturnValue({ isError: true, isFetching: false, refetch });
    const view = renderWithUrl(panel);
    fireEvent.click(within(view.container).getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(within(view.container).queryByText(/当前筛选下没有/)).toBeNull();
  });

  it("输入新用户检索词时立即收起旧结果，禁止以旧列表跳转", () => {
    hooks.useAdminUsers.mockReturnValue({
      data: { items: [{ id: "old", username: "旧记录", role: "USER", moderationStatus: "ACTIVE", createdAt: "2026-03-01T10:00:00Z" }], meta: { hasMore: true, cursor: "next" } },
    });
    renderWithUrl(<UsersPanel />);
    expect(screen.getByText("旧记录")).toBeVisible();
    fireEvent.change(screen.getByPlaceholderText("用户名或邮箱"), { target: { value: "新检索" } });
    expect(screen.queryByText("旧记录")).toBeNull();
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
  });

  it.each(["?from=2026-02-30&to=2026-03-04", "?from=2026-03-01&to=2026-02-01"])(
    "审计日期无效时不查询也不降级为无筛选导出 %s", search => {
      renderWithUrl(<AuditPanel />, search);
      expect(screen.getByRole("alert")).toHaveTextContent(/日期/);
      expect(screen.queryByRole("link", { name: "导出当前结果" })).toBeNull();
      expect(screen.getByRole("button", { name: "导出当前结果" })).toBeDisabled();
      expect(hooks.useAdminAuditLogs).toHaveBeenLastCalledWith(expect.anything(), false);
    },
  );

  it("通知审计按实际人数显示，不泄露内部字段或把预估人数当作送达", () => {
    const sent = { action: "SYSTEM_NOTIFICATION_SENT", targetType: "SYSTEM_NOTIFICATION", createdAt: "2026-10-01T12:00:00Z" };
    const extra = { conditions: { email: "sample@example.invalid" }, note: "内部详情" };
    hooks.useAdminAuditLogs.mockReturnValue({
      data: {
        items: [
          { ...sent, id: "sent", metadata: { ...extra, recipientCount: 2, estimatedCount: 2 } },
          { ...sent, id: "partial", metadata: { recipientCount: 1, estimatedCount: 3 } },
          { ...sent, id: "missing", metadata: { estimatedCount: 4 } },
          { ...sent, id: "invalid", metadata: { recipientCount: "内部详情" } },
          { ...sent, id: "unrelated", action: "USER_BANNED", targetType: "USER", metadata: { recipientCount: 5 }, reason: "处理用户举报" },
        ], meta: { cursor: null, hasMore: false },
      },
    });
    renderWithUrl(<AuditPanel />);
    expect(screen.getByText("已发给 2 人")).toBeVisible();
    expect(screen.getByText("已发给 1 人，预计 3 人")).toBeVisible();
    expect(screen.getByText("处理用户举报")).toBeVisible();
    expect(screen.queryByText(/内部详情|sample@example|已发给 [45] 人/)).toBeNull();
  });

  it("审计导出与查询使用同一组北京时间边界，且不携带翻页参数", () => {
    renderWithUrl(<AuditPanel />, "?from=2026-03-01&to=2026-03-02&target=THREAD&id=thread-1");
    const params = { createdAfter: "2026-02-28T16:00:00.000Z", createdBefore: "2026-03-02T15:59:59.999Z", targetType: "THREAD", targetId: "thread-1" };
    const query = hooks.useAdminAuditLogs.mock.calls.at(-1)?.[0];
    expect(query).toMatchObject(params);
    const link = screen.getByRole("link", { name: "导出当前结果" });
    expect(Object.fromEntries(new URL(link.getAttribute("href")!, "https://wenyou.site").searchParams)).toEqual(params);
  });

  it("内容日期畸形时不将查询放宽至全部，也不误报为空", () => {
    renderWithUrl(<ContentModerationPanel />, "?from=2026-02-30");
    expect(screen.getByRole("alert")).toHaveTextContent(/日期/);
    expect(hooks.useAdminContent).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(screen.queryByText("当前筛选下没有内容")).toBeNull();
  });

  it("总览快捷区间和自选日期的选中状态保持同步", () => {
    renderWithUrl(<AdminDashboardPanel />);
    const week = screen.getByRole("button", { name: "近 7 天" });
    const month = screen.getByRole("button", { name: "近 30 天" });
    expect(month).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(week);
    expect(month).toHaveAttribute("aria-pressed", "false");
    expect(week).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("开始日期"), { target: { value: "2024-01-01" } });
    expect(week).toHaveAttribute("aria-pressed", "false");
  });

  it("统计区间不超过 366 天，错误提示与查询按钮同步", () => {
    renderWithUrl(<AdminDashboardPanel />);
    fireEvent.change(screen.getByLabelText("开始日期"), { target: { value: "2024-01-01" } });
    fireEvent.change(screen.getByLabelText("结束日期"), { target: { value: "2025-01-01" } });
    expect(screen.getByRole("button", { name: "查询" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("366");
    fireEvent.change(screen.getByLabelText("结束日期"), { target: { value: "2024-12-31" } });
    expect(screen.getByRole("button", { name: "查询" })).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("用户表格用中文列展示记录并提供明确管理入口", () => {
    hooks.useAdminUsers.mockReturnValue({
      data: {
        items: [{
          id: "user-1",
          username: "小温",
          email: "wen@example.com",
          role: "USER",
          moderationStatus: "ACTIVE",
          currentSanction: null,
          createdAt: "2026-08-11T08:00:00.000Z",
        }],
        meta: { cursor: null, hasMore: false },
      },
      isLoading: false,
      isFetching: false,
    });

    const view = renderWithUrl(<UsersPanel />);
    const panel = within(view.container);
    expect(panel.getByRole("columnheader", { name: "用户" })).toBeInTheDocument();
    expect(panel.getByText("普通用户")).toBeInTheDocument();
    expect(panel.getByRole("link", { name: "查看" })).toHaveAttribute("href", expect.stringContaining("/station/users/user-1?returnTo="));

  });

  it("邀请检索跳过已有身份与待处理邀请，新词不展示旧结果", async () => {
    const invited = { id: "user-2", email: "only@example.test", username: "已邀用户", role: "USER" };
    const member = { ...invited, id: "user-1", username: "小温" };
    const invite = { id: "invitation", user: invited, expiresAt: "2050-01-01" };
    hooks.useAdminAccounts.mockReturnValue({ data: { accounts: [], invites: [invite] } });
    const refetch = vi.fn();
    hooks.useAdminUserSearch.mockImplementation((keyword: string) => ({
      data: keyword === "温" ? [member] : [invited, { ...member, role: "ADMIN" }],
      isError: keyword === "错误", refetch,
    }));
    renderWithUrl(<AdminAccountsPanel />);
    fireEvent.click(screen.getByText("邀请站务"));
    const input = screen.getByLabelText("查找受邀用户");
    fireEvent.change(input, { target: { value: "  温  " } });
    expect(await screen.findByText("发送邀请")).toBeEnabled();
    expect(hooks.useAdminUserSearch).toHaveBeenLastCalledWith("温");
    fireEvent.change(input, { target: { value: "已邀" } });
    expect(screen.queryByText("发送邀请")).toBeNull();
    expect(await screen.findByText("没有可邀请的用户")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "错误" } });
    expect(await screen.findByText("查找用户失败")).toBeInTheDocument();
    fireEvent.click(screen.getByText("重试"));
    expect(refetch).toHaveBeenCalledOnce();
    expect(screen.queryByText("发送邀请")).toBeNull();
  });

  it("取消邀请必须确认，撤权与移交互斥，失败保留理由", async () => {
    const member = { id: "user-1", email: "reader@example.test", username: "小河", role: "ADMIN", adminSessions: [] };
    const invite = { id: "invitation", user: { ...member, id: "user-2", username: "山川" }, expiresAt: "2050-01-01" };
    hooks.useAdminAccounts.mockReturnValue({ data: { accounts: [member], invites: [invite] } });
    const actions = { invite: mutation(), cancelInvite: mutation(), revoke: mutation(), transfer: mutation() };
    hooks.useAdminAccountActions.mockReturnValue(actions);
    hooks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    renderWithUrl(<AdminAccountsPanel />);
    fireEvent.click(screen.getByText("取消邀请"));
    await waitFor(() => expect(hooks.confirm).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("山川") })));
    expect(actions.cancelInvite.mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "操作" }));
    const reason = screen.getByLabelText("操作理由");
    fireEvent.click(screen.getByText("撤销身份"));
    expect(await screen.findByText("请填写操作理由")).toBeInTheDocument();
    expect(actions.revoke.mutateAsync).not.toHaveBeenCalled();
    fireEvent.change(reason, { target: { value: "  任期结束 " } });
    let fail!: (error: Error) => void;
    actions.revoke.mutateAsync.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    fireEvent.click(screen.getByText("撤销身份"));
    await waitFor(() => expect(actions.revoke.mutateAsync).toHaveBeenCalledWith({ id: member.id, reason: "任期结束" }));
    expect(screen.getByText("移交席位")).toBeDisabled();
    expect(screen.getByLabelText("关闭站务账号操作")).toBeDisabled();
    fail(new Error("失败"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(reason).toHaveValue("  任期结束 ");
  });

  it("私聊证据仅展开时呈现，结案失败可原地重试并且不泄露会话信息", async () => {
    const when = "2026-08-14T08:00:00.000Z";
    const targetSnapshot = {
      snapshotVersion: 1, targetType: "DIRECT_MESSAGE", capturedAt: when,
      directMessage: {
        id: "message", content: "私聊证据正文", sender: { username: "发件人" }, conversationId: "不应展示会话编号",
        recipientId: "不应展示收件编号", media: { id: "media", url: "https://invalid.example/secret" },
      },
    };
    const resolve = mutation();
    resolve.mutateAsync.mockRejectedValueOnce({ code: 50000, message: "internal-sensitive" }).mockResolvedValueOnce({});
    hooks.useResolveAdminCase.mockReturnValue(resolve);
    hooks.useAdminCase.mockReturnValue({ data: {
      id: "private", status: "OPEN", targetType: "DIRECT_MESSAGE", targetId: "message", decisions: [], createdAt: when,
      reports: [{ id: "report", createdAt: when, reasonCode: "SPAM", targetSnapshot }],
    } });
    renderWithUrl(<CaseWorkbench />, "?case=private");
    const dialog = await screen.findByRole("dialog", { name: "私聊消息治理案件" });
    expect(dialog.textContent).not.toContain("私聊证据正文");
    fireEvent.click(within(dialog).getByText("查看举报时快照"));
    await screen.findByText("私聊证据正文");
    expect(dialog.textContent).not.toMatch(/不应展示|invalid.example|conversationId/);
    expect(dialog.querySelector("img,video,audio")).toBeNull();
    fireEvent.click(within(dialog).getByText("查看举报时快照"));
    await waitFor(() => expect(dialog.textContent).not.toContain("私聊证据正文"));
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "处置动作" }));
    expect(screen.queryByRole("option", { name: "隐藏内容" })).toBeNull();
    await user.click(await screen.findByRole("option", { name: "永久封禁" }));
    expect(screen.getByRole("combobox", { name: "处置动作" })).toHaveTextContent("永久封禁");
    hooks.confirm.mockResolvedValue(true);
    expect(screen.queryByRole("heading", { name: "决定轨迹" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("公开说明")).toHaveAccessibleDescription(/申诉依据/);
    fireEvent.change(screen.getByLabelText("公开说明"), { target: { value: "请遵守社区规范" } });
    fireEvent.change(screen.getByLabelText("内部备注（可选）"), { target: { value: "复核备注" } });
    const send = () => fireEvent.click(screen.getByRole("button", { name: "确认并结案" }));
    send();
    await waitFor(() => expect(hooks.confirm).toHaveBeenCalled());
    await screen.findByText("结案失败，请稍后重试");
    expect(dialog.textContent).not.toContain("internal-sensitive");
    expect(screen.getByLabelText("公开说明")).toHaveValue("请遵守社区规范");
    expect(screen.getByLabelText("内部备注（可选）")).toHaveValue("复核备注");
    send();
    await waitFor(() => expect(resolve.mutateAsync).toHaveBeenCalledTimes(2));
    expect(resolve.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ id: "private", action: "BAN_USER" }));
  });

  it("直接处置核对链接中的真实目标，取消不写入；服务拒绝时保留处置依据", async () => {
    const hide = mutation();
    const id = "cm0123456789abcdefghijkl";
    const url = "https://wenyou.site/threads/" + id;
    hide.mutateAsync.mockRejectedValueOnce({ message: "内容已变化" }).mockResolvedValueOnce({});
    hooks.confirm.mockResolvedValueOnce(false).mockResolvedValue(true);
    hooks.useAdminContentActions.mockReturnValue({ hide, restore: mutation() });
    renderWithUrl(<ContentModerationPanel />);
    fireEvent.click(screen.getByRole("button", { name: "直接处置内容" }));
    fireEvent.change(screen.getByLabelText("内容链接或编号"), { target: { value: url } });
    fireEvent.change(screen.getByLabelText("处置理由"), { target: { value: "待复核依据" } });
    const send = () => fireEvent.click(screen.getByRole("button", { name: "确认隐藏" }));
    send();
    await waitFor(() => expect(hooks.confirm).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringContaining(id), title: expect.stringContaining("主题帖"),
    })));
    expect(hide.mutateAsync).not.toHaveBeenCalled();
    send();
    await screen.findByText("内容已变化");
    expect(screen.getByLabelText("处置理由")).toHaveValue("待复核依据");
    send();
    await waitFor(() => expect(hide.mutateAsync).toHaveBeenCalledTimes(2));
    expect(hide.mutateAsync).toHaveBeenLastCalledWith({ type: "thread", id, reason: "待复核依据" });
    await screen.findByRole("link", { name: "查看审计记录" });
  });

  it("页头创建动作也通过弹窗完成", () => {
    const announcements = renderWithUrl(<AnnouncementsPanel />);
    fireEvent.click(within(announcements.container).getByRole("button", { name: "新建通知" }));
    expect(screen.getByRole("dialog", { name: "新建站内通知" })).toHaveAttribute("data-admin-action-dialog");
    announcements.unmount();

    const accounts = renderWithUrl(<AdminAccountsPanel />);
    fireEvent.click(within(accounts.container).getByRole("button", { name: "邀请站务" }));
    expect(screen.getByRole("dialog", { name: "邀请现有用户" })).toHaveAttribute("data-admin-action-dialog");
    accounts.unmount();

    const content = renderWithUrl(<ContentModerationPanel />);
    fireEvent.click(within(content.container).getByRole("button", { name: "直接处置内容" }));
    expect(screen.getByRole("dialog", { name: "直接处置公开内容" })).toHaveAttribute("data-admin-action-dialog");
  });

  it("申诉只在点击复核后弹出决定操作", async () => {
    hooks.useAdminAppeals.mockReturnValue({
      data: {
        items: [{
          id: "appeal-1",
          status: "PENDING",
          statement: "希望站务重新查看上下文",
          createdAt: "2026-08-14T08:00:00.000Z",
          handledAt: null,
          handledNote: null,
          appellant: { id: "user-1", username: "小温" },
          decision: {
            action: "HIDE_CONTENT",
            targetType: "THREAD",
            targetId: "thread-1",
            publicExplanation: "主题内容违反社区规则",
          },
        }],
        meta: { cursor: null, hasMore: false },
      },
      isLoading: false,
      isFetching: false,
    });

    const review = mutation();
    hooks.useResolveAdminAppeal.mockReturnValue(review);
    const view = renderWithUrl(<AppealsPanel />);
    expect(screen.queryByRole("dialog", { name: "复核 小温 的申诉" })).not.toBeInTheDocument();
    fireEvent.click(within(view.container).getByRole("button", { name: "复核" }));
    expect(screen.getByRole("dialog", { name: "复核 小温 的申诉" })).toHaveAttribute("data-admin-action-dialog");
    const note = screen.getByLabelText("复核意见");
    fireEvent.change(note, { target: { value: "申".repeat(1001) } });
    fireEvent.click(screen.getByText("维持决定"));
    expect(await screen.findByText("最多 1000 个字符")).toBeInTheDocument();
    expect(review.mutateAsync).not.toHaveBeenCalled();
    hooks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fireEvent.change(note, { target: { value: "  内容已核实 " } });
    fireEvent.click(screen.getByText("推翻并撤销处置"));
    await waitFor(() => expect(hooks.confirm).toHaveBeenCalledOnce());
    expect(review.mutateAsync).not.toHaveBeenCalled();
    review.mutateAsync.mockRejectedValueOnce(new Error("复核失败"));
    fireEvent.click(screen.getByText("推翻并撤销处置"));
    await waitFor(() => expect(review.mutateAsync).toHaveBeenCalledWith({ id: "appeal-1", outcome: "OVERTURNED", note: "内容已核实" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(note).toHaveValue("  内容已核实 ");
    fireEvent.click(screen.getByText("维持决定"));
    await waitFor(() => expect(review.mutateAsync).toHaveBeenCalledWith({ id: "appeal-1", outcome: "UPHELD", note: "内容已核实" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("维护公告超长时显示字段错误并保留输入", async () => {
    hooks.useAdminSettings.mockReturnValue({ data: {}, isLoading: false, isError: false });
    const update = mutation(); hooks.useUpdateAdminSettings.mockReturnValue(update);
    renderWithUrl(<OperationsSettingsPanel />);
    fireEvent.change(screen.getByLabelText("公告标题"), { target: { value: "文".repeat(61) } });
    fireEvent.change(screen.getByLabelText("公告正文"), { target: { value: "文".repeat(501) } });
    fireEvent.submit(screen.getByLabelText("公告标题").closest("form")!);
    await waitFor(() => expect(screen.getByLabelText("公告标题")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("公告标题")).toHaveAccessibleDescription("最多 60 个字符");
    expect(screen.getByLabelText("公告正文")).toHaveAccessibleDescription("最多 500 个字符");
    expect(screen.getByLabelText("公告标题")).toHaveValue("文".repeat(61));
    expect(update.mutateAsync).not.toHaveBeenCalled();
  });

  it("直接处置表单将链接和理由错误关联到真实输入控件", async () => {
    renderWithUrl(<ContentModerationPanel />);
    fireEvent.click(screen.getByRole("button", { name: "直接处置内容" }));
    fireEvent.click(screen.getByRole("button", { name: "确认隐藏" }));
    await waitFor(() => expect(screen.getByLabelText("内容链接或编号")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("内容链接或编号")).toHaveAccessibleDescription("请粘贴内容链接或填写内容编号");
    expect(screen.getByLabelText("处置理由")).toHaveAccessibleDescription("请填写处置理由");
    expect(screen.getByRole("combobox", { name: "执行动作" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "目标类型" })).toBeInTheDocument();
  });

});
