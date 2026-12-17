import { Suspense, type ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { lazyWithRetry } from "@/components/shared/lazy-with-retry";

afterEach(cleanup);

const fallback = (_: unknown, action: ReactNode) => <div role="alert">加载失败{action}</div>;

test("按需模块重试后使用最新参数，重新打开时不再回到失败状态", async () => {
  const content = { default: ({ name }: { name: string }) => <div>{name}</div> };
  const load = vi.fn(async () => content).mockRejectedValueOnce(new Error("下载失败"));
  const List = lazyWithRetry(load, fallback);
  const page = (name: string) => <Suspense fallback={null}><List name={name} /></Suspense>;
  expect(load).not.toHaveBeenCalled();
  const view = render(page("目录一"));
  await screen.findByRole("alert");
  view.rerender(page("目录二"));
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  expect(await screen.findByText("目录二")).toBeVisible();
  view.unmount();
  render(page("目录三"));
  expect(await screen.findByText("目录三")).toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});

test("重复下载失败后提供用户主动刷新的入口", async () => {
  const load = vi.fn(async () => { throw new Error("下载失败"); });
  const Content = lazyWithRetry(load, fallback);
  render(<Suspense fallback={null}><Content /></Suspense>);
  fireEvent.click(await screen.findByRole("button", { name: "重试" }));
  expect(await screen.findByRole("button", { name: "刷新页面" })).toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});
