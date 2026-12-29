/** 与服务端 class-validator 的 isLength 一致。样式选择符只与紧邻的非选择符合计一次。 */
export function writingLength(value: string) {
  let length = 0;
  let canCombine = false;
  for (const character of value) {
    const selector = character === "\uFE0F" || character === "\uFE0E";
    if (!selector || !canCombine) length++;
    canCombine = !selector;
  }
  return length;
}

export const BODY_LIMIT = 10_000;
