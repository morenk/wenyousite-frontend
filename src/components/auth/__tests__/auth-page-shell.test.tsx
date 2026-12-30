/** 认证页面品牌壳测试：统一消费 Foundation 标识和正式品牌文案。 */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { AuthPageShell } from "@/components/auth/auth-page-shell";

afterEach(() => cleanup());

describe("AuthPageShell", () => {
  test("桌面和窄屏共用唯一可操作的品牌入口，以页面标题为主标题", () => {
    const { container } = render(
      <AuthPageShell title="登录">
        <p>表单内容</p>
      </AuthPageShell>,
    );

    expect(screen.getAllByRole("link", { name: "温油站首页" })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "登录" })).toBeVisible();
    expect(screen.queryByText("最温油的文字共创社区")).not.toBeInTheDocument();
    expect(screen.queryByText("测试说明")).not.toBeInTheDocument();

    const marks = container.querySelectorAll('img[src*="brand-title-icon-128.png"]');
    expect(marks).toHaveLength(1);
    for (const mark of marks) {
      expect(mark).toHaveAttribute("alt", "");
      expect(mark).toHaveAttribute("aria-hidden", "true");
      expect(mark.parentElement).not.toHaveClass("bg-primary");
    }
  });
});
