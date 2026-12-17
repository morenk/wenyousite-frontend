import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { LevelBadge } from "@/components/shared/level-badge";

describe("LevelBadge", () => {
  test.each([
    [1, "mist"],
    [2, "peach"],
    [3, "peach"],
    [4, "rose"],
    [5, "rose"],
    [6, "coral"],
    [7, "coral"],
    [8, "berry"],
    [9, "berry"],
    [10, "berry"],
  ])("等级 %i 使用 %s 色阶", (level, tier) => {
    render(<LevelBadge level={level} />);
    const badge = screen.getByText(`Lv.${level}`);

    expect(badge).toHaveAttribute("data-level-tier", tier);
    expect(badge.style.backgroundColor).toBe(`var(--element-level-${tier}-surface)`);
    expect(badge.style.borderColor).toBe(`var(--element-level-${tier}-border)`);
    expect(badge.style.color).toBe(`var(--element-level-${tier}-foreground)`);
  });

  test("无效等级不渲染", () => {
    const { container } = render(<LevelBadge level={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});
