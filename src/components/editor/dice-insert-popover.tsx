"use client";

import { DicePresets } from "./dice-presets";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  DICE_NOTATION_LIMITS,
  composeDiceNotation,
  parseDiceField,
  type DiceExpressionInput,
} from "@/lib/dice";
import {
  DICE_INSERTION_PRESENTATION as presentation,
  formatInlineDicePending,
} from "@/lib/dice-inline";
import { type EditorViewportRect, useEditorVisualViewport } from "./use-editor-visual-viewport";

const field = (key: keyof DiceExpressionInput) => {
  const { minimum, maximum } = DICE_NOTATION_LIMITS[key];
  return z.string().refine(value => parseDiceField(key, value) !== null,
    `需为 ${minimum}～${maximum}`);
};

const schema = z.object({
  quantity: field("quantity"),
  sides: field("sides"),
  modifier: field("modifier"),
});

interface DiceInsertPopoverProps {
  userId?: string;
  anchor: DOMRect;
  trigger: HTMLElement | null;
  count: number;
  maxCount: number;
  initialInput: DiceExpressionInput;
  onCancel: (restoreFocus: boolean) => void;
  onInsert: (notation: string) => void;
}

function popoverPosition(anchor: DOMRect, viewport?: EditorViewportRect) {
  const { x, y, width, height } = viewport ??
    { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
  const maxWidth = Math.max(0, width - 16);
  const panelWidth = Math.min(320, maxWidth);
  const bottom = y + height - 8;
  const estimatedHeight = 360;
  const below = anchor.bottom + 6;
  const preferred = below + estimatedHeight <= bottom ? below : anchor.top - estimatedHeight - 6;
  const top = Math.max(y + 8, Math.min(preferred, bottom - estimatedHeight));
  return {
    top,
    left: Math.max(x + 8, Math.min(x + width - 8, anchor.right) - panelWidth),
    maxWidth,
    maxHeight: Math.max(0, bottom - top),
  };
}

/** 表单的临时值随面板关闭丢弃。成功插入的规范值由当前正文宿主保留。 */
export function DiceInsertPopover({
  userId, anchor, trigger, count, maxCount, initialInput, onCancel, onInsert,
}: DiceInsertPopoverProps) {
  const id = useId();
  const viewport = useEditorVisualViewport(true);
  const { register, control, setFocus, setValue, reset, handleSubmit, formState: { errors, isSubmitting } } =
    useForm<DiceExpressionInput>({ resolver: zodResolver(schema), defaultValues: initialInput });
  const [quantity, sides, modifier] = useWatch({ control, name: ["quantity", "sides", "modifier"] });
  const notation = composeDiceNotation({ quantity, sides, modifier });
  const limitReached = count >= maxCount;
  const selectedSides = parseDiceField("sides", sides);

  useEffect(() => {
    setFocus("quantity", { shouldSelect: true });
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-dice-popover]")?.getAttribute("data-dice-popover") === id ||
          trigger?.contains(event.target)) return;
      onCancel(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [id, onCancel, setFocus, trigger]);

  return createPortal(
    <form
      data-dice-popover={id}
      role="dialog"
      aria-label={presentation.title}
      noValidate
      className="fixed z-[var(--layer-nested-popup)] w-80 overflow-y-auto overscroll-contain rounded-[var(--radius-panel)] border border-border bg-popover p-3 text-popover-foreground shadow-popover"
      style={popoverPosition(anchor, viewport)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          if (event.key === "Enter") event.preventDefault();
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel(true);
        } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          const { name } = event.target;
          if (name === "quantity" || name === "sides") {
            event.preventDefault();
            setFocus(name === "quantity" ? "sides" : "modifier", { shouldSelect: true });
          }
        }
      }}
      onSubmit={event => {
        event.stopPropagation();
        void handleSubmit(input => {
          const value = composeDiceNotation(input);
          if (value && !limitReached) onInsert(value);
        })(event);
      }}
    >
      <div className="flex items-center justify-between gap-3 text-sm font-bold">
        <span>{presentation.title}</span>
        <span className="font-utility text-xs font-normal tabular-nums text-muted-foreground">
          {count}/{maxCount}
        </span>
      </div>
      <fieldset className="mt-3 grid grid-cols-2 gap-2">
        <legend className="sr-only">骰子表达式</legend>
        {presentation.fields.map(name => (
          <FormField key={name} id={id + "-" + name}
            label={presentation.fieldLabels[name]} labelClassName="text-xs text-muted-foreground"
            className={name === "modifier" ? "col-span-2" : undefined}
            error={errors[name]?.message && (
              <><span className="sr-only">{presentation.fieldLabels[name]}</span>{errors[name]?.message}</>
            )}
            errorRole="alert">
            {props => (
              <Input {...props} {...register(name)}
                type="text" inputMode={name === "modifier" ? "text" : "numeric"}
                autoComplete="off" className="h-9 font-utility tabular-nums" />
            )}
          </FormField>
        ))}
      </fieldset>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="常用面数">
        {presentation.quickSides.map(value => {
          const active = selectedSides === value;
          return (
            <Button key={value} type="button" aria-pressed={active}
              variant={active ? "secondary" : "outline"} size="sm"
              className="basis-14 grow px-1"
              onClick={() => setValue("sides", String(value), { shouldValidate: true })}>
              d{value}
            </Button>
          );
        })}
      </div>
      {userId && <DicePresets key={userId} userId={userId} notation={notation} onChoose={input => reset(input)} />}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="mr-auto min-w-0" aria-live="polite">
          {notation && <span className="dice-inline dice-inline-pending">{formatInlineDicePending(notation)}</span>}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => onCancel(true)}>取消</Button>
        <Button type="submit" size="sm" disabled={limitReached || isSubmitting}>插入</Button>
      </div>
      {limitReached && (
        <p className="mt-2 text-xs text-destructive" role="alert">已达到每帖 {maxCount} 个骰子上限</p>
      )}
    </form>,
    document.body,
  );
}
