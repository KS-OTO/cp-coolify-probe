/**
 * 存储类型契约测试。
 *
 * 用户故事（#90 US-5）：启用清单与 scope 目录一一对应，防止「目录有声明、
 * 启用清单漂移」或反向遗漏。
 */
import { describe, expect, it } from "bun:test";

import { SCOPE_CATALOG } from "./registry";
import { ENABLED_SCOPES } from "./types";

describe("存储类型契约", () => {
  it("启用清单是 scope 目录的子集", () => {
    for (const scope of ENABLED_SCOPES) {
      expect(SCOPE_CATALOG[scope]).toBeDefined();
    }
  });

  it("当前启用 avatar 与站点 logo 两个上传 Action", () => {
    expect(ENABLED_SCOPES).toEqual(["avatar", "site-logo"]);
  });

  it("目录内每个 scope 的声明字段完备", () => {
    for (const def of Object.values(SCOPE_CATALOG)) {
      expect(def.mimeTypes.length).toBeGreaterThan(0);
      expect(def.maxBytes).toBeGreaterThan(0);
      // ownerless scope（如全局 content 类）模板可不含 {ownerId}，键边界由 scope 前缀保证
      expect(def.pathTemplate.length).toBeGreaterThan(0);
      expect(def.pathTemplate.startsWith("/")).toBe(false);
      expect(["public", "presign"]).toContain(def.access);
    }
  });
});
