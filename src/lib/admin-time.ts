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
