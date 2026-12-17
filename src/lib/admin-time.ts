import { format, isValid } from "date-fns";

export function localMinute(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  return isValid(date) ? format(date, "yyyy-MM-dd'T'HH:mm") : "";
}

/** 浏览器可将无效日或夏令时缺口归一到其他时刻，提交前按输入原样回验。 */
export function isFutureLocalMinute(value: string, now = Date.now()) {
  return Boolean(value) && localMinute(value) === value && new Date(value).getTime() > now;
}

/** 管理列表日期以北京时间自然日计，拒绝 JavaScript 自动滚动到下月的非法日期。 */
export function adminBeijingDate(value: string, end = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const day = new Date(value + "T00:00:00.000Z");
  if (!isValid(day) || day.toISOString().slice(0, 10) !== value) return undefined;
  return new Date(value + (end ? "T23:59:59.999+08:00" : "T00:00:00+08:00")).toISOString();
}

export function dateRangeIssue(from: string, to: string, maxDays?: number) {
  const start = adminBeijingDate(from);
  const end = adminBeijingDate(to);
  if ((from && !start) || (to && !end)) return "请输入有效日期";
  if (start && end) {
    if (from > to) return "结束日期不能早于开始日期";
    if (maxDays && Date.parse(end) - Date.parse(start) >= maxDays * 86_400_000) return `日期范围最多 ${maxDays} 天`;
  }
  return null;
}
