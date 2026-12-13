/** OpenAPI 契约门禁：生成到临时目录并与跟踪类型比较，同时禁止 hooks 恢复影子响应类型。 */

import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { backendContractSource, assertBackendContract } from "./backend-contract-source.mjs";

import { backendContractRoot } from "./backend-contract-root.mjs";

const frontendRoot = process.cwd();
const backend = backendContractSource(backendContractRoot(frontendRoot));
const trackedContract = resolve(frontendRoot, "contracts/openapi.json");
const trackedTypes = resolve(frontendRoot, "src/api/types.ts");
const hooksRoot = resolve(frontendRoot, "src/api/hooks");
const tempRoot = mkdtempSync(join(tmpdir(), "wenyousite-api-contract-"));
const generatedTypes = join(tempRoot, "types.ts");

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sourceFiles(path);
    }
    return entry.isFile() && /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

try {
  for (const name of ["thread-export-v1-fixtures.json", "admin-font-management-v1-fixtures.json", "markdown-text-font-v2-fixtures.json", "markdown-text-font-v2.schema.json", "thread-font-dynamic-v2-fixtures.json", "thread-font-manifest-v2.schema.json", "thread-font-runtime-policy-v3.json", "thread-font-runtime-policy-v3.schema.json", "thread-font-v1-import-map.json", "markdown-text-font-v1-fixtures.json", "markdown-text-font-v1.schema.json", "thread-font-catalog-v1.json", "thread-font-manifest-v1.json", "thread-font-manifest-v1.schema.json", "thread-font-runtime-policy-v2.json", "thread-font-runtime-policy-v2.schema.json", "thread-font-runtime-policy-v2-fixtures.json", "markdown-text-color-v1-fixtures.json", "markdown-text-color-v1.schema.json", "rp-identity-profile-post.v1.fixtures.json", "markdown-v6-role-mentions-fixtures.json", "thread-identity.v1.fixtures.json", "discussion-navigation.v1.json", "openapi.json", "internal-reference-v1-fixtures.json", "editor-clipboard-v2-fixtures.json", "thread-cover-media-v1-fixtures.json", "media-display-v1-fixtures.json", "markdown-block-boundary-v1-fixtures.json", "markdown-inline-combinations-v1-fixtures.json", "markdown-inline-combinations-v1.schema.json"]) {
    if (process.env.WENYOUSITE_BACKEND_ROOT && !backend.exists(name)) throw new Error("指定后端来源缺少契约：" + name);
    assertBackendContract(backend, name, readFileSync(resolve(frontendRoot, "contracts", name), "utf8"));
  }
  console.log("Validated backend contract source " + backend.description);
  execFileSync(
    resolve(frontendRoot, "node_modules/.bin/openapi-typescript"),
    [trackedContract, "-o", generatedTypes],
    { cwd: frontendRoot, stdio: "inherit" },
  );

  if (readFileSync(trackedTypes, "utf8") !== readFileSync(generatedTypes, "utf8")) {
    throw new Error(
      "src/api/types.ts 与固定 OpenAPI 不一致；请运行 pnpm generate:api 并提交结果。",
    );
  }

  const hookFailures = sourceFiles(hooksRoot).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    const failures = [];
    if (source.includes("as unknown as")) failures.push("包含 as unknown as");
    if (/interface\s+\w*Response\b/.test(source)) {
      failures.push("手写 Response interface");
    }
    return failures.map((failure) => `${file}: ${failure}`);
  });
  if (hookFailures.length > 0) {
    throw new Error(`API hooks 必须使用生成契约：\n${hookFailures.join("\n")}`);
  }

  console.log("OpenAPI generated types are current and API hooks use generated contracts");
} finally {
  if (statSync(tempRoot).isDirectory()) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}
