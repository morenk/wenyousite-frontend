import { describe, expect, test } from "vitest";

import exportFixture from "../../../../contracts/thread-export-v1-fixtures.json";

import { filenameFromResponse, isThreadExportMediaLimitError } from "@/api/hooks/use-thread-export";

describe("filenameFromResponse", () => {
  test("无文件名时使用主题 ID 回退", () => {
    expect(filenameFromResponse(new Response(), "thread-1")).toBe("wenyou-thread-thread-1.zip");
  });
  test("优先解析 UTF-8 标题文件名", () => {
    const response = new Response(null, {
      headers: {
        "content-disposition":
          "attachment; filename=\"wenyou-thread-export.zip\"; filename*=UTF-8''%E6%98%9F%E6%B5%B7%20%E7%AC%AC%E4%B8%80%E7%AB%A0.zip",
      },
    });

    expect(filenameFromResponse(response, "thread-1")).toBe("星海 第一章.zip");
  });

  test("UTF-8 文件名损坏时回退兼容文件名", () => {
    const response = new Response(null, {
      headers: {
        "content-disposition":
          'attachment; filename="wenyou-thread-export.zip"; filename*=UTF-8\'\'%E0%A4%A',
      },
    });

    expect(filenameFromResponse(response, "thread-1")).toBe("wenyou-thread-export.zip");
  });
});

describe("isThreadExportMediaLimitError", () => {
  test.each(exportFixture.retryCases)("HTTP $status、业务码 $code 的恢复路径", ({ status, code, retryWithoutMedia }) => {
    expect(isThreadExportMediaLimitError({ status, code })).toBe(retryWithoutMedia);
    expect(isThreadExportMediaLimitError({ statusCode: status, code })).toBe(retryWithoutMedia);
  });

  test("图片上限必须同时匹配 HTTP 413 和业务码，不能依据文案判断", () => {
    expect(isThreadExportMediaLimitError({ status: 413, message: "档案图片超过 64 MiB 上限，可关闭图片打包后重试" })).toBe(false);
    expect(isThreadExportMediaLimitError({ status: 500, code: 41301 })).toBe(false);
    expect(isThreadExportMediaLimitError({ code: 41301 })).toBe(false);
    expect(isThreadExportMediaLimitError(null)).toBe(false);
  });
});
