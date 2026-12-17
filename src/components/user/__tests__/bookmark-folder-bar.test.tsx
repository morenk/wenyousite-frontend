import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { BookmarkFolderBar } from "../bookmark-folder-bar";

vi.mock("../create-bookmark-folder-button", () => ({
  CreateBookmarkFolderButton: ({ onCreated }: { onCreated: (folder: { id: string }) => void }) => <button onClick={() => onCreated({ id: "new-folder" })}>新建收藏夹</button>,
}));
afterEach(cleanup);

test("100 个收藏夹可搜索、选择；无结果不改变选择，新建清除搜索", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const folders = Array.from({ length: 100 }, (_, index) => ({ id: `f-${index}`, name: `跑团资料 ${index}`, itemCount: 2, isDefault: index === 0, createdAt: "2026-09-01" }));
  render(<BookmarkFolderBar folders={folders} onSelect={onSelect} selectedFolderId="f-0" />);
  expect(screen.getAllByRole("button")).toHaveLength(102);
  await user.type(screen.getByRole("searchbox"), "资料 99");
  await user.click(screen.getByRole("button", { name: /跑团资料 99/ }));
  expect(onSelect).toHaveBeenLastCalledWith("f-99");
  await user.clear(screen.getByRole("searchbox"));
  await user.type(screen.getByRole("searchbox"), "不存在");
  expect(screen.getByText("没有匹配的收藏夹")).toBeInTheDocument();
  expect(onSelect).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "新建收藏夹" }));
  expect(onSelect).toHaveBeenLastCalledWith("new-folder");
  expect(screen.getByRole("searchbox")).toHaveValue("");
});

test("搜索仅在唯一匹配且非中文输入法组词时回车选中，方向键不切目录", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const folders = ["默认收藏夹", "人物小传", "人物速写"].map((name, i) => ({
    id: String(i), name, itemCount: i, isDefault: i === 0, createdAt: "2026-09-01",
  }));
  render(<BookmarkFolderBar folders={folders} selectedFolderId="0" onSelect={onSelect} />);
  const search = screen.getByRole("searchbox");
  await user.type(search, "人物{Enter}{ArrowDown}");
  expect(screen.getByRole("button", { name: /人物小传/ })).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("button", { name: /人物速写/ })).toHaveFocus();
  expect(onSelect).not.toHaveBeenCalled();
  await user.type(search, "速");
  fireEvent.keyDown(search, { key: "Enter", isComposing: true });
  expect(onSelect).not.toHaveBeenCalled();
  await user.keyboard("{Enter}{Escape}");
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("2");
  expect(search).toHaveValue("");
  expect(screen.getByRole("button", { name: /默认收藏夹/ })).toBeVisible();
});

test("历史返回或更换类型后，目录自行滚动到当前项，不滚动整页", () => {
  const folders = ["默认收藏夹", "人物小传"].map((name, i) => ({
    id: String(i), name, itemCount: i, isDefault: i === 0, createdAt: "2026-09-01",
  }));
  const onSelect = vi.fn();
  const view = render(<BookmarkFolderBar folders={folders} selectedFolderId="0" onSelect={onSelect} />);
  const list = screen.getByRole("group", { name: "主题帖收藏夹" });
  const folder = screen.getByRole("button", { name: /人物小传/ });
  Object.defineProperty(list, "clientHeight", { value: 80 });
  Object.defineProperties(folder, { offsetTop: { value: 80 }, offsetHeight: { value: 40 } });
  view.rerender(<BookmarkFolderBar folders={folders} selectedFolderId="1" onSelect={onSelect} />);
  expect(list.scrollTop).toBe(40);
  view.rerender(<BookmarkFolderBar folders={folders} selectedFolderId="0" onSelect={onSelect} />);
  expect(list.scrollTop).toBe(0);
  expect(onSelect).not.toHaveBeenCalled();
});
