import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node } from "@milkdown/kit/prose/model";
import type { Selection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { MAX_DICE_ROLLS_PER_POST, parseDiceNotation, type DiceExpressionInput } from "@/lib/dice";
import { createInlineDiceNode, DICE_INLINE_NODE_NAME } from "@/lib/dice-inline";

export interface DiceTarget {
  view: EditorView;
  doc: Node;
  selection: Selection;
  count: number;
}

export function captureDiceTarget(view: EditorView): DiceTarget | null {
  if (view.isDestroyed || !view.editable || view.composing) return null;
  const { doc, selection } = view.state;
  let count = 0;
  doc.descendants(node => {
    if (node.type.name === DICE_INLINE_NODE_NAME) count++;
  });
  return { view, doc, selection, count };
}

export function isCurrentDiceTarget({ view, doc, selection }: DiceTarget) {
  return !view.isDestroyed && view.editable && !view.composing &&
    view.state.doc === doc && view.state.selection.eq(selection);
}

/** 只在上限阻止插入期间，允许删掉骰子后在原光标解锁。已可插入的旧选区不随正文漂移。 */
export function unlockDiceTarget(target: DiceTarget) {
  if (target.count < MAX_DICE_ROLLS_PER_POST || !target.selection.empty ||
      target.view.isDestroyed || !target.view.state.selection.eq(target.selection)) return null;
  const current = captureDiceTarget(target.view);
  return current && current.count < MAX_DICE_ROLLS_PER_POST ? current : null;
}

export function insertEditorDice(target: DiceTarget, notation: string): DiceExpressionInput | null {
  if (!isCurrentDiceTarget(target) || target.count >= MAX_DICE_ROLLS_PER_POST) return null;
  const { view } = target;
  const nodeType = view.state.schema.nodes[DICE_INLINE_NODE_NAME];
  const parsed = parseDiceNotation(notation);
  if (!nodeType || !parsed) return null;
  const dice = createInlineDiceNode(parsed.notation);
  if (!dice) return null;
  // 不继承周围的文字样式。使用替换后的实际光标，避免全选或跨段时猜测偏移。
  const tr = view.state.tr.replaceSelectionWith(nodeType.create(dice), false);
  if (tr.selection.$from.nodeBefore?.attrs.nodeId !== dice.nodeId) return null;
  view.dispatch(closeHistory(tr).scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
  view.focus();
  return {
    quantity: String(parsed.quantity),
    sides: String(parsed.sides),
    modifier: String(parsed.modifier),
  };
}
