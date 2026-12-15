export const MAX_DICE_ROLLS_PER_POST = 20;

export const DICE_NOTATION_LIMITS = {
  quantity: { minimum: 1, maximum: 100 },
  sides: { minimum: 2, maximum: 1000 },
  modifier: { minimum: -10000, maximum: 10000 },
} as const;

export interface DiceExpressionInput {
  quantity: string;
  sides: string;
  modifier: string;
}

export interface ParsedDiceNotation {
  notation: string;
  quantity: number;
  sides: number;
  modifier: number;
}

export function parseDiceNotation(input: string): ParsedDiceNotation | null {
  const match = /^\s*(?:(\d+)\s*)?[dD]\s*(\d+)(?:\s*([+-])\s*(\d+))?\s*$/.exec(input);
  if (!match) return null;
  return parseDiceFields({
    quantity: match[1] ?? "1",
    sides: match[2],
    modifier: (match[3] ?? "") + (match[4] ?? ""),
  });
}

/** 只接受十进制整数；浏览器 number 输入会把未完成的数值变成空字符串。 */
export function parseDiceField(field: keyof DiceExpressionInput, raw: string): number | null {
  const input = raw.trim();
  if (field === "modifier" && !input) return 0;
  if (!(field === "modifier" ? /^[+-]?\d+$/u : /^\d+$/u).test(input)) return null;
  const value = Number(input);
  const { minimum, maximum } = DICE_NOTATION_LIMITS[field];
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : null;
}

function parseDiceFields(input: DiceExpressionInput): ParsedDiceNotation | null {
  const quantity = parseDiceField("quantity", input.quantity);
  const sides = parseDiceField("sides", input.sides);
  const modifier = parseDiceField("modifier", input.modifier);
  if (quantity === null || sides === null || modifier === null) return null;
  const suffix = modifier > 0 ? `+${modifier}` : modifier < 0 ? String(modifier) : "";
  return { notation: `${quantity}d${sides}${suffix}`, quantity, sides, modifier };
}

/** 结构化输入与正文骰子使用相同的数值范围和规范写法。 */
export function composeDiceNotation(input: DiceExpressionInput): string | null {
  return parseDiceFields(input)?.notation ?? null;
}

export function getDiceNotationError(input: string): string | null {
  if (!input.trim()) return "请输入骰子表达式";
  if (!parseDiceNotation(input)) {
    return "请使用 NdM、NdM+K 或 NdM-K；每次 1–100 枚、2–1000 面";
  }
  return null;
}
