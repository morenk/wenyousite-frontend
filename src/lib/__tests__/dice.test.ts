import { describe, expect, test } from "vitest";
import { composeDiceNotation, getDiceNotationError, parseDiceNotation } from "@/lib/dice";

describe("parseDiceNotation", () => {
  test.each([
    ["d20", "1d20", 1, 20, 0],
    [" 2D6 + 3 ", "2d6+3", 2, 6, 3],
    ["100d1000-10000", "100d1000-10000", 100, 1000, -10000],
  ])("解析并规范化 %s", (input, notation, quantity, sides, modifier) => {
    expect(parseDiceNotation(input)).toEqual({ notation, quantity, sides, modifier });
  });

  test.each(["", "1d1", "101d6", "1d1001", "2d6*2", "2d6+10001", "999999999999999999d6"])(
    "拒绝超范围或非白名单表达式 %s",
    (input) => expect(parseDiceNotation(input)).toBeNull(),
  );

  test("错误文案区分空输入和非法表达式", () => {
    expect(getDiceNotationError(" ")).toBe("请输入骰子表达式");
    expect(getDiceNotationError("2d0")).toContain("NdM");
  });

  test("结构化输入省略零修正并规范化正负修正", () => {
    expect(composeDiceNotation({ quantity: "02", sides: " 6 ", modifier: "  " })).toBe("2d6");
    expect(composeDiceNotation({ quantity: "2", sides: "6", modifier: "0" })).toBe("2d6");
    expect(composeDiceNotation({ quantity: "2", sides: "6", modifier: "+3" })).toBe("2d6+3");
    expect(composeDiceNotation({ quantity: "2", sides: "6", modifier: "-3" })).toBe("2d6-3");
  });

  test.each([
    [" 001 ", "002", " -0 ", "1d2"],
    ["100", "1000", " +10000 ", "100d1000+10000"],
    ["100", "1000", "-10000", "100d1000-10000"],
  ])("规范边界 %s / %s / %s 并与正文解析一致", (quantity, sides, modifier, expected) => {
    const notation = composeDiceNotation({ quantity, sides, modifier });
    expect(notation).toBe(expected);
    expect(parseDiceNotation(notation!)?.notation).toBe(expected);
  });

  test.each([
    ["quantity", ["", " ", "0", "2.5", "+2", "101", "00000000000000000123"]],
    ["sides", ["", " ", "1", "1e2", "0x20", "1001", "6d6"]],
    ["modifier", ["+", "-", "- 7", "1e2", "1.2", "-10001", "+10001", "1+2"]],
  ] as const)("%s 拒绝非整数和超范围输入", (field, invalid) => {
    for (const raw of invalid) {
      expect(composeDiceNotation({ quantity: "2", sides: "6", modifier: "0", [field]: raw })).toBeNull();
    }
  });
});
