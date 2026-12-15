import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { AnnouncementsPanel } from "./announcements-panel";

const hooks = vi.hoisted(() => ({
  useNotificationCampaigns: vi.fn(),
  useNotificationCampaignActions: vi.fn(),
  useDirectNotificationHistory: vi.fn(),
  useAdminUsers: vi.fn(),
  useAdminContent: vi.fn(),
}));
const support = vi.hoisted(() => ({ confirm: vi.fn(), error: vi.fn(), success: vi.fn() }));
vi.mock("@/api/hooks/use-admin", () => hooks);
vi.mock("@/components/ui/confirm-provider", () => ({ useConfirm: () => support.confirm }));
vi.mock("sonner", () => ({ toast: support }));

const threadId = "ck106mv4f000001l9b8nf6s98";
const userId = "ck106mv4f000001l9b8nf6s99";
const thread = { id: threadId, title: "开放报名" };
const target = { destinationType: "THREAD", destinationId: threadId };
const role = { roles: ["USER"] };
const campaign = {
  id: "campaign", title: "活动", content: "报名通知", status: "SCHEDULED",
  scheduledAt: "2050-01-01T10:00:00Z", audience: role, estimatedCount: 2, recipientCount: 0,
  createdBy: { id: "actor", username: "管理员" },
};
const empty = { data: { items: [], meta: { hasMore: false } } };
function mutation() { return { mutateAsync: vi.fn(), isPending: false }; }
const actions = {
  preview: mutation(), create: mutation(), cancel: mutation(), previewDirect: mutation(), sendDirect: mutation(),
};
const field = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });

function openPage() {
  render(<NuqsTestingAdapter hasMemory><AnnouncementsPanel /></NuqsTestingAdapter>);
  return userEvent.setup();
}

async function compose() {
  const user = openPage();
  await user.click(button("新建通知"));
  field("标题", " 活动 ");
  field("正文", " 报名通知 ");
  return user;
}

async function choose(user: ReturnType<typeof userEvent.setup>, name: string, value: string) {
  await user.click(screen.getByRole("combobox", { name }));
  await user.click(await screen.findByRole("option", { name: value }));
}

beforeEach(() => {
  vi.resetAllMocks();
  hooks.useNotificationCampaigns.mockReturnValue(empty);
  hooks.useDirectNotificationHistory.mockReturnValue(empty);
  hooks.useAdminUsers.mockReturnValue(empty);
  hooks.useAdminContent.mockReturnValue(empty);
  hooks.useNotificationCampaignActions.mockReturnValue(actions);
  actions.preview.mutateAsync.mockResolvedValue({ recipientCount: 2, thread });
  actions.previewDirect.mutateAsync.mockResolvedValue({ recipientCount: 1, thread });
  actions.create.mutateAsync.mockResolvedValue(campaign);
  actions.sendDirect.mutateAsync.mockResolvedValue({ recipientCount: 1 });
});
afterEach(cleanup);

describe("站内通知", () => {
  it("须先明确选择范围，空标题、正文和站外地址均有就近错误", async () => {
    const user = await compose();
    field("标题", " ");
    field("正文", " ");
    field("关联主题帖", `https://example.org/threads/${threadId}`);
    await user.click(button("预览通知"));
    for (const name of ["标题", "正文", "关联主题帖", "接收范围"]) {
      expect(screen.getByLabelText(name)).toHaveAttribute("aria-invalid", "true");
    }
    expect(actions.preview.mutateAsync).not.toHaveBeenCalled();
    expect(actions.create.mutateAsync).not.toHaveBeenCalled();
  });

  it("普通用户计划必须先预览已核对的主题和人数，修改后作废旧预览，成功后清空范围与目标", async () => {
    const user = await compose();
    await choose(user, "接收范围", "普通用户");
    field("关联主题帖", `https://wenyou.site/threads/${threadId}`);
    await user.click(button("预览通知"));
    expect(actions.preview.mutateAsync).toHaveBeenCalledWith({ ...role, ...target });
    expect(screen.getByRole("link", { name: thread.title })).toHaveAttribute("href", `/threads/${threadId}`);
    expect(screen.getByText("预计 2 人")).toBeVisible();
    expect(actions.create.mutateAsync).not.toHaveBeenCalled();
    await user.click(button("返回编辑"));
    expect(screen.queryByRole("button", { name: "确认发送" })).toBeNull();
    field("正文", "改为明日");
    await user.click(button("预览通知"));
    expect(screen.getByText("改为明日")).toBeVisible();
    const submit = button("确认发送");
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(actions.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(actions.create.mutateAsync).toHaveBeenCalledWith({
      title: "活动", content: "改为明日", audience: role, scheduledAt: expect.any(String), ...target,
    });
    await user.click(button("新建通知"));
    expect(screen.getByLabelText("关联主题帖")).toHaveValue("");
    expect(screen.getByLabelText("标题")).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "接收范围" })).toHaveTextContent("选择接收范围");
  });

  it("已过期时间不发送，预览无目标或目标错配时不得进入确认", async () => {
    const user = await compose();
    await choose(user, "接收范围", "管理组");
    await choose(user, "发送方式", "定时发送");
    field("发送时间", "2020-01-01T12:00");
    field("关联主题帖", threadId);
    await user.click(button("预览通知"));
    expect(screen.getByLabelText("发送时间")).toHaveAttribute("aria-invalid", "true");
    expect(actions.preview.mutateAsync).not.toHaveBeenCalled();
    field("发送时间", "2050-01-01T12:00");
    for (const result of [{ recipientCount: 1 }, { recipientCount: 1, thread: { ...thread, id: userId } }]) {
      actions.preview.mutateAsync.mockResolvedValueOnce(result);
      await user.click(button("预览通知"));
      expect(screen.getByLabelText("关联主题帖")).toHaveAttribute("aria-invalid", "true");
      expect(actions.create.mutateAsync).not.toHaveBeenCalled();
    }
    await user.click(button("预览通知"));
    await user.click(button("确认定时发送"));
    expect(actions.create.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      audience: { roles: ["ADMIN", "SUPER_ADMIN"] }, scheduledAt: new Date("2050-01-01T12:00").toISOString(),
    }));
  });

  it("指定用户即时发送隔离于计划，移除后不可提交，预览和确认均传去重的同一收件人", async () => {
    hooks.useAdminUsers.mockReturnValue({ data: { items: [{ id: userId, username: "小明", email: "private@example.test" }] } });
    const user = await compose();
    await choose(user, "接收范围", "普通用户");
    await choose(user, "发送方式", "定时发送");
    await choose(user, "接收范围", "指定用户");
    expect(screen.queryByLabelText("发送时间")).toBeNull();
    await user.click(button("预览通知"));
    expect(screen.getByLabelText("收件人")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("收件人")).toHaveFocus();
    expect(actions.previewDirect.mutateAsync).not.toHaveBeenCalled();
    field("收件人", "小明");
    await user.click(await screen.findByRole("button", { name: "添加 小明" }));
    expect(screen.getByLabelText("收件人")).toHaveFocus();
    expect(screen.getByLabelText("收件人")).toHaveValue("");
    expect(screen.queryByRole("list", { name: "匹配用户" })).toBeNull();
    field("收件人", "小明");
    expect(await screen.findByRole("button", { name: "已选 小明" })).toBeDisabled();
    expect(screen.queryByText("private@example.test")).toBeNull();
    await user.click(button("移除 小明"));
    await user.click(button("预览通知"));
    expect(actions.previewDirect.mutateAsync).not.toHaveBeenCalled();
    await user.click(button("添加 小明"));
    field("关联主题帖", threadId);
    await user.click(button("预览通知"));
    const direct = { content: "报名通知", payload: { title: "活动" }, recipientIds: [userId], threadId };
    expect(actions.previewDirect.mutateAsync).toHaveBeenCalledWith(direct);
    expect(screen.getByText("小明")).toBeVisible();
    await user.click(button("确认发送"));
    expect(actions.sendDirect.mutateAsync).toHaveBeenCalledWith(direct);
    expect(actions.create.mutateAsync).not.toHaveBeenCalled();
    expect(actions.preview.mutateAsync).not.toHaveBeenCalled();
    expect(await screen.findByRole("table", { name: "即时发送记录" })).toBeVisible();
  });

  it("指定用户选帖后返回编辑，清除即能粘贴，预览和发送被拒时定位新表单的关联主题", async () => {
    hooks.useAdminUsers.mockReturnValue({ data: { items: [{ id: userId, username: "小明" }] } });
    hooks.useAdminContent.mockReturnValue({ data: { items: [
      { ...thread, type: "thread", author: { username: "小张" } },
    ] } });
    const user = await compose();
    const input = () => screen.getByRole("textbox", { name: "关联主题帖" });
    await choose(user, "接收范围", "指定用户");
    field("关联主题帖", "报名");
    const choice = await screen.findByRole("button", { name: "开放报名 小张" });
    choice.focus();
    await user.keyboard("{Enter}");
    expect(input()).toHaveFocus();
    field("收件人", "小明");
    await user.click(await screen.findByRole("button", { name: "添加 小明" }));
    await user.click(button("预览通知"));
    await user.click(button("返回编辑"));
    expect(input()).toHaveValue(thread.title);
    const clear = button("清除关联主题帖");
    clear.focus();
    fireEvent.click(clear);
    expect(input()).toHaveFocus();
    const link = `https://wenyou.site/threads/${threadId}`;
    await user.paste(link);
    expect(input()).toHaveValue(link);

    actions.previewDirect.mutateAsync.mockRejectedValueOnce({ code: 40402 });
    await user.click(button("预览通知"));
    expect(input()).toHaveAccessibleDescription(/主题帖不可用/);
    expect(input()).toHaveFocus();
    expect(actions.sendDirect.mutateAsync).not.toHaveBeenCalled();

    await user.click(button("预览通知"));
    actions.sendDirect.mutateAsync.mockRejectedValueOnce({ code: 40402 });
    await user.click(button("确认发送"));
    expect(input()).toHaveAccessibleDescription(/主题帖不可用/);
    expect(input()).toHaveFocus();
    expect(button("移除 小明")).toBeVisible();
    button("清除关联主题帖").focus();
    await user.keyboard("{Enter}");
    await user.paste(link);
    expect(input()).toHaveValue(link);
    expect(actions.sendDirect.mutateAsync).toHaveBeenCalledTimes(1);
    expect(actions.create.mutateAsync).not.toHaveBeenCalled();
  });

  it("指定收件人预览失效时阻止误发，切换范围清除收件人", async () => {
    hooks.useAdminUsers.mockReturnValue({ data: { items: [{ id: userId, username: "小明" }] } });
    const user = await compose();
    await choose(user, "接收范围", "指定用户");
    field("收件人", "小明");
    await user.click(await screen.findByRole("button", { name: "添加 小明" }));
    actions.previewDirect.mutateAsync.mockResolvedValueOnce({ recipientCount: 0 });
    await user.click(button("预览通知"));
    expect(screen.getByLabelText("收件人")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("收件人")).toHaveFocus();
    expect(actions.sendDirect.mutateAsync).not.toHaveBeenCalled();
    await choose(user, "接收范围", "全站所有账号");
    await choose(user, "接收范围", "指定用户");
    expect(screen.queryByRole("button", { name: "移除 小明" })).toBeNull();
  });

  it("服务端拒绝后保留输入，未知错误提示核对记录，重新提交前重新预览", async () => {
    const user = await compose();
    await choose(user, "接收范围", "全站所有账号");
    actions.preview.mutateAsync.mockResolvedValue({ recipientCount: 8 });
    await user.click(button("预览通知"));
    expect(actions.preview.mutateAsync).toHaveBeenCalledWith({});
    expect(screen.getByText("全站所有账号")).toBeVisible();
    actions.create.mutateAsync.mockRejectedValueOnce(new Error("SQL internal"));
    await user.click(button("确认发送"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/核对.*记录/);
    expect(screen.queryByText(/SQL/)).toBeNull();
    expect(screen.getByLabelText("标题")).toHaveValue(" 活动 ");
    expect(button("预览通知")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "确认发送" })).toBeNull();
    await user.click(button("预览通知"));
    actions.create.mutateAsync.mockRejectedValueOnce({ code: 40001, message: "标题长度错误" });
    await user.click(button("确认发送"));
    expect(screen.getByLabelText("标题")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("标题")).toHaveFocus();
  });

  it("后台失败可重试，过滤切换时不展示旧记录供误操作", async () => {
    const refetch = vi.fn();
    hooks.useNotificationCampaigns.mockReturnValue({ isError: true, refetch, data: { items: [campaign] } });
    const user = openPage();
    await user.click(button("重试"));
    expect(refetch).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "取消" })).toBeNull();
  });

  it("仅用标题搜索公开主题，键盘明确选择，换词清空旧候选，站外链接不传给检索", async () => {
    hooks.useAdminContent.mockReturnValue({ data: { items: [
      { ...thread, type: "thread", author: { username: "小张" } },
      { ...thread, title: "隐藏报名", type: "thread", hidden: true, author: { username: "小张" } },
    ] } });
    const user = await compose();
    await choose(user, "接收范围", "普通用户");
    field("关联主题帖", "报名");
    const choice = await screen.findByRole("button", { name: "开放报名 小张" });
    expect(screen.queryByText("隐藏报名")).toBeNull();
    expect(hooks.useAdminContent).toHaveBeenCalledWith({ type: "thread", status: "ACTIVE", q: "报名", limit: 20 });
    choice.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("关联主题帖")).toHaveValue(thread.title);
    await user.click(button("预览通知"));
    expect(actions.preview.mutateAsync).toHaveBeenCalledWith({ ...target, ...role });
    await user.click(button("返回编辑"));
    expect(screen.getByLabelText("关联主题帖")).toHaveValue(thread.title);
    await user.click(button("清除关联主题帖"));
    expect(screen.getByLabelText("关联主题帖")).toHaveValue("");
    field("关联主题帖", "报名");
    await screen.findByRole("button", { name: "开放报名 小张" });
    field("关联主题帖", "https://evil.invalid/?key=hidden");
    expect(screen.queryByRole("button", { name: "开放报名 小张" })).toBeNull();
    expect(hooks.useAdminContent.mock.calls.every(([filter]) => filter.q === "报名")).toBe(true);
  });

  it.each(["?post", "?subthread", "/posts/ck106mv4f000001l9b8nf6s96/replies?post"])(
    "复制链接 %s 须手动关联，只核对所属主题", async suffix => {
      const user = await compose();
      await choose(user, "接收范围", "普通用户");
      const link = `https://wenyou.site/threads/${threadId}${suffix}=ck106mv4f000001l9b8nf6s95`;
      field("关联主题帖", link);
      await user.click(button("预览通知"));
      expect(actions.preview.mutateAsync).not.toHaveBeenCalled();
      expect(screen.getByLabelText("关联主题帖")).toHaveValue(link);
      button("关联所在主题帖").focus();
      await user.keyboard("{Enter}");
      expect(screen.getByLabelText("关联主题帖")).toHaveValue(threadId);
      expect(screen.getByLabelText("关联主题帖")).toHaveFocus();
      expect(screen.queryByRole("button", { name: "关联所在主题帖" })).toBeNull();
      await user.click(button("预览通知"));
      await waitFor(() => expect(actions.preview.mutateAsync).toHaveBeenCalledWith({ ...role, ...target }));
      expect(screen.getByRole("link", { name: thread.title })).toHaveAttribute("href", `/threads/${threadId}`);
      expect(hooks.useAdminContent).not.toHaveBeenCalled();
    },
  );

  it("输入普通标题未选定时提示选帖，绝不按无主题发送", async () => {
    const user = await compose();
    await choose(user, "接收范围", "普通用户");
    field("关联主题帖", "今晚读什么？");
    await user.click(button("预览通知"));
    await screen.findByText("请从结果中选择主题帖");
    expect(actions.preview.mutateAsync).not.toHaveBeenCalled();
  });

  it.each(["V2.1 更新", "答疑: 登录"])("主题词允许常用版本号和冒号：%s", async value => {
    await compose();
    field("关联主题帖", value);
    await waitFor(() => expect(hooks.useAdminContent).toHaveBeenCalledWith({
      type: "thread", status: "ACTIVE", q: value, limit: 20,
    }));
  });

  it("取消前必须确认，驳回确认不触发写入", async () => {
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [campaign] } });
    const user = openPage();
    support.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const cancel = button("取消");
    await user.click(cancel);
    expect(actions.cancel.mutateAsync).not.toHaveBeenCalled();
    await user.click(cancel);
    expect(actions.cancel.mutateAsync).toHaveBeenCalledWith("campaign");
  });

  it("计划详情打开才按编号核对当前公开标题，不暴露旧链接", async () => {
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [{ ...campaign, ...target }] } });
    hooks.useAdminContent.mockReturnValue({ data: { items: [{ type: "thread", ...thread, title: "本期新主题" }] } });
    const user = openPage();
    expect(hooks.useAdminContent).not.toHaveBeenCalled();
    await user.click(button("详情"));
    expect(hooks.useAdminContent.mock.calls[0][0]).toEqual({ type: "thread", status: "ACTIVE", id: threadId });
    const link = screen.getByRole("link", { name: "本期新主题" });
    expect(link).toHaveAttribute("href", `/threads/${threadId}`);
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByText(new RegExp(threadId))).toBeNull();
  });

  it.each([
    ["无内容", []], ["已隐藏", [{ ...thread, type: "thread", hidden: true }]],
    ["上级隐藏", [{ ...thread, type: "thread", parentHidden: true }]],
    ["编号不符", [{ ...thread, type: "thread", id: "other" }]],
    ["对象类型不符", [{ ...thread, type: "post" }]],
  ])("计划详情不向不可用的目标导航 %s", async (_, items) => {
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [{ ...campaign, ...target }] } });
    hooks.useAdminContent.mockReturnValue({ data: { items } });
    const user = openPage();
    await user.click(button("详情"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("主题帖不可用")).toBeVisible();
    expect(dialog.queryByRole("link")).toBeNull();
    expect(dialog.getByText(campaign.content)).toBeVisible();
  });

  it("计划详情不把异常的历史目标当作编号或地址", async () => {
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [{
      ...campaign, ...target, destinationId: `/threads/${threadId}`,
    }] } });
    const user = openPage();
    await user.click(button("详情"));
    expect(screen.getByText("主题帖不可用")).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
    expect(hooks.useAdminContent).not.toHaveBeenCalled();
  });

  it.each([{ isPlaceholderData: true }, { isFetching: true }])("计划详情重新核对时不展示缓存目标", async flags => {
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [{ ...campaign, ...target }] } });
    hooks.useAdminContent.mockReturnValue({ data: { items: [{ type: "thread", ...thread }] }, ...flags });
    const user = openPage();
    await user.click(button("详情"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("status")).toHaveTextContent("正在核对主题帖");
    expect(dialog.queryByRole("link")).toBeNull();
  });

  it("即时详情核对失败允许重试，核实无标题时不展示随机编号", async () => {
    hooks.useDirectNotificationHistory.mockReturnValue({ data: {
      items: [{ id: "direct", payload: { title: "即发通知" }, content: "已投递", threadId,
        user: { username: "听风" }, createdAt: "2026-12-01T10:00:00Z" }], meta: { hasMore: false },
    } });
    const refetch = vi.fn();
    hooks.useAdminContent.mockReturnValue({ isError: true, data: { items: [{ ...thread, type: "thread" }] }, refetch });
    const user = openPage();
    await user.click(screen.getByRole("tab", { name: "即时记录" }));
    expect(hooks.useAdminContent).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "详情" }));
    expect(screen.queryByRole("link")).toBeNull();
    const alert = within(screen.getByRole("alert"));
    await user.click(alert.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    await user.click(button("关闭通知详情"));
    hooks.useAdminContent.mockReturnValue({ data: { items: [{ ...thread, type: "thread", title: null }] } });
    await user.click(button("详情"));
    expect(screen.getByRole("link", { name: "查看主题帖" })).toHaveAttribute("href", `/threads/${threadId}`);
    expect(screen.queryByText(new RegExp(threadId))).toBeNull();
  });

  it("缺少创建人和旧计划的可选字段时仍可查看完整正文", async () => {
    hooks.useNotificationCampaigns.mockReturnValue({ data: { items: [{ ...campaign, createdBy: undefined, audience: undefined }] } });
    const user = openPage();
    await user.click(button("详情"));
    expect(within(screen.getByRole("dialog")).getByText(campaign.content)).toBeVisible();
    expect(hooks.useAdminContent).not.toHaveBeenCalled();
  });
});
