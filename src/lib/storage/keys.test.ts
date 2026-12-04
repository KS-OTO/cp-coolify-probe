/**
 * 对象键工具测试。
 *
 * 用户故事（#90 US-2/US-3）：更换/删除头像后清理旧对象时，必须只有
 * 「同 scope + 同 owner + 已知 publicBase」的键才被解析通过，其余一律拒绝，
 * 防跨用户删除与路径穿越。
 */
import { describe, expect, it } from "bun:test";

import { assertSafeObjectKey, buildObjectKey, extractOwnedKey, extractScopedKey } from "./keys";
import { getScopeDef } from "./registry";

const AVATAR = getScopeDef("avatar");
const SITE_LOGO = getScopeDef("site-logo");

describe("对象键工具", () => {
  describe("buildObjectKey", () => {
    it("生成 scope/owner/nanoid.ext 形态的键", () => {
      const key = buildObjectKey(AVATAR, "u1", "image/png");
      expect(key).toMatch(/^avatars\/u1\/[A-Za-z0-9_-]{21}\.png$/);
    });

    it("同 owner 连续生成的键互不相同", () => {
      const a = buildObjectKey(AVATAR, "u1", "image/webp");
      const b = buildObjectKey(AVATAR, "u1", "image/webp");
      expect(a).not.toBe(b);
    });

    it("未知 Content-Type 抛错", () => {
      expect(() => buildObjectKey(AVATAR, "u1", "image/gif")).toThrow();
    });
  });

  describe("assertSafeObjectKey", () => {
    it("接受合法三段键", () => {
      expect(() => assertSafeObjectKey("avatars/u1/AbC123.webp")).not.toThrow();
      expect(() => assertSafeObjectKey("docs/u1/report.pdf")).not.toThrow();
    });

    it("拒绝路径穿越与非法形态", () => {
      const invalid = [
        "",
        "/abs/a.png",
        "root.png",
        "avatars/u1/a.png/",
        "avatars//a.png",
        "avatars/u1/../../etc.png",
        "avatars\\u1\\a.png",
        "avatars/u1/a b.png",
        "avatars/../secret.png",
      ];
      for (const key of invalid) {
        expect(() => assertSafeObjectKey(key)).toThrow();
      }
    });
  });

  describe("extractOwnedKey", () => {
    const bases = ["/api/uploads", "https://dl-img-01-cn-dev.api.18bit.cn"] as const;

    it("解析 local 直链且键归属本 owner", () => {
      const key = extractOwnedKey("/api/uploads/avatars/u1/AbC123.webp", AVATAR, "u1", bases);
      expect(key).toBe("avatars/u1/AbC123.webp");
    });

    it("解析 S3 CDN 直链且键归属本 owner", () => {
      const url = "https://dl-img-01-cn-dev.api.18bit.cn/avatars/u1/XyZ789.webp";
      expect(extractOwnedKey(url, AVATAR, "u1", bases)).toBe("avatars/u1/XyZ789.webp");
    });

    it("跨 owner 键返回 null（拒绝删除他人对象）", () => {
      const url = "/api/uploads/avatars/u2/AbC123.webp";
      expect(extractOwnedKey(url, AVATAR, "u1", bases)).toBeNull();
    });

    it("未知前缀 URL 返回 null（拒绝删除外部对象，如 OAuth 头像）", () => {
      expect(extractOwnedKey("https://cdn.example.com/a.png", AVATAR, "u1", bases)).toBeNull();
    });

    it("含穿越段的键返回 null", () => {
      expect(extractOwnedKey("/api/uploads/avatars/u1/../../x.webp", AVATAR, "u1", bases)).toBeNull();
    });

    it("scope 前缀不匹配返回 null（avatar scope 不接受 docs 键）", () => {
      expect(extractOwnedKey("/api/uploads/docs/u1/x.pdf", AVATAR, "u1", bases)).toBeNull();
    });
  });

  describe("extractScopedKey（无 owner 的共享品牌 scope）", () => {
    const bases = ["/api/uploads", "https://cdn.example.com"] as const;

    it("解析本 scope 前缀且键形态合法", () => {
      expect(extractScopedKey("/api/uploads/branding/site-logo/AbC123.png", SITE_LOGO, bases)).toBe(
        "branding/site-logo/AbC123.png",
      );
    });

    it("拒绝其他 scope 前缀", () => {
      expect(extractScopedKey("/api/uploads/avatars/u1/x.png", SITE_LOGO, bases)).toBeNull();
    });

    it("拒绝未知域名与穿越键", () => {
      expect(extractScopedKey("https://evil.example/branding/site-logo/x.png", SITE_LOGO, bases)).toBeNull();
      expect(extractScopedKey("/api/uploads/branding/site-logo/../../x.png", SITE_LOGO, bases)).toBeNull();
    });
  });
});
