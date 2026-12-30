import { createRef } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { MilkdownEditor } from "../milkdown-editor-core";
import type { EditorCursor, EditorSubmissionHandle } from "../use-editor-submission";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/api/hooks/use-api-meta", () => ({ useApiMeta: () => ({ data: { markdownContractVersion: 5 } }) }));
vi.mock("@/api/hooks/use-save-draft", () => ({ useSaveDraft: () => ({ mutateAsync: vi.fn() }) }));
afterEach(cleanup);
afterAll(async () => { await new Promise(resolve => setTimeout(resolve, 3100)); });

const content = "😀" + "一段长回复".repeat(200);
const cursor = { position: 503, documentSize: content.length + 2, markdownVersion: 5 };

async function mount(initialCursor: EditorCursor) {
  const ref = createRef<EditorSubmissionHandle>();
  const onChange = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <MilkdownEditor defaultValue={content} editorRef={ref} initialCursor={initialCursor} onChange={onChange} />
  </QueryClientProvider>);
  await waitFor(() => expect(ref.current?.getCursor?.()).toBeDefined());
  return { ref, onChange };
}

test("恢复长回复的文档位置不会改写正文", async () => {
  const { ref, onChange } = await mount(cursor);
  await waitFor(() => expect(ref.current?.getCursor?.()).toEqual(cursor));
  expect(ref.current?.flush()).toBe(content);
  expect(ref.current?.getCursor?.("另" + content.slice(1))).toBeUndefined();
  expect(onChange).not.toHaveBeenCalled();
});

test.each([{ position: 2 }, { position: 5000 }, { documentSize: 42 }, { markdownVersion: 4 }])(
  "丢弃在代理对之间、越界、文档大小或协议不符的位置 %j", async override => {
    const { ref } = await mount({ ...cursor, ...override });
    expect(ref.current?.getCursor?.()?.position).toBe(1);
    expect(ref.current?.flush()).toBe(content);
  },
);
