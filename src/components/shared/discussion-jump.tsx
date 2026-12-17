"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogBackdrop, DialogCloseButton, DialogDescription,
  DialogPopup, DialogPortal, DialogTitle, DialogViewport,
} from "@/components/ui/dialog";
import { WenyouCount } from "@/components/shared/wenyou-count";
import { getApiErrorMessage } from "@/api/errors";
import { cn } from "@/lib/utils";

const schema = z.object({
  number: z.string().regex(/^[1-9]\d*$/, "请输入正整数编号")
    .refine((value) => Number.isSafeInteger(Number(value)), "编号过大"),
});

interface DiscussionJumpProps {
  subject: "楼层" | "回复";
  current?: number;
  maxNumber: number;
  total: number;
  compact?: boolean;
  onOpen?: () => void;
  onJump: (number: number, signal?: AbortSignal) => Promise<void>;
}

/** 滚动中只更新编号。打开定位面板后才创建表单和它的校验状态。 */
export function DiscussionJump({
  subject, current, maxNumber, total, compact = false, onJump, onOpen,
}: DiscussionJumpProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const keyboard = useRef(false);
  const jumped = useRef(false);
  const id = useId();
  useEffect(() => () => { request.current?.abort(); }, []);

  const close = () => {
    request.current?.abort();
    request.current = undefined;
    setOpen(false);
  };

  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="ghost"
        size="compact"
        disabled={maxNumber < 1}
        aria-label={`跳转到${subject}`}
        aria-describedby={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          keyboard.current = event.detail === 0;
          jumped.current = false;
          onOpen?.();
          setOpen(true);
        }}
        className={cn("gap-1 px-2 tabular-nums", !compact && "-ml-2")}
      >
        <span id={id} className="flex items-center gap-1.5 text-sm font-semibold">
          {compact ? (current ? `#${current}` : "定位") : (
            <>
              <span data-slot="discussion-subject">{subject}</span>
              <WenyouCount value={total} label={subject} className="font-medium text-muted-foreground" />
            </>
          )}
        </span>
        <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
      </Button>
      <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
        <DialogPortal>
          <DialogBackdrop />
          <DialogViewport className="items-end p-0 sm:items-center sm:p-6">
            <DialogPopup
              initialFocus={() => keyboard.current ? document.getElementById(`${id}-number`) : false}
              finalFocus={() => jumped.current ? false : trigger.current}
              className="max-w-sm rounded-b-none p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-b-[var(--radius-panel)]"
            >
              <div className="flex items-center justify-between gap-3">
                <DialogTitle>跳转到{subject}</DialogTitle>
                <DialogCloseButton />
              </div>
              <DialogDescription className="mt-1 tabular-nums">
                {current ? `当前 #${current} · ` : ""}编号至 #{maxNumber}
              </DialogDescription>
              {open ? (
                <JumpForm
                  subject={subject}
                  maxNumber={maxNumber}
                  id={`${id}-number`}
                  onJump={async (number) => {
                    const controller = new AbortController();
                    request.current?.abort();
                    request.current = controller;
                    try {
                      await onJump(number, controller.signal);
                      if (request.current === controller) {
                        // 成功后由目标楼层接收焦点，取消时才返回入口。
                        jumped.current = true;
                        setOpen(false);
                      }
                    } catch (error) {
                      if (!controller.signal.aborted) throw error;
                    } finally {
                      if (request.current === controller) request.current = undefined;
                    }
                  }}
                />
              ) : null}
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
      </Dialog>
    </>
  );
}

function JumpForm({
  id, subject, maxNumber, onJump,
}: Pick<DiscussionJumpProps, "subject" | "maxNumber" | "onJump"> & { id: string }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { number: "" } });

  const submit = handleSubmit(async ({ number }) => {
    if (Number(number) > maxNumber) {
      setError("number", { message: `编号不能超过 ${maxNumber}` });
      return;
    }
    try {
      await onJump(Number(number));
    } catch (error) {
      setError("number", { message: getApiErrorMessage(error, `未找到该${subject}，请检查编号后重试`) });
    }
  });

  return (
    <form onSubmit={(event) => void submit(event)} className="mt-4 text-sm" noValidate>
      <label htmlFor={id} className="sr-only">{subject}编号</label>
      <div className="flex items-center gap-2">
        <Input {...register("number")} id={id} inputMode="numeric" autoComplete="off"
          placeholder="输入编号" aria-invalid={Boolean(errors.number)}
          aria-describedby={errors.number ? `${id}-error` : undefined}
          disabled={isSubmitting} className="min-w-0" />
        <Button type="submit" pending={isSubmitting}>前往</Button>
      </div>
      {errors.number ? <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-destructive">{errors.number.message}</p> : null}
    </form>
  );
}
