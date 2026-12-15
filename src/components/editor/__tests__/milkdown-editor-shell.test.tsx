import { createRef, useImperativeHandle } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { ConfirmProvider } from "@/components/ui/confirm-provider";
import { MilkdownEditor } from "../milkdown-editor-core";
import type { MilkdownEditorHostProps } from "../milkdown-editor-host";
import type { EditorSubmissionHandle } from "../use-editor-submission";

const state = vi.hoisted(() => ({ uploading: false, composing: false, userId: "", get: vi.fn() }));
vi.mock("@/api/client", () => ({ apiClient: { GET: state.get } }));
vi.mock("@/api/hooks/use-api-meta", () => ({ useApiMeta: () => ({ data: { markdownContractVersion: 5 } }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: state.userId ? { id: state.userId } : null }) }));
vi.mock("@/api/hooks/use-save-draft", () => ({ useSaveDraft: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../milkdown-editor-host", () => ({ MilkdownEditorHost: function Host(props: MilkdownEditorHostProps) {
  useImperativeHandle(props.editorRef, () => ({ flush: () => "正文", isComposing: () => state.composing, hasPendingUpload: () => state.uploading }));
  return <div data-slot="milkdown-editor-footer-status">
    {props.onOpenDrafts && <button onClick={props.onOpenDrafts}>正文草稿</button>}
  </div>;
} }));
afterEach(() => {
  cleanup();
  state.uploading = false;
  state.composing = false;
  state.userId = "";
  state.get.mockReset();
});

test("上下文插槽与编辑宿主共用外框，位于宿主之前且缺省不占位", () => {
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><MilkdownEditor headerContent={<span>回复 #32 玛利亚</span>} /></QueryClientProvider>);
  const header = view.container.querySelector('[data-slot="milkdown-editor-header"]');
  expect(header).toHaveTextContent("回复 #32 玛利亚");
  expect(header?.nextElementSibling).toHaveAttribute("data-slot", "milkdown-editor-footer-status");
  view.rerender(<QueryClientProvider client={client}><MilkdownEditor /></QueryClientProvider>);
  expect(view.container.querySelector('[data-slot="milkdown-editor-header"]')).toBeNull();
});

test("共享页脚把业务操作放在字数右侧，可关闭高度调节", async () => {
  const view = render(<QueryClientProvider client={new QueryClient()}><MilkdownEditor defaultValue="正文" footerActions={<button>发布</button>} resizable={false} /></QueryClientProvider>);
  const action = await screen.findByRole("button", { name: "发布" });
  expect(action.previousElementSibling).toHaveTextContent("2/10000");
  expect(view.container.querySelector('[data-slot="milkdown-editor-footer-status"]')).toContainElement(action);
  expect(screen.queryByRole("separator", { name: "调整编辑器高度" })).not.toBeInTheDocument();
});
test("外部关闭与保存共用组词、音频上传保护，完成后才能离开", async () => {
  const ref = createRef<EditorSubmissionHandle>();
  render(<QueryClientProvider client={new QueryClient()}><MilkdownEditor defaultValue="正文" editorRef={ref} /></QueryClientProvider>);
  await waitFor(() => expect(ref.current?.canClose?.()).toBe(true));
  state.uploading = true;
  expect(ref.current?.canClose?.()).toBe(false);
  expect(ref.current?.flush()).toBeNull();
  state.uploading = false; state.composing = true;
  expect(ref.current?.canClose?.()).toBe(false);
  expect(ref.current?.flush()).toBeNull();
  state.composing = false;
  expect(ref.current?.canClose?.()).toBe(true);
  expect(ref.current?.flush()).toBe("正文");
});

test.each(["账号", "主题", "编辑目标"])("切换%s时不向新编辑器交付旧草稿结果", async mode => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onChange = vi.fn();
  const panel = (threadId: string, audioDraftKey: string) => (
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <MilkdownEditor threadId={threadId} audioDraftKey={audioDraftKey} onChange={onChange} />
      </ConfirmProvider>
    </QueryClientProvider>
  );
  const reply = { data: { data: {
    drafts: [{ id: "a", slot: 1, userId: "u", content: "旧目标草稿", version: 1, updatedAt: "2026-12-01T00:00:00Z" }],
    maxSlots: 5, usedSlots: 1, slots: [1],
  } } };
  const pending = Promise.withResolvers<typeof reply>();
  state.userId = "u";
  state.get.mockResolvedValue(reply);
  const view = render(panel("t1", "target1"));
  fireEvent.click(await screen.findByRole("button", { name: "正文草稿" }));
  const button = await screen.findByRole("button", { name: "恢复" });
  state.get.mockReturnValueOnce(pending.promise);
  fireEvent.click(button);
  expect(state.get).toHaveBeenCalledTimes(2);
  if (mode === "账号") state.userId = "u2";
  view.rerender(panel(mode === "主题" ? "t2" : "t1", mode === "编辑目标" ? "target2" : "target1"));
  await act(async () => { pending.resolve(reply); await pending.promise; });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(onChange).not.toHaveBeenCalledWith("旧目标草稿");
});
