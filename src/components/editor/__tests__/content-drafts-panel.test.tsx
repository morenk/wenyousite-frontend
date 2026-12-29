import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  drafts: vi.fn(),
  slots: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/api/hooks/use-content-drafts", () => ({
  useContentDrafts: () => ({ currentDraft: (draft: unknown) => draft, ...mocks.drafts() }),
}));
vi.mock("@/api/hooks/use-draft-slots", () => ({ useDraftSlots: mocks.slots }));
vi.mock("@/api/hooks/use-save-draft", () => ({ useSaveDraft: mocks.save }));
vi.mock("@/api/hooks/use-delete-content-draft", () => ({ useDeleteContentDraft: mocks.remove }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ContentDraftsPanel } from "@/components/editor/content-drafts-panel";

const draft = {
  id: "draft-1",
  userId: "user-1",
  slot: 1,
  content: "槽位正文",
  version: 2,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

function mutation(mutateAsync = vi.fn().mockResolvedValue(draft)) {
  return { isPending: false, mutateAsync };
}

function renderPanel(props: Partial<React.ComponentProps<typeof ContentDraftsPanel>> = {}) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ContentDraftsPanel open onClose={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
}

describe("ContentDraftsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.drafts.mockReturnValue({
      data: [draft],
      isLoading: false,
      error: undefined,
      refetch: vi.fn().mockResolvedValue({ data: [draft] }),
    });
    mocks.slots.mockReturnValue({ data: { usedSlots: 1, maxSlots: 5, slots: [1] } });
    mocks.save.mockReturnValue(mutation());
    mocks.remove.mockReturnValue(mutation(vi.fn().mockResolvedValue({ message: "草稿已删除" })));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("草稿预览隐藏合法对齐协议，恢复仍交付完整原文", async () => {
    const content = "经历：\n[wenyousite-align-v1-center]: #\n## 草稿标题";
    mocks.drafts.mockReturnValue({ data: [{ ...draft, content }], isLoading: false,
      refetch: vi.fn().mockResolvedValue({ data: [{ ...draft, content }] }) });
    const onRestore = vi.fn();
    renderPanel({ onRestore });
    expect(screen.getByRole("region", { name: "正文草稿" })).toHaveTextContent("经历： 草稿标题");
    expect(screen.getByRole("region", { name: "正文草稿" }).textContent).not.toContain("wenyousite-align");
    await userEvent.setup().click(screen.getByText("恢复"));
    expect(onRestore).toHaveBeenCalledWith({ content });
  });

  it("统计线传字数、真实图片节点和更新时刻，不把行内代码里的图片语法算进去", () => {
    const content = "☀️😀 ![图](a) "+String.fromCharCode(96)+"![图](b)"+String.fromCharCode(96);
    mocks.drafts.mockReturnValue({ data: [{ ...draft, content }], isLoading: false,
      refetch: vi.fn().mockResolvedValue({ data: [{ ...draft, content }] }) });
    const { container } = renderPanel();
    expect(screen.getByText("20 字 · 1 图")).toBeInTheDocument();
    expect(container.querySelector("time")).toHaveAttribute("datetime", expect.stringContaining("2026-01-01"));
    expect(screen.queryByRole("button", { name: /展开|预览/ })).toBeNull();
  });

  it("渲染五个槽位并恢复完整正文", async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    const onClose = vi.fn();
    renderPanel({ onRestore, onClose });
    expect(screen.getByRole("region", { name: "正文草稿" })).toHaveTextContent("1/5");
    expect(screen.getAllByText("未保存")).toHaveLength(4);
    await user.click(screen.getByText("恢复"));
    expect(onRestore).toHaveBeenCalledWith({ content: draft.content });
    expect(onClose).toHaveBeenCalled();
  });

  it("把当前正文保存到空槽位并原样保留空白", async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue({ ...draft, slot: 2 });
    mocks.save.mockReturnValue(mutation(save));
    renderPanel({ initialContent: "  正文\n\n<br />\n" });
    await user.click(screen.getAllByRole("button", { name: "保存当前正文" })[0]!);
    expect(save).toHaveBeenCalledWith({ content: "  正文\n\n<br />\n", slot: 2, clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });

  it("覆盖、删除和自动保存接管都要求确认", async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue({ ...draft, version: 3 });
    const remove = vi.fn().mockResolvedValue({ message: "草稿已删除" });
    const onAutoSaveChange = vi.fn();
    mocks.save.mockReturnValue(mutation(save));
    mocks.remove.mockReturnValue(mutation(remove));
    vi.stubGlobal("confirm", vi.fn(() => true));
    renderPanel({ initialContent: "新正文", onAutoSaveChange });

    await user.click(screen.getByRole("button", { name: "覆盖草稿 1" }));
    await user.click(screen.getByRole("button", { name: "删除草稿" }));
    await user.click(screen.getByRole("switch", { name: "自动保存到草稿 1" }));

    expect(save).toHaveBeenCalledWith({
      draftId: "draft-1",
      content: "新正文",
      version: 2,
    });
    expect(remove).toHaveBeenCalledWith({ id: "draft-1", version: 2 });
    expect(onAutoSaveChange).toHaveBeenCalledWith(true, {
      id: "draft-1",
      version: 2,
    }, "新正文");
  });

  it("恢复使用flush的最新内容确认，并拒绝确认期间新增输入", async () => {
    const onRestore = vi.fn();
    const onClose = vi.fn();
    let current = "新输入";
    vi.stubGlobal("confirm", vi.fn(() => { current = "确认期间继续输入"; return true; }));
    renderPanel({ initialContent: "", flush: () => current, onRestore, onClose });
    await userEvent.setup().click(screen.getByText("恢复"));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onRestore).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("覆盖非空正文时可取消恢复", async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    vi.stubGlobal("confirm", vi.fn(() => false));
    renderPanel({ initialContent: "本地正文", onRestore });
    await user.click(screen.getByText("恢复"));
    expect(onRestore).not.toHaveBeenCalled();
  });

  it.each(["本地正文", ""])("同步失败保留恢复覆盖确认且禁写草稿：%s", async (initialContent) => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const save = vi.fn();
    mocks.save.mockReturnValue(mutation(save));
    renderPanel({ initialContent, saveDisabled: true, onRestore, onAutoSaveChange: vi.fn() });
    expect(screen.getByRole("button", { name: "覆盖草稿 1" })).toBeDisabled();
    for (const button of screen.getAllByRole("button", { name: "保存当前正文" })) expect(button).toBeDisabled();
    expect(screen.getByRole("switch", { name: "自动保存到草稿 1" })).toBeDisabled();
    await user.click(screen.getByText("恢复"));
    expect(confirm).toHaveBeenCalled();
    expect(onRestore).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("展示加载和错误恢复状态", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mocks.drafts.mockReturnValue({ data: undefined, isLoading: false, error: new Error("offline"), refetch });
    const view = renderPanel();
    await user.click(screen.getByText("重试"));
    expect(refetch).toHaveBeenCalled();
    view.unmount();
    mocks.drafts.mockReturnValue({ data: undefined, isLoading: true, error: undefined, refetch });
    renderPanel();
    expect(screen.getByText("正文草稿")).toBeInTheDocument();
  });
});
