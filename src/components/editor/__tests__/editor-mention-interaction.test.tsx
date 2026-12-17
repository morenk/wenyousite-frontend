import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { MilkdownEditor } from "@/components/editor/milkdown-editor-core";
import { queryKeys } from "@/api/query-keys";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/api/hooks/use-save-draft", () => ({ useSaveDraft: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const users = ["a", "b"].map((suffix) => ({
  id: "u1",
  username: "同名",
  candidateKey: "RP:c00000000000000000000000" + suffix,
  mentionLabel: "同名",
  mentionHref: "/users/u1?rpIdentityId=c00000000000000000000000" + suffix,
  avatar: null,
  relation: "PLAYER",
}));
const candidates = {
  data: { users, canMentionAllPlayers: false },
  isFetching: false,
  isError: false,
  userMentionsUnavailable: false,
  refetch: vi.fn(),
};

vi.mock("@/api/hooks/use-mention-candidates", () => ({ useMentionCandidates: () => candidates }));
beforeEach(() => {
  candidates.data = { users, canMentionAllPlayers: false };
  candidates.isFetching = false;
  candidates.isError = false;
  candidates.userMentionsUnavailable = false;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
afterAll(async () => {
  // Milkdown 7 的 ctx 原生定时器到期后再退出 happy-dom。
  await new Promise(resolve => setTimeout(resolve, 3100));
});

async function frame() {
  await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
}

function place(editor: HTMLElement, offset: number) {
  editor.focus();
  const selection = window.getSelection()!;
  selection.collapse(editor.querySelector("p")!.firstChild!, offset);
  document.dispatchEvent(new Event("selectionchange"));
}

async function mount(content = "前 @", offset = content.length) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.meta, {
    markdownContractVersion: 6,
    capabilities: { roleMentionsV6Supported: true, roleMentionsV6WriteEnabled: true },
  });
  const change = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <input aria-label="标题" />
      <MilkdownEditor threadId="thread" defaultValue={content} ariaLabel="楼层正文" onChange={change} />
    </QueryClientProvider>,
  );
  const editor = await waitFor(() => {
    const element = view.container.querySelector<HTMLElement>(".ProseMirror");
    expect(element).toBeInTheDocument();
    return element!;
  });
  place(editor, offset);
  fireEvent.keyUp(editor, { key: "@" });
  await frame();
  const saved = () => change.mock.calls.at(-1)?.[0] as string | undefined;
  return { ...view, editor, saved };
}

function menu() {
  return screen.queryByRole("listbox", { name: "艾特候选" });
}
async function option() {
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
  return screen.getAllByRole("option")[1]!;
}

test.each(["ready", "pending", "failed", "empty", "unavailable"])("Escape 完整按键关闭 %s，松键、滚动和窗口变化不重开", async status => {
  candidates.isFetching = status === "pending";
  candidates.isError = status === "failed";
  candidates.userMentionsUnavailable = status === "unavailable";
  if (status === "empty" || status === "unavailable") candidates.data.users = [];
  const { editor } = await mount();
  await waitFor(() => expect(menu()).toBeVisible());
  fireEvent.keyDown(editor, { key: "Escape", keyCode: 27 });
  fireEvent.keyUp(editor, { key: "Escape", keyCode: 27 });
  fireEvent.scroll(window);
  fireEvent.resize(window);
  await frame();
  expect(menu()).toBeNull();
  expect(editor.textContent).toBe("前 @");
});

test.each(["Enter", "Tab"])("以 %s 选择第二个同名目标，复用空格，保存重开与撤销独立", async key => {
  const { editor, saved, unmount } = await mount("前 @ 后", 3);
  const target = await option();
  fireEvent.keyDown(editor, { key: "ArrowDown", keyCode: 40 });
  expect(target).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(editor, { key, keyCode: key === "Enter" ? 13 : 9 });
  fireEvent.keyUp(editor, { key });
  await frame();
  const href = users[1]!.mentionHref;
  expect(editor.querySelector("a")).toHaveAttribute("href", href);
  expect(editor.textContent).toBe("前 @同名 后");
  expect(menu()).toBeNull();
  await waitFor(() => expect(saved()).toBe("前 [@同名](" + href + ") 后"));
  const markdown = saved()!;
  fireEvent.keyDown(editor, { ctrlKey: true, key: "z", keyCode: 90 });
  expect(editor.textContent).toBe("前 @ 后");
  fireEvent.keyDown(editor, { ctrlKey: true, shiftKey: true, key: "z", keyCode: 90 });
  expect(editor.querySelector("a")).toHaveAttribute("href", href);
  unmount();
  const reopened = await mount(markdown, 0);
  expect(reopened.editor.querySelector("a")).toHaveAttribute("href", href);
});

test("光标变化后马上点旧候选不会改写原位置", async () => {
  const { editor } = await mount();
  const target = await option();
  place(editor, 1);
  expect(window.getSelection()?.anchorOffset).toBe(1);
  fireEvent.mouseDown(target);
  fireEvent.click(target);
  await frame();
  expect(editor.textContent).toBe("前 @");
  expect(menu()).toBeNull();
});

test("正文失焦不遮住其他输入，再次输入可查新词", async () => {
  const { editor } = await mount();
  await option();
  screen.getByRole("textbox", { name: "标题" }).focus();
  await frame();
  expect(menu()).toBeNull();
  fireEvent.scroll(window);
  await frame();
  expect(menu()).toBeNull();
  place(editor, 3);
  await option();
});

test.each(["pending", "failed"])("缓存候选在 %s 时不可由键盘确认", async state => {
  candidates.isFetching = state === "pending";
  candidates.isError = state === "failed";
  const { editor } = await mount();
  await waitFor(() => expect(menu()).toBeVisible());
  expect(screen.queryByRole("option")).toBeNull();
  fireEvent.keyDown(editor, { key: "Tab", keyCode: 9 });
  expect(editor.textContent).toBe("前 @");
  expect(editor.querySelector("a")).toBeNull();
});

test("组合输入中点选旧身份无效，结束后可明确点选", async () => {
  const { editor } = await mount();
  const target = await option();
  fireEvent.compositionStart(editor);
  fireEvent.mouseDown(target);
  fireEvent.click(target);
  expect(editor.textContent).toBe("前 @");
  fireEvent.compositionEnd(editor);
  await frame();
  const current = await option();
  fireEvent.mouseDown(current);
  fireEvent.click(current);
  await waitFor(() => expect(editor.querySelector("a")).toHaveAttribute("href", users[1]!.mentionHref));
});

test("全体玩家仅插一次，原菜单不会被内容同步与滚动唤回", async () => {
  candidates.data = { users: [], canMentionAllPlayers: true };
  const { editor } = await mount("前 @ 后", 3);
  const target = await screen.findByRole("option", { name: /全体玩家/ });
  fireEvent.mouseDown(target);
  fireEvent.click(target);
  fireEvent.scroll(window);
  await frame();
  expect(editor.textContent).toBe("前 @全体玩家 后");
  expect(menu()).toBeNull();
});

test("关闭后粘贴新名称恢复候选，确认不会吞并相邻输入的撤销", async () => {
  const { editor } = await mount("前，@");
  await option();
  fireEvent.keyDown(editor, { key: "Escape", keyCode: 27 });
  const paste = (text: string) => fireEvent.paste(editor, {
    clipboardData: { types: ["text/plain"], files: [], getData: (type: string) => type === "text/plain" ? text : "" },
  });
  paste("同");
  await option();
  fireEvent.keyDown(editor, { key: "Enter", keyCode: 13 });
  expect(editor.textContent).toBe("前，@同名 ");
  paste("后");
  expect(editor.textContent).toBe("前，@同名 后");
  const undo = () => fireEvent.keyDown(editor, { key: "z", keyCode: 90, ctrlKey: true });
  undo();
  expect(editor.textContent).toBe("前，@同名 ");
  undo();
  expect(editor.textContent).toBe("前，@同");
  undo();
  expect(editor.textContent).toBe("前，@");
});

test("Escape 后同一帧内删除再输入 @，最终位置相同也能发起新查询", async () => {
  const { editor } = await mount();
  await option();
  fireEvent.keyDown(editor, { key: "Escape", keyCode: 27 });
  expect(menu()).toBeNull();
  fireEvent.input(editor, { inputType: "deleteContentBackward" });
  fireEvent.input(editor, { inputType: "insertText", data: "@" });
  await option();
});

test("滚出可见编辑区时收起候选并禁用确认，滚回后按当前光标恢复", async () => {
  const { editor } = await mount();
  await option();
  const bounds = vi.spyOn(editor, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 500, 300, 160));
  fireEvent.scroll(editor);
  await frame();
  expect(menu()).toBeNull();
  expect(editor.textContent).toBe("前 @");
  bounds.mockRestore();
  fireEvent.scroll(editor);
  await option();
});
