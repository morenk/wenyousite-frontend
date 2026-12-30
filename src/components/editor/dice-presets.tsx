import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { parseDiceNotation, type DiceExpressionInput } from "@/lib/dice";

const MAX_PRESETS = 6;

function readPresets(key: string): string[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(data)) return [];
    return [...new Set(data.filter((value): value is string =>
      typeof value === "string" && value.length <= 16 && parseDiceNotation(value)?.notation === value
    ))].slice(0, MAX_PRESETS);
  } catch {
    return [];
  }
}

export function DicePresets({ userId, notation, onChoose }: {
  userId: string;
  notation: string | null;
  onChoose: (input: DiceExpressionInput) => void;
}) {
  const key = "wenyou:dice-presets:v1:" + encodeURIComponent(userId);
  const [values, setValues] = useState(() => readPresets(key));
  const saved = notation !== null && values.includes(notation);
  const write = (next: string[]) => {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setValues(next);
    } catch {
      toast.error("无法保存常用骰子，请检查浏览器存储权限或空间");
    }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="常用骰子">
      {values.map(value => (
        <div key={value} className="inline-flex items-center rounded-[var(--radius-control)] bg-muted">
          <Button type="button" size="sm" variant="ghost" className="px-2 tabular-nums"
            onClick={() => {
              const dice = parseDiceNotation(value);
              if (dice) onChoose({ quantity: String(dice.quantity), sides: String(dice.sides), modifier: String(dice.modifier) });
            }}>{value}</Button>
          <Button type="button" size="icon-compact" variant="ghost" aria-label={"移除常用骰子 " + value}
            onClick={() => write(values.filter(item => item !== value))}><X /></Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" disabled={!notation || saved || values.length >= MAX_PRESETS}
        onClick={() => { if (notation && !saved && values.length < MAX_PRESETS) write([...values, notation]); }}>
        {saved ? "已收藏" : values.length >= MAX_PRESETS ? "常用已满" : "存为常用"}
      </Button>
    </div>
  );
}
