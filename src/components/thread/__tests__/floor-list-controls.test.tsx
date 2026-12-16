import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { FloorListControls } from "@/components/thread/floor-list-controls";

afterEach(cleanup);

const authors = [
  {
    id: "owner-1",
    username: "楼主甲",
    avatar: null,
    level: 3,
    role: "OWNER" as const,
    playerMarked: false,
  },
  {
    id: "player-1",
    username: "玩家乙",
    avatar: null,
    level: 2,
    role: "PARTICIPANT" as const,
    playerMarked: true,
  },
];

describe("FloorListControls", () => {
  test("时间顺序用单击按钮直接切换", async () => {
    const user = userEvent.setup();
    const onOrderChange = vi.fn();
    render(
      <FloorListControls
        order="OLDEST"
        onOrderChange={onOrderChange}
        onAuthorChange={vi.fn()}
        authors={authors}
        authorsLoading={false}
        authorsError={false}
        onRetryAuthors={vi.fn()}
      />,
    );

    const toggle = screen.getByRole("button", { name: "楼层排序" });
    expect(toggle).toHaveTextContent("最早在前");
    await user.click(toggle);
    expect(onOrderChange).toHaveBeenCalledWith("NEWEST");
    expect(screen.queryByText("楼层排序")).not.toBeInTheDocument();
  });

  test("可从当前子贴候选中只看某人", async () => {
    const user = userEvent.setup();
    const onAuthorChange = vi.fn();
    render(
      <FloorListControls
        order="NEWEST"
        onOrderChange={vi.fn()}
        onAuthorChange={onAuthorChange}
        authors={authors}
        authorsLoading={false}
        authorsError={false}
        onRetryAuthors={vi.fn()}
      />,
    );

    const authorFilter = screen.getByRole("combobox", { name: "只看某人的楼层" });
    expect(authorFilter).toHaveTextContent("发言者");
    expect(authorFilter).toHaveAccessibleDescription("全部发言者");
    await user.click(authorFilter);
    expect(screen.getByRole("option", { name: "全部发言者" })).toBeVisible();
    await user.click(screen.getByRole("option", { name: "玩家乙 玩家" }));
    expect(onAuthorChange).toHaveBeenCalledWith("player-1");
  });

  test("候选失败时提供重试入口", async () => {
    const user = userEvent.setup();
    const onRetryAuthors = vi.fn();
    render(
      <FloorListControls
        order="OLDEST"
        onOrderChange={vi.fn()}
        onAuthorChange={vi.fn()}
        authors={[]}
        authorsLoading={false}
        authorsError
        onRetryAuthors={onRetryAuthors}
      />,
    );

    await user.click(screen.getByRole("button", { name: "重新加载作者" }));
    expect(onRetryAuthors).toHaveBeenCalledOnce();
  });

  test("打开后才请求候选，加载和空结果均不能误选", async () => {
    const user = userEvent.setup();
    const onRequestAuthors = vi.fn();
    const commonProps = {
      order: "OLDEST" as const,
      onOrderChange: vi.fn(),
      onAuthorChange: vi.fn(),
      authors: [],
      onRequestAuthors,
      authorsError: false,
      onRetryAuthors: vi.fn(),
    };
    const { rerender } = render(
      <FloorListControls {...commonProps} authorsLoading />,
    );

    expect(onRequestAuthors).not.toHaveBeenCalled();
    const trigger = screen.getByRole("combobox", { name: "只看某人的楼层" });
    await user.click(trigger);
    expect(onRequestAuthors).toHaveBeenCalledOnce();
    expect(screen.getByRole("option", { name: "正在加载作者" })).toHaveAttribute("aria-disabled", "true");
    rerender(<FloorListControls {...commonProps} authorsLoading={false} />);
    expect(screen.getByRole("option", { name: "暂无可筛选作者" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    expect(commonProps.onAuthorChange).not.toHaveBeenCalled();
  });

  test("只剩一层时仍显示选中账号，能一键取消并把焦点留在筛选上", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(<FloorListControls order="OLDEST" onOrderChange={vi.fn()} authorId="player-1"
      onAuthorChange={change} authors={authors} authorsLoading={false} authorsError={false}
      canSort={false} onRetryAuthors={vi.fn()} />);
    const trigger = screen.getByRole("combobox", { name: "只看某人的楼层" });
    expect(trigger).toHaveTextContent("玩家乙");
    expect(screen.queryByRole("button", { name: "楼层排序" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "清除发言者筛选" }));
    expect(change).toHaveBeenCalledWith(undefined);
    expect(trigger).toHaveFocus();
  });
});

test("作者目录不以某个RP代表账号，旧RP投影也只显示真实账号", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<FloorListControls order="OLDEST" onOrderChange={vi.fn()} onAuthorChange={change}
    authors={authors.map((author) => ({ ...author, displayName: "白鸦", rpIdentity: { nickname: "白鸦" } }))}
    authorsLoading={false} authorsError={false} onRetryAuthors={vi.fn()} />);
  await user.click(screen.getByRole("combobox", { name: "只看某人的楼层" }));
  await user.click(screen.getByRole("option", { name: "玩家乙 玩家" }));
  expect(change).toHaveBeenCalledWith("player-1");
  expect(screen.queryByText("白鸦")).not.toBeInTheDocument();
});
