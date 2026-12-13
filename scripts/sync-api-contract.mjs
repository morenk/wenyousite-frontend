/** 将后端契约同步到前端，候选分支可指定 BACKEND_CONTRACT_REF 精确提交。 */
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { backendContractSource } from "./backend-contract-source.mjs";

import { backendContractRoot } from "./backend-contract-root.mjs";

const boundaryName = "markdown-block-boundary-v1-fixtures.json";
function readBoundaryContract(body) {
  const fixture = JSON.parse(body);
  if (fixture.contract !== "wenyousite-markdown-block-boundary" || fixture.version !== 1
    || fixture.markdownContractVersion !== 5 || !Array.isArray(fixture.cases)) {
    throw new Error("后端块边界契约不是 Markdown v5 的 block-boundary v1");
  }
}
// 仅同步已提交产物导出的单份块边界契约，不夹带其他接口变化。
if (process.argv[2] === "--block-boundary-source") {
  if (!process.argv[3] || process.argv.length !== 4) throw new Error("需要一个已提交块边界契约路径");
  const body = readFileSync(process.argv[3], "utf8"); readBoundaryContract(body);
  mkdirSync(resolve(process.cwd(), "contracts"), { recursive: true });
  writeFileSync(resolve(process.cwd(), "contracts", boundaryName), body);
  console.log("Synced Markdown v5 block-boundary v1 fixture");
  process.exit(0);
}
if (process.argv.length > 2) throw new Error("未知契约同步参数");
const source = backendContractSource(backendContractRoot());
const target = resolve(process.cwd(), "contracts");
const contract = JSON.parse(source.read("openapi.json"));
if (!/^3\.0\./.test(contract.openapi ?? "") || !contract.info?.version) throw new Error("后端契约必须是有版本的 OpenAPI 3.0.x");
for (const [name, identity, version] of [
  ["internal-reference-v1-fixtures.json", "wenyousite-internal-reference", 1],
  ["editor-clipboard-v2-fixtures.json", "wenyousite-editor-clipboard", 2],
  ["markdown-editor-newline-v1-fixtures.json", "wenyousite-editor-newline", 1],
]) {
  const value = JSON.parse(source.read(name));
  if (value.contract !== identity || value.version !== version) throw new Error(name + " 契约不匹配");
}
const inlineCombinationFiles = ["markdown-inline-combinations-v1-fixtures.json", "markdown-inline-combinations-v1.schema.json"];
const combinations = JSON.parse(source.read(inlineCombinationFiles[0]));
if (combinations.contract !== "wenyousite-markdown-inline-combinations" || combinations.version !== 1
  || combinations.markSets?.length !== 32) throw new Error("后端行内格式组合契约不是 v1");
if (JSON.parse(source.read(inlineCombinationFiles[1])).$schema !== "http://json-schema.org/draft-07/schema#") {
  throw new Error("后端行内格式组合 schema 无效");
}
const textColorFiles = ["markdown-text-color-v1-fixtures.json", "markdown-text-color-v1.schema.json"];
const textColors = JSON.parse(source.read(textColorFiles[0]));
if (textColors.version !== 1 || !Array.isArray(textColors.validCases) || !Array.isArray(textColors.invalidSources)) throw new Error("后端字体颜色契约不是 v1");
if (JSON.parse(source.read(textColorFiles[1])).$schema !== "https://json-schema.org/draft/2020-12/schema") throw new Error("后端字体颜色 schema 无效");
const behaviorFiles = ["rich-text-behavior-v1-fixtures.json", "rich-text-behavior-v1.schema.json", "rich-text-behavior-results-v1.schema.json"];
for (const name of behaviorFiles) {
  const value = JSON.parse(source.read(name));
  if (name.endsWith("-fixtures.json")
    ? value.contract !== "wenyousite-rich-text-behavior" || value.version !== 1
    : value.$schema !== "http://json-schema.org/draft-07/schema#") throw new Error(`后端富文本行为契约无效：${name}`);
}
readBoundaryContract(source.read(boundaryName));
const cover = JSON.parse(source.read("thread-cover-media-v1-fixtures.json"));
if (cover.schemaVersion !== 1 || !Array.isArray(cover.cases)) throw new Error("后端列表封面契约不是 v1");
const display = JSON.parse(source.read("media-display-v1-fixtures.json"));
if (display.schemaVersion !== 1 || !Array.isArray(display.cases) || display.contractVersion !== contract.info.version) throw new Error("后端完整展示契约不是同版本 v1");
const isMarkdown = (name) => /^markdown-(?:v\d+(?:-nodes|-image-alignment|-role-mentions)?|editor-roundtrip-v\d+)-fixtures\.json$/.test(name);
const markdownFiles = source.list().filter(isMarkdown);
if (!markdownFiles.length) throw new Error("后端缺少 Markdown 契约");
for (const name of markdownFiles) {
  const value = JSON.parse(source.read(name));
  if (name === "markdown-v6-role-mentions-fixtures.json") {
    if (value.contractVersion !== contract.info.version || value.markdownContractVersion !== 6 || value.activeMarkdownContractVersion !== 5 || !Array.isArray(value.cases)) throw new Error(name + " 契约无效");
  } else if (!value.contract?.startsWith("wenyousite-markdown") || !Number.isInteger(value.version)) throw new Error(name + " 契约无效");
}
const discussionName = "discussion-navigation.v1.json";
const discussion = JSON.parse(source.read(discussionName));
if (discussion.version !== 1 || discussion.contractVersion !== contract.info.version || !Array.isArray(discussion.scenarios)) throw new Error("后端讨论定位契约不是同版本 v1");
const identityName = "thread-identity.v1.fixtures.json";
const identity = JSON.parse(source.read(identityName));
if (identity.version !== 1 || identity.httpContractVersion !== contract.info.version || !Array.isArray(identity.cases)) throw new Error("后端帖内身份契约不是同版本 v1");
const profileName = "rp-identity-profile-post.v1.fixtures.json";
const profile = JSON.parse(source.read(profileName));
if (profile.version !== 1 || profile.contractVersion !== contract.info.version || profile.capability !== "rpIdentityProfileSupported"
  || !Array.isArray(profile.cases)) throw new Error("后端角色资料契约不是同版本 v1");
const audioFiles = ["markdown-audio-v1-fixtures.json", "markdown-audio-v1.schema.json"];
const audio = JSON.parse(source.read(audioFiles[0]));
if (audio.version !== 1 || audio.markdownContractVersion !== 5 || !Array.isArray(audio.cases)
  || !Array.isArray(audio.invalidProjectionCases)) throw new Error("后端音频契约不是 audio v1");
if (JSON.parse(source.read(audioFiles[1])).$schema !== "https://json-schema.org/draft/2020-12/schema") throw new Error("后端音频 schema 无效");
const fontFiles = ["markdown-text-font-v2-fixtures.json", "markdown-text-font-v2.schema.json", "thread-font-dynamic-v2-fixtures.json", "thread-font-manifest-v2.schema.json", "thread-font-runtime-policy-v3.json", "thread-font-runtime-policy-v3.schema.json", "thread-font-v1-import-map.json", "markdown-text-font-v1-fixtures.json", "markdown-text-font-v1.schema.json", "thread-font-catalog-v1.json", "thread-font-manifest-v1.json", "thread-font-manifest-v1.schema.json", "thread-font-runtime-policy-v2.json", "thread-font-runtime-policy-v2.schema.json", "thread-font-runtime-policy-v2-fixtures.json"];
const fontCatalog = JSON.parse(source.read("thread-font-catalog-v1.json"));
if (fontCatalog.fontVersion !== 1 || fontCatalog.schemaVersion !== 1 || !Array.isArray(fontCatalog.fonts)) throw new Error("后端字体目录不是 v1");
const adminFontName = "admin-font-management-v1-fixtures.json";
const adminFonts = JSON.parse(source.read(adminFontName));
if (adminFonts.fixtureVersion !== 1 || adminFonts.apiContractVersion !== contract.info.version
  || adminFonts.authorizationRuleVersion !== "admin-font-upload-v1" || adminFonts.pageSize !== 20
  || !Array.isArray(adminFonts.createCases)) throw new Error("后端字体管理契约不是同版本 v1");
const exportName = "thread-export-v1-fixtures.json";
const threadExport = JSON.parse(source.read(exportName));
if (threadExport.version !== 1 || threadExport.apiContractVersion !== contract.info.version
  || !Array.isArray(threadExport.formats) || !Array.isArray(threadExport.retryCases)) {
  throw new Error("后端帖子导出契约不是同版本 v1");
}
const names = [exportName, adminFontName, ...fontFiles, profileName, identityName, discussionName, "openapi.json", "internal-reference-v1-fixtures.json", "editor-clipboard-v2-fixtures.json",
  "markdown-editor-newline-v1-fixtures.json", "thread-cover-media-v1-fixtures.json", "media-display-v1-fixtures.json", boundaryName, ...audioFiles, ...textColorFiles, ...behaviorFiles, ...inlineCombinationFiles, ...markdownFiles];
// 在写入前读取全部内容，来源缺失时不留下半套契约。
const contents = names.map((name) => [name, source.read(name)]);
mkdirSync(target, { recursive: true });
for (const [name, body] of contents) writeFileSync(resolve(target, name), body);
for (const name of readdirSync(target).filter(isMarkdown)) if (!markdownFiles.includes(name)) unlinkSync(resolve(target, name));
console.log("Synced API contract " + contract.info.version + " from " + source.description);
