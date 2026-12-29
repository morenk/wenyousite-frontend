import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DiceInsertPopover } from "../dice-insert-popover";

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

function open(userId: string, count = 0) {
  const insert = vi.fn();
  const { unmount } = render(<DiceInsertPopover anchor={new DOMRect()} trigger={null}
    userId={userId} count={count} maxCount={20} initialInput={{ quantity: "1", sides: "6", modifier: "" }}
    onInsert={insert} onCancel={vi.fn()} />);
  return { unmount, insert };
}

test("按账号保存完整表达式，只填表不自动插入，重开与删除后均以本机记录为准", async () => {
  const first = open("user-a");
  fireEvent.change(screen.getByLabelText("骰子数"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "d100" }));
  fireEvent.change(screen.getByLabelText("修正"), { target: { value: "-7" } });
  fireEvent.click(screen.getByRole("button", { name: "存为常用" }));
  expect(screen.getByRole("button", { name: "已收藏" })).toBeDisabled();
  expect(first.insert).not.toHaveBeenCalled();
  first.unmount();
  const other = open("user-b");
  expect(screen.queryByRole("button", { name: "2d100-7" })).toBeNull();
  other.unmount();
  const next = open("user-a");
  fireEvent.click(screen.getByRole("button", { name: "2d100-7" }));
  expect(screen.getByText("2d100-7 = ?")).toBeInTheDocument();
  expect(next.insert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "插入" }));
  await waitFor(() => expect(next.insert).toHaveBeenCalledWith("2d100-7"));
  fireEvent.click(screen.getByRole("button", { name: "移除常用骰子 2d100-7" }));
  next.unmount();
  open("user-a");
  expect(screen.queryByRole("button", { name: "2d100-7" })).toBeNull();
});

test("无效及重复本机组合被过滤，常用组合不能越过二十骰上限", () => {
  localStorage.setItem("wenyou:dice-presets:v1:owner", JSON.stringify(["1d1", "101d6", {}, "1d8+5", "1d8+5"]));
  const { insert } = open("owner", 20);
  expect(screen.queryByText("101d6")).toBeNull();
  expect(screen.queryByText("1d1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "1d8+5" }));
  expect(screen.getByRole("button", { name: "插入" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("修正"), { target: { value: "10001" } });
  expect(screen.getByRole("button", { name: "存为常用" })).toBeDisabled();
  expect(insert).not.toHaveBeenCalled();
});
