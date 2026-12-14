import { z } from "zod";
import type { OperationalSettings } from "@/api/admin-types";
import type { components } from "@/api/types";
import { isFutureLocalMinute, localMinute } from "./admin-time";

export const schema = z.object({
  registrationPausedUntil: z.string(),
  contentWritesPausedUntil: z.string(),
  maintenanceTitle: z.string().trim().refine((value) => Array.from(value).length <= 60, "最多 60 个字符"),
  maintenanceContent: z.string().trim().refine((value) => Array.from(value).length <= 500, "最多 500 个字符"),
  maintenanceStartsAt: z.string(),
  maintenanceEndsAt: z.string(),
  expectedUpdatedAt: z.string().optional(),
});

export type SettingsValues = z.infer<typeof schema>;
export type SettingsPatch = components["schemas"]["UpdateSiteSettingsDto"];

export const pauseFields = [
  { key: "registrationPausedUntil", id: "registration-pause", label: "暂停截止时间", title: "新用户注册", status: "暂停中", shortcut: "暂停 1 小时" },
  { key: "contentWritesPausedUntil", id: "writes-pause", label: "只读截止时间", title: "社区内容写入", status: "只读中", shortcut: "只读 1 小时" },
] as const;

export const noticeKeys = ["maintenanceTitle", "maintenanceContent", "maintenanceStartsAt", "maintenanceEndsAt"] as const;

export function settingsValues(data: OperationalSettings): SettingsValues {
  return {
    expectedUpdatedAt: data.updatedAt,
    registrationPausedUntil: localMinute(data.registrationPausedUntil),
    contentWritesPausedUntil: localMinute(data.contentWritesPausedUntil),
    maintenanceTitle: data.maintenanceTitle ?? "",
    maintenanceContent: data.maintenanceContent ?? "",
    maintenanceStartsAt: localMinute(data.maintenanceStartsAt),
    maintenanceEndsAt: localMinute(data.maintenanceEndsAt),
  };
}

export function noticeStatus(data: OperationalSettings, now: number) {
  if (!noticeKeys.some(key => data[key])) return "未设置";
  const start = Date.parse(data.maintenanceStartsAt ?? "");
  const end = Date.parse(data.maintenanceEndsAt ?? "");
  if (!data.maintenanceTitle?.trim() || !data.maintenanceContent?.trim() || !(end > start)) return "不完整";
  if (now < start) return "待展示";
  return now < end ? "展示中" : "已结束";
}

/** 表单只精确到本地分钟，未编辑的字段沿用服务端原值，避免截掉秒和毫秒。 */
export function prepareSettings(values: SettingsValues, data: OperationalSettings, now = Date.now()) {
  const previous = settingsValues(data);
  const patch: SettingsPatch = {};
  const errors: Partial<Record<keyof SettingsValues, string>> = {};
  for (const { key } of pauseFields) {
    if (values[key] === previous[key]) continue;
    if (values[key] && !isFutureLocalMinute(values[key], now)) errors[key] = "截止时间必须晚于现在";
    else patch[key] = values[key] ? new Date(values[key]).toISOString() : null;
  }

  if (noticeKeys.some(key => values[key] !== previous[key])) {
    if (!noticeKeys.some(key => values[key])) {
      for (const key of noticeKeys) patch[key] = null;
    } else {
      for (const key of ["maintenanceTitle", "maintenanceContent"] as const) {
        if (!values[key]) errors[key] = key === "maintenanceTitle" ? "请填写公告标题" : "请填写公告正文";
        if (values[key] !== previous[key]) patch[key] = values[key];
      }
      for (const key of ["maintenanceStartsAt", "maintenanceEndsAt"] as const) {
        if (!values[key] || localMinute(values[key]) !== values[key]) errors[key] = key === "maintenanceStartsAt" ? "请选择开始时间" : "请选择结束时间";
        else if (values[key] !== previous[key]) patch[key] = new Date(values[key]).toISOString();
      }
      if (!errors.maintenanceStartsAt && !errors.maintenanceEndsAt) {
        const start = Date.parse(patch.maintenanceStartsAt ?? data.maintenanceStartsAt ?? "");
        const end = Date.parse(patch.maintenanceEndsAt ?? data.maintenanceEndsAt ?? "");
        if (!(end > start)) errors.maintenanceEndsAt = "结束时间必须晚于开始时间";
        else if (end <= now) errors.maintenanceEndsAt = "结束时间必须晚于现在";
      }
    }
  }
  return { changes: Object.keys(patch).length, patch: { ...patch, expectedUpdatedAt: data.updatedAt }, errors };
}
