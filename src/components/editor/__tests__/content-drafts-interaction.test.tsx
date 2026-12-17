import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { draftStateFromDrafts, type DraftItem } from "@/api/hooks/use-content-drafts";
import { queryKeys } from "@/api/query-keys";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { createQueryWrapper } from "@/test/query-client";
import { ContentDraftsPanel } from "../content-drafts-panel";

const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }));
const notice = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: api }));
vi.mock("sonner", () => ({ toast: notice }));

const first: DraftItem = {
  id: "draft-1", userId: "author", slot: 1, content: "第一版", version: 1,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
const fresh = { ...first, content: "另一台设备的新正文", version: 2 };
const reply = (data: unknown) => ({ data: { data } });
const state = (...drafts: DraftItem[]) => reply(draftStateFromDrafts(drafts));
type Props = ComponentProps<typeof ContentDraftsPanel>;

function show(options: Partial<Props> = {}) {
  const { Wrapper, client } = createQueryWrapper();
  const props = {
    open: true,
    onRestore: vi.fn(),
    onClose: vi.fn(),
    onAutoSaveChange: vi.fn(),
    initialContent: "",
    ...options,
  };
  const panel = (changes: Partial<Props>) => (
    <ConfirmProvider><ContentDraftsPanel {...props} {...changes} /></ConfirmProvider>
  );
  const view = render(panel({}), { wrapper: Wrapper });
  return {
    ...props,
    client,
    unmount: view.unmount,
    update: (changes: Partial<Props>) => view.rerender(panel(changes)),
  };
}

const restore = () => screen.findByRole("button", { name: "恢复" });
const toggle = () => screen.getByRole("switch", { name: "自动保存到草稿 1" });
const quick = () => screen.findByRole("button", { name: "保存到空闲位" });

beforeEach(() => {
  vi.resetAllMocks();
  api.GET.mockResolvedValue(state(first));
});
afterEach(cleanup);

test("点击恢复从新快照读取正文、授权图片和音频，旧列表只用于定位", async () => {
  const { onRestore, onClose } = show();
  const button = await restore();
  const mediaDisplays: DraftItem["mediaDisplays"] = [{
    sourceUrl: "https://example.test/a", display: {
      url: "https://example.test/b", contentType: "image/webp", width: 10, height: 20,
      bytes: 150, animated: false, frameCount: 1, durationMs: 0, loopCount: 1,
    },
  }];
  const mediaAudios: DraftItem["mediaAudios"] = [{
    sourceUrl: "https://example.test/o", mediaId: "audio", contentType: "audio/mpeg", size: 1024, durationMs: 2000,
  }];
  api.GET.mockResolvedValue(state({ ...fresh, mediaDisplays, mediaAudios }));
  await userEvent.setup().click(button);
  await waitFor(() => expect(onRestore).toHaveBeenCalledOnce());
  expect(onRestore).toHaveBeenCalledWith({ content: fresh.content, mediaDisplays, mediaAudios });
  expect(onClose).toHaveBeenCalledOnce();
  expect(api.GET).toHaveBeenCalledTimes(2);
  expect(api.GET.mock.calls.map(([path]) => path)).toEqual(["/api/v1/drafts/state", "/api/v1/drafts/state"]);
});

test.each([
  ["已删除", state()],
  ["同槽位已被重建", state({ ...fresh, id: "another" })],
  ["槽位已改变", state({ ...fresh, slot: 2 })],
  ["草稿归属变化", state({ ...fresh, userId: "other-user" })],
  ["重新读取失败", { error: new Error("offline") }],
])("%s 时拒绝用缓存回填", async (_, response) => {
  const { onRestore, onClose } = show();
  const button = await restore();
  api.GET.mockResolvedValue(response);
  await userEvent.setup().click(button);
  expect(onRestore).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await waitFor(() => expect(notice.error).toHaveBeenCalled());
});

test.each(["继续输入", "组词", "关闭", "卸载"])("请求等待期间%s，旧结果不得恢复", async mode => {
  let text: string | null = "";
  const { update, unmount, onRestore, onClose } = show({ flush: () => text });
  const button = await restore();
  const pending = Promise.withResolvers<ReturnType<typeof state>>();
  api.GET.mockReturnValue(pending.promise);
  fireEvent.click(button);
  fireEvent.click(button);
  expect(onRestore).not.toHaveBeenCalled();
  expect(api.GET).toHaveBeenCalledTimes(2);
  if (mode === "继续输入") text = "后来输入";
  if (mode === "组词") text = null;
  if (mode === "关闭") update({ open: false });
  if (mode === "卸载") unmount();
  await act(async () => { pending.resolve(state(fresh)); await pending.promise; });
  expect(onRestore).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("有缓存时刷新失败，不能拿旧版本开启自动保存", async () => {
  const { onAutoSaveChange } = show();
  await restore();
  api.GET.mockResolvedValue({ error: new Error("offline") });
  await userEvent.setup().click(toggle());
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(onAutoSaveChange).not.toHaveBeenCalled();
  expect(await screen.findByRole("button", { name: "重试" })).toBeInTheDocument();
});

test("确认期间 Escape 只取消替换，保留托盘和当前输入", async () => {
  const { onRestore, onClose } = show({ initialContent: "正在编辑" });
  const user = userEvent.setup();
  await user.click(await restore());
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByRole("button", { name: "覆盖并恢复" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(onRestore).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  const trigger = await restore();
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});

test("一次快速保存只创建一份，不传 slot，按返回的槽位 1 联动自动保存", async () => {
  api.GET.mockResolvedValue(state());
  const initialContent = "  待保存  \n";
  const { onAutoSaveChange, client } = show({ initialContent, autoSaveEnabled: true });
  const button = await quick();
  const pending = Promise.withResolvers<ReturnType<typeof reply>>();
  api.POST.mockReturnValue(pending.promise);
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(api.POST).toHaveBeenCalledOnce());
  expect(button).toBeDisabled();
  expect(api.POST).toHaveBeenCalledWith("/api/v1/drafts", { body: {
    content: initialContent, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  } });
  api.GET.mockResolvedValue(state(fresh));
  await act(async () => { pending.resolve(reply(fresh)); await pending.promise; });
  await waitFor(() => expect(onAutoSaveChange).toHaveBeenCalledWith(true, { id: fresh.id, version: fresh.version }, initialContent));
  expect(client.getQueryData(queryKeys.draftState)).toEqual(draftStateFromDrafts([fresh]));
});

test("快速保存网络响应丢失，原样重试复用 UUID，成功后再存使用新 UUID", async () => {
  const next = { ...fresh, id: "second", slot: 2 };
  api.POST.mockRejectedValueOnce(new Error("断线")).mockResolvedValue(reply(next));
  show({ initialContent: next.content });
  const user = userEvent.setup();
  await user.click(await quick());
  await waitFor(() => expect(notice.error).toHaveBeenCalledOnce());
  await user.click(await quick());
  await waitFor(() => expect(notice.success).toHaveBeenCalledOnce());
  await user.click(await quick());
  await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(3));
  const [a, b, c] = api.POST.mock.calls.map(([, args]) => args.body.clientRequestId);
  expect(b).toBe(a);
  expect(c).not.toBe(a);
});

test("已满时不展示快速保存，仍可手动覆盖已有槽位", async () => {
  api.GET.mockResolvedValue(state(...Array.from({ length: 5 }, (_, i) => ({ ...first, id: String(i), slot: i + 1 }))));
  show({ initialContent: "非空" });
  expect(await screen.findByText("5/5")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "保存到空闲位" })).toBeNull();
  expect(screen.getByRole("button", { name: "覆盖草稿 5" })).toBeEnabled();
});

test("刷新响应缺少原子状态时不能当作空位自动接管", async () => {
  const { onAutoSaveChange } = show();
  await restore();
  api.GET.mockResolvedValue({ data: undefined });
  await userEvent.setup().click(toggle());
  expect(onAutoSaveChange).not.toHaveBeenCalled();
  expect(await screen.findByRole("button", { name: "重试" })).toBeInTheDocument();
});

test.each(["恢复", "覆盖", "自动保存"])("确认%s时继续输入，保留现场且不发起写入", async action => {
  let text = "我自己的内容";
  const { onAutoSaveChange, onRestore, onClose } = show({ initialContent: text, flush: () => text });
  const user = userEvent.setup();
  const restoreButton = await restore();
  await user.click(action === "恢复" ? restoreButton
    : action === "自动保存" ? toggle() : screen.getByRole("button", { name: "覆盖草稿 1" }));
  const dialog = await screen.findByRole("alertdialog");
  text += "。";
  await user.click(within(dialog).getByRole("button", { name: action === "自动保存" ? "开启" : /覆盖/ }));
  await waitFor(() => expect(notice.error).toHaveBeenCalledOnce());
  expect(onAutoSaveChange).not.toHaveBeenCalled();
  expect(onRestore).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(api.PATCH).not.toHaveBeenCalled();
});

test.each(["恢复", "自动保存"])("确认%s时窗口聚焦刷新了新版本，放弃旧快照", async action => {
  const { client, onRestore, onAutoSaveChange, onClose } = show({ initialContent: "编辑中" });
  const user = userEvent.setup();
  const restoreButton = await restore();
  await user.click(action === "恢复" ? restoreButton : toggle());
  const dialog = await screen.findByRole("alertdialog");
  api.GET.mockResolvedValue(state(fresh));
  await act(async () => { await client.refetchQueries({ queryKey: queryKeys.draftState }); });
  await user.click(within(dialog).getByRole("button", { name: action === "自动保存" ? "开启" : /覆盖/ }));
  expect(onRestore).not.toHaveBeenCalled();
  expect(onAutoSaveChange).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(notice.error).toHaveBeenCalledOnce();
});

test("开启自动保存前确认接管最新版本，父组件重渲染不额外请求", async () => {
  const { update, onAutoSaveChange } = show({ initialContent: "新正文" });
  const user = userEvent.setup();
  await restore();
  update({ initialContent: "新正文 2", onClose: vi.fn() });
  api.GET.mockResolvedValue(state(fresh));
  await user.click(toggle());
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "开启" }));
  expect(onAutoSaveChange).toHaveBeenCalledWith(true, { id: fresh.id, version: fresh.version }, "新正文 2");
  expect(api.GET).toHaveBeenCalledTimes(2);
});

test("旧确认框在托盘关闭后不能发出删除", async () => {
  const { update, onAutoSaveChange } = show({ autoSaveEnabled: true });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "删除草稿" }));
  const dialog = await screen.findByRole("alertdialog", { name: "删除草稿 1？" });
  expect(dialog).toHaveAccessibleDescription("删除后无法恢复，自动保存也将关闭。当前正文不变。");
  update({ open: false });
  await user.click(within(dialog).getByRole("button", { name: "删除" }));
  expect(api.DELETE).not.toHaveBeenCalled();
  expect(onAutoSaveChange).not.toHaveBeenCalled();
});

test("编辑器拒绝不兼容正文时保留托盘，允许重试", async () => {
  const onRestore = vi.fn().mockReturnValue(false);
  const { onClose } = show({ onRestore });
  const user = userEvent.setup();
  await user.click(await restore());
  expect(onRestore).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(await restore()).toBeEnabled();
});

test.each([
  ["恢复", "恢复草稿 3？", "仅替换正文。", "覆盖并恢复"],
  ["覆盖草稿 3", "覆盖草稿 3？", "将用当前正文替换此草稿。", "确认覆盖"],
  ["删除草稿", "删除草稿 3？", "删除后无法恢复。当前正文不变。", "删除"],
])("%s 确认框标明实际槽位与后果，取消后保留输入", async (button, title, description, confirmLabel) => {
  api.GET.mockResolvedValue(state({ ...first, slot: 3 }));
  const { onRestore, onAutoSaveChange } = show({ initialContent: "当前正文", autoSaveEnabled: true });
  const user = userEvent.setup();
  const trigger = await screen.findByRole("button", { name: button });
  await user.click(trigger);
  const dialog = await screen.findByRole("alertdialog", { name: title });
  expect(dialog).toHaveAccessibleDescription(description);
  expect(within(dialog).getByRole("button", { name: confirmLabel })).toBeEnabled();
  await user.click(within(dialog).getByRole("button", { name: "取消" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(onRestore).not.toHaveBeenCalled();
  expect(onAutoSaveChange).not.toHaveBeenCalled();
  expect(api.PATCH).not.toHaveBeenCalled();
  expect(api.DELETE).not.toHaveBeenCalled();
});

test.each([
  ["", "idle", "修改正文时将自动覆盖草稿 1。"],
  ["正在输入", "idle", "修改正文时将自动覆盖草稿 1。"],
  ["正在输入", "error", "将用当前正文覆盖草稿 1。"],
  [first.content, "error", "修改正文时将自动覆盖草稿 1。"],
  ["   ", "error", "修改正文时将自动覆盖草稿 1。"],
] as const)("接管已有草稿 1 时说明何时覆盖，当前正文为 %s，状态 %s", async (initialContent, autoSaveStatus, description) => {
  const { onAutoSaveChange } = show({ initialContent, autoSaveStatus });
  await restore();
  const user = userEvent.setup();
  await user.click(toggle());
  const dialog = await screen.findByRole("alertdialog", { name: "开启自动保存？" });
  expect(dialog).toHaveAccessibleDescription(description);
  expect(within(dialog).getByRole("button", { name: "开启" })).toBeEnabled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(toggle()).toHaveFocus());
  expect(onAutoSaveChange).not.toHaveBeenCalled();
});
