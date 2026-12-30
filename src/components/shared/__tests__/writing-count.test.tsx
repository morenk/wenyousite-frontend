import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { writingLength } from "@/lib/writing-length";
import { WritingCount } from "../writing-count";

afterEach(cleanup);

test.each([
  ["☀️", 1], ["😀\uFE0E", 1], ["👩‍💻", 3], ["e\u0301", 2],
  ["\uFE0F\uFE0F", 2], ["中\uFE0F\uFE0E", 2], ["\n😀\n", 3],
] as const)("和服务端一致计算 %s 的长度", (value, expected) => {
  expect(writingLength(value)).toBe(expected);
});

test("九成以下不提示余量，临界值、满额和超限按同一规则反馈", () => {
  const count = (size: number) => <WritingCount value={"☀️".repeat(size)} limit={100} showCount />;
  const { rerender } = render(count(89));
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByText("89/100")).toBeInTheDocument();
  rerender(count(90));
  expect(screen.getByRole("status")).toHaveTextContent("还可写 10 字");
  rerender(count(100));
  expect(screen.getByRole("status")).toHaveTextContent("已达上限");
  rerender(count(101));
  expect(screen.getByRole("status")).toHaveTextContent("超出 1 字");
});
