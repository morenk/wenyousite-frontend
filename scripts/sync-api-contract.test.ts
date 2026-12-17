// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";

const script = resolve("scripts/sync-api-contract.mjs");
const roots: string[] = [];
const defaultEnvironment = { ...process.env, WENYOUSITE_BACKEND_ROOT: "", BACKEND_CONTRACT_REF: "" };
function workspace() {
  const root = mkdtempSync(join(tmpdir(), "wenyou-contract-sync-"));
  roots.push(root);
  const backend = join(root, "wenyousite-backend/contracts");
  const frontend = join(root, "wenyousite-frontend");
  mkdirSync(backend, { recursive: true });
  mkdirSync(join(frontend, "contracts"), { recursive: true });
  const fixtures = {
    "admin-font-management-v1-fixtures.json": { fixtureVersion: 1, apiContractVersion: "test", authorizationRuleVersion: "admin-font-upload-v1", pageSize: 20, createCases: [] },
    ...Object.fromEntries(["thread-font-runtime-policy-v2.json", "thread-font-runtime-policy-v2.schema.json", "thread-font-runtime-policy-v2-fixtures.json"].map(name => [name, JSON.parse(readFileSync(resolve("contracts", name), "utf8"))])),
    ...Object.fromEntries(["markdown-text-font-v2-fixtures.json", "markdown-text-font-v2.schema.json", "thread-font-dynamic-v2-fixtures.json", "thread-font-manifest-v2.schema.json", "thread-font-runtime-policy-v3.json", "thread-font-runtime-policy-v3.schema.json", "thread-font-v1-import-map.json"].map(name => [name, JSON.parse(readFileSync(resolve("contracts", name), "utf8"))])),
    "markdown-text-font-v1-fixtures.json": { version: 1, validCases: [], invalidSources: [] },
    "markdown-text-font-v1.schema.json": { $schema: "https://json-schema.org/draft/2020-12/schema" },
    "thread-font-catalog-v1.json": { schemaVersion: 1, fontVersion: 1, fonts: [] },
    "thread-font-manifest-v1.json": { schemaVersion: 1, fonts: [] },
    "thread-font-manifest-v1.schema.json": { $schema: "https://json-schema.org/draft/2020-12/schema" },
    "markdown-text-color-v1-fixtures.json": { version: 1, validCases: [], invalidSources: [] },
    "markdown-text-color-v1.schema.json": { $schema: "https://json-schema.org/draft/2020-12/schema" },
    "rp-identity-profile-post.v1.fixtures.json": { version: 1, contractVersion: "test", capability: "rpIdentityProfileSupported", cases: [] },
    "markdown-v6-role-mentions-fixtures.json": { contractVersion: "test", markdownContractVersion: 6, activeMarkdownContractVersion: 5, cases: [] },
    "thread-identity.v1.fixtures.json": { version: 1, httpContractVersion: "test", cases: [] },
    "discussion-navigation.v1.json": { version: 1, contractVersion: "test", scenarios: [] },
    "markdown-inline-combinations-v1-fixtures.json": { contract: "wenyousite-markdown-inline-combinations", version: 1, markSets: Array.from({ length: 32 }, (_, index) => ({ id: `m${index}`, marks: {} })) },
    "markdown-inline-combinations-v1.schema.json": { $schema: "http://json-schema.org/draft-07/schema#" },
    "rich-text-behavior-v1-fixtures.json": { contract: "wenyousite-rich-text-behavior", version: 1, revision: 2 },
    "rich-text-behavior-v1.schema.json": { $schema: "http://json-schema.org/draft-07/schema#" },
    "rich-text-behavior-results-v1.schema.json": { $schema: "http://json-schema.org/draft-07/schema#" },
    "thread-cover-media-v1-fixtures.json": { schemaVersion: 1, cases: [] },
    "media-display-v1-fixtures.json": { schemaVersion: 1, contractVersion: "test", cases: [] },
    "markdown-block-boundary-v1-fixtures.json": { contract: "wenyousite-markdown-block-boundary", version: 1, markdownContractVersion: 5, cases: [] },
    "markdown-editor-newline-v1-fixtures.json": { contract: "wenyousite-editor-newline", version: 1 },
    "markdown-audio-v1-fixtures.json": { version: 1, markdownContractVersion: 5, cases: [], invalidProjectionCases: [] },
    "markdown-audio-v1.schema.json": { $schema: "https://json-schema.org/draft/2020-12/schema" },
    "thread-export-v1-fixtures.json": { version: 1, apiContractVersion: "test", formats: [], retryCases: [] },
    "openapi.json": { openapi: "3.0.3", info: { version: "test" } },
    "internal-reference-v1-fixtures.json": { contract: "wenyousite-internal-reference", version: 1 },
    "editor-clipboard-v2-fixtures.json": { contract: "wenyousite-editor-clipboard", version: 2 },
    "markdown-v4-fixtures.json": { contract: "wenyousite-markdown", version: 4 },
    "markdown-v4-nodes-fixtures.json": { contract: "wenyousite-markdown-nodes", version: 1 },
    "markdown-editor-roundtrip-v7-fixtures.json": { contract: "wenyousite-markdown-editor-roundtrip", version: 7 },
    "markdown-v5-image-alignment-fixtures.json": { contract: "wenyousite-markdown-image-alignment", version: 2 },
  };
  for (const [name, value] of Object.entries(fixtures)) writeFileSync(join(backend, name), JSON.stringify(value));
  writeFileSync(join(frontend, "contracts/markdown-editor-roundtrip-v6-fixtures.json"), "old");
  writeFileSync(join(frontend, "contracts/private-notes.txt"), "keep");
  return { frontend, backend, fixtures };
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

test("同步全部 Markdown 事实源，只淘汰旧版 fixture，重复同步不变", () => {
  const { frontend, backend, fixtures } = workspace();
  for (let pass = 0; pass < 2; pass++) {
    execFileSync(process.execPath, [script], { env: defaultEnvironment, cwd: frontend });
    for (const name of Object.keys(fixtures)) {
      expect(readFileSync(join(frontend, "contracts", name), "utf8"))
        .toBe(readFileSync(join(backend, name), "utf8"));
    }
    expect(existsSync(join(frontend, "contracts/markdown-editor-roundtrip-v6-fixtures.json"))).toBe(false);
    expect(readFileSync(join(frontend, "contracts/private-notes.txt"), "utf8")).toBe("keep");
  }
});

test("来源损坏时在覆盖或清理前拒绝", () => {
  const { frontend, backend } = workspace();
  writeFileSync(join(backend, "markdown-v5-image-alignment-fixtures.json"), "{}");
  expect(() => execFileSync(process.execPath, [script], { env: defaultEnvironment, cwd: frontend, stdio: "pipe" })).toThrow();
  expect(readFileSync(join(frontend, "contracts/markdown-editor-roundtrip-v6-fixtures.json"), "utf8")).toBe("old");
  expect(existsSync(join(frontend, "contracts/openapi.json"))).toBe(false);
});

test("指定已导出块边界契约时只同步该文件，不夹带接口或清理其他 fixture", () => {
  const { frontend, backend } = workspace();
  const name = "markdown-block-boundary-v1-fixtures.json";
  execFileSync(process.execPath, [script, "--block-boundary-source", join(backend, name)], { env: defaultEnvironment, cwd: frontend });
  expect(readFileSync(join(frontend, "contracts", name), "utf8")).toBe(readFileSync(join(backend, name), "utf8"));
  expect(existsSync(join(frontend, "contracts/openapi.json"))).toBe(false);
  expect(readFileSync(join(frontend, "contracts/markdown-editor-roundtrip-v6-fixtures.json"), "utf8")).toBe("old");
  const before = readFileSync(join(frontend, "contracts", name), "utf8");
  writeFileSync(join(backend, name), "{}");
  expect(() => execFileSync(process.execPath, [script, "--block-boundary-source", join(backend, name)], { env: defaultEnvironment, cwd: frontend, stdio: "pipe" })).toThrow();
  expect(readFileSync(join(frontend, "contracts", name), "utf8")).toBe(before);
});

test("同步使用指定后端目录，缺失来源不会写入", () => {
  const { frontend, backend } = workspace();
  const other = workspace();
  const selected = resolve(other.backend, "..");
  const run = (source: string) => execFileSync(process.execPath, [script], {
    cwd: frontend, env: { ...defaultEnvironment, WENYOUSITE_BACKEND_ROOT: source }, stdio: "pipe",
  });
  writeFileSync(join(backend, "openapi.json"), "{}");
  expect(() => run(selected)).not.toThrow();
  expect(readFileSync(join(frontend, "contracts/openapi.json"), "utf8"))
    .toBe(readFileSync(join(other.backend, "openapi.json"), "utf8"));
  expect(() => run(join(selected, "missing"))).toThrow();
});

test("精确提交同步忽略后端未提交修改，并包含封面黄金fixture", () => {
  const { frontend, backend } = workspace();
  const root = resolve(backend, "..");
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: "pipe" });
  git("init", "-q"); git("config", "user.name", "Contract Test"); git("config", "user.email", "contract@example.invalid");
  git("add", "contracts"); git("commit", "-qm", "fixture");
  const revision = git("rev-parse", "HEAD").trim();
  const committed = readFileSync(join(backend, "openapi.json"), "utf8");
  writeFileSync(join(backend, "openapi.json"), "uncommitted");
  const output = execFileSync(process.execPath, [script], { cwd: frontend, encoding: "utf8",
    env: { ...defaultEnvironment, BACKEND_CONTRACT_REF: revision, WENYOUSITE_BACKEND_ROOT: root } });
  expect(output).toContain(revision);
  expect(readFileSync(join(frontend, "contracts/openapi.json"), "utf8")).toBe(committed);
  expect(existsSync(join(frontend, "contracts/thread-cover-media-v1-fixtures.json"))).toBe(true);
  for (const name of ["thread-font-runtime-policy-v2.json", "thread-font-runtime-policy-v2.schema.json", "thread-font-runtime-policy-v2-fixtures.json"]) expect(readFileSync(join(frontend, "contracts", name), "utf8")).toBe(git("show", revision + ":contracts/" + name));
  expect(existsSync(join(frontend, "contracts/markdown-block-boundary-v1-fixtures.json"))).toBe(true);
});


test.each([
  { apiContractVersion: "other" },
  { authorizationRuleVersion: "unknown" },
  { pageSize: 10 },
])("字体管理夹具不匹配时不写入半套契约：%j", (override) => {
  const { frontend, backend, fixtures } = workspace();
  const name = "admin-font-management-v1-fixtures.json";
  writeFileSync(join(backend, name), JSON.stringify({ ...fixtures[name], ...override }));
  expect(() => execFileSync(process.execPath, [script], { env: defaultEnvironment, cwd: frontend, stdio: "pipe" }))
    .toThrow(/字体管理契约不是同版本 v1/u);
  expect(existsSync(join(frontend, "contracts/openapi.json"))).toBe(false);
  expect(readFileSync(join(frontend, "contracts/markdown-editor-roundtrip-v6-fixtures.json"), "utf8")).toBe("old");
});
