/**
 * OpenAPI 成功响应描述本地化单测。
 */
import { describe, expect, it } from "bun:test";

import { localizeSpecSuccessDescriptions } from "./app-response-localization";

describe("localizeSpecSuccessDescriptions", () => {
  it("把生成器默认的英文成功描述本地化为中文（仅 2xx/3xx）", () => {
    const doc = {
      paths: {
        "/x": {
          get: {
            responses: {
              "200": { description: "OK" },
              "201": { description: "Created" },
              "204": { description: "No Content" },
              "302": { description: "Found" },
              "404": { description: "Not Found" },
            },
          },
        },
      },
    };
    localizeSpecSuccessDescriptions(doc);
    const responses = doc.paths["/x"].get.responses;
    expect(responses["200"].description).toBe("成功");
    expect(responses["201"].description).toBe("成功");
    expect(responses["204"].description).toBe("成功");
    expect(responses["302"].description).toBe("Found");
    expect(responses["404"].description).toBe("Not Found");
  });

  it("畸形文档（null / 无 paths / responses 非对象）静默跳过", () => {
    expect(() => localizeSpecSuccessDescriptions(null)).not.toThrow();
    expect(() => localizeSpecSuccessDescriptions({})).not.toThrow();
    const doc = { paths: { "/x": { get: { responses: null } } } };
    expect(() => localizeSpecSuccessDescriptions(doc)).not.toThrow();
  });
});
