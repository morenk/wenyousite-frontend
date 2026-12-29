"use client";

import { WritingCount } from "@/components/shared/writing-count";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TagInput } from "@/components/forms/tag-input";
import type { ThreadCreateFormData } from "@/lib/validations/thread-create";
import { POSTING_POLICY_OPTIONS } from "@/lib/post-policy";
import type { ThreadDetail } from "@/api/hooks/use-thread-detail";
import { useThreadCategories } from "@/api/hooks/use-thread-categories";
import type { ThreadCategoryInfo } from "@/lib/thread-presentation";
import {
  THREAD_STATUS_OPTIONS,
  THREAD_VISIBILITY_OPTIONS,
} from "@/lib/thread-presentation";

const UNSELECTED_CATEGORY = "__UNSELECTED_CATEGORY__";

export function ThreadMetadataFields({
  form,
  disabled,
  showVisibility = true,
  visibilityReadOnly = false,
  sections = "all",
  status,
  onStatusChange,
  currentCategoryInfo,
  postingPolicy,
  onPostingPolicyChange,
}: {
  form: UseFormReturn<ThreadCreateFormData>;
  disabled: boolean;
  showVisibility?: boolean;
  visibilityReadOnly?: boolean;
  sections?: "all" | "identity" | "publication";
  status?: ThreadDetail["status"];
  onStatusChange?: (status: ThreadDetail["status"]) => void;
  currentCategoryInfo?: ThreadCategoryInfo | null;
  postingPolicy?: ThreadDetail["defaultSubthread"]["postingPolicy"];
  onPostingPolicyChange?: (policy: ThreadDetail["defaultSubthread"]["postingPolicy"]) => void;
}) {
  const categoriesQuery = useThreadCategories();
  const categories = categoriesQuery.data ?? [];
  const {
    isLoading: categoriesLoading,
    isError: categoriesError,
    refetch: refetchCategories,
  } = categoriesQuery;
  const category = useWatch({ control: form.control, name: "category" });
  const visibility = useWatch({ control: form.control, name: "visibility" });
  const title = useWatch({ control: form.control, name: "title" });
  const tagNames = useWatch({ control: form.control, name: "tagNames" });
  const tagError =
    form.formState.errors.tagNames?.message ??
    form.formState.errors.tagNames?.[0]?.message;
  const currentCategoryUnavailable = Boolean(
    category && !categories.some((option) => option.slug === category),
  );
  const categoryItems = [
    {
      value: UNSELECTED_CATEGORY,
      label: categoriesLoading ? "正在加载分区…" : "请选择分区",
    },
    ...(currentCategoryUnavailable && category
      ? [{
          value: category,
          label: `${currentCategoryInfo?.slug === category ? currentCategoryInfo.name : category}（已停用或不可用）`,
        }]
      : []),
    ...categories.map((option) => ({ value: option.slug, label: option.name })),
  ];
  const showIdentity = sections === "all" || sections === "identity";
  const showPublication = sections === "all" || sections === "publication";

  return (
    <>
      {showIdentity ? <div className="space-y-2 col-span-full">
        <div className="flex justify-between gap-2"><Label htmlFor="title">主题帖标题</Label><WritingCount value={title?.trim() ?? ""} limit={100} /></div>
        <Input
          id="title"
          placeholder="给你的主题帖起个名字"
          disabled={disabled}
          aria-invalid={Boolean(form.formState.errors.title)}
          aria-describedby={form.formState.errors.title ? "title-error" : undefined}
          {...form.register("title")}
        />
        {form.formState.errors.title?.message && (
          <p id="title-error" className="text-sm text-destructive">
            {form.formState.errors.title.message}
          </p>
        )}
      </div> : null}

      {showPublication ? <div className="space-y-2">
        <Label htmlFor="category">分区</Label>
        <Select
          items={categoryItems}
          value={category ?? UNSELECTED_CATEGORY}
          onValueChange={(value) =>
            form.setValue(
              "category",
              value === UNSELECTED_CATEGORY
                ? undefined
                : value as ThreadCreateFormData["category"],
              { shouldDirty: true, shouldValidate: true },
            )
          }
          disabled={disabled || categoriesLoading || categoriesError}
        >
          <SelectTrigger
            id="category"
            className="w-full"
            aria-invalid={Boolean(form.formState.errors.category)}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            {categoryItems.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                disabled={option.value === UNSELECTED_CATEGORY || (currentCategoryUnavailable && option.value === category)}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {categoriesError ? (
          <p className="text-sm text-destructive">
            分区加载失败。{" "}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => void refetchCategories()}
            >
              重试
            </button>
          </p>
        ) : null}
        {!categoriesLoading && !categoriesError && categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">当前没有可用分区。</p>
        ) : null}
        {form.formState.errors.category?.message ? (
          <p className="text-sm text-destructive">
            {form.formState.errors.category.message}
          </p>
        ) : null}
      </div> : null}

      {showPublication && status !== undefined && onStatusChange && (
        <div className="space-y-2">
          <Label htmlFor="status">状态</Label>
          <Select
            items={THREAD_STATUS_OPTIONS}
            value={status}
            onValueChange={(value) =>
              onStatusChange(value as ThreadDetail["status"])
            }
            disabled={disabled}
          >
            <SelectTrigger id="status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {THREAD_STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {showPublication && showVisibility && (
        <div className="space-y-2">
          <Label htmlFor="visibility">可见性</Label>
          <Select
            items={THREAD_VISIBILITY_OPTIONS}
            value={visibility}
            onValueChange={(value) =>
              form.setValue(
                "visibility",
                value as ThreadCreateFormData["visibility"],
                { shouldDirty: true, shouldValidate: true },
              )
            }
            disabled={disabled || visibilityReadOnly}
          >
            <SelectTrigger id="visibility" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {THREAD_VISIBILITY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {visibilityReadOnly ? (
            <p className="text-xs leading-5 text-muted-foreground">
              仅楼主可修改可见性。
            </p>
          ) : null}
        </div>
      )}

      {showPublication && postingPolicy !== undefined && onPostingPolicyChange && (
        <div className="space-y-2">
          <Label htmlFor="main-post-policy">主贴发言权限</Label>
          <Select
            items={POSTING_POLICY_OPTIONS}
            value={postingPolicy}
            onValueChange={(value) => {
              if (value) onPostingPolicyChange(value);
            }}
            disabled={disabled}
          >
            <SelectTrigger id="main-post-policy" className="w-full" aria-describedby="main-post-policy-help">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {POSTING_POLICY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="main-post-policy-help" className="text-xs leading-5 text-muted-foreground">
            仅影响主贴下的发言，子贴权限单独设置。
          </p>
        </div>
      )}

      {showIdentity ? <div className="space-y-2 col-span-full">
        <Label htmlFor="tags">标签</Label>
        <TagInput
          id="tags"
          value={tagNames ?? []}
          onChange={(tags) =>
            form.setValue("tagNames", tags, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }
          disabled={disabled}
        />
        {tagError && <p className="text-sm text-destructive">{tagError}</p>}
      </div> : null}
    </>
  );
}
