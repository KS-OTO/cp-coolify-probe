/**
 * 图标注册表测试（src/config/icon-registry.ts）
 *
 * - iconRegistry：白名单映射（字符串名 → lucide 组件）
 * - resolveIcon：已知名解析、未知名/空名回退 null
 */
import { describe, it, expect } from "bun:test";

import { iconRegistry, resolveIcon } from "./icon-registry";

describe("iconRegistry（图标白名单）", () => {
  it("包含侧边栏常用图标键", () => {
    for (const key of [
      "layout-dashboard",
      "users",
      "id-card",
      "shield-check",
      "network",
      "scroll-text",
      "log-in",
      "file-text",
      "key-round",
      "key-square",
      "bell",
      "settings",
      "activity",
      "user-round",
      "sliders-horizontal",
      "link",
      "lock",
      // 内容运营（OCR：admin-routes 引用 megaphone/image）
      "megaphone",
      "image",
    ]) {
      expect(iconRegistry[key], `缺少 ${key}`).toBeDefined();
    }
  });

  it("每个注册值都是可渲染的组件（forwardRef 对象，含 render）", () => {
    for (const [key, icon] of Object.entries(iconRegistry)) {
      // lucide-react 图标为 forwardRef 组件对象（{ $$typeof, render }）
      expect(icon, `${key} 应为组件对象`).toBeTypeOf("object");
      expect(icon, `${key} 缺少 render`).toHaveProperty("render");
    }
  });
});

describe("resolveIcon（按名解析）", () => {
  it("已知图标名返回组件", () => {
    expect(resolveIcon("users")).toBe(iconRegistry["users"]);
    expect(resolveIcon("layout-dashboard")).toBe(iconRegistry["layout-dashboard"]);
  });

  it("未知图标名返回 null（不阻塞导航）", () => {
    expect(resolveIcon("not-a-real-icon")).toBeNull();
  });

  it("空名 / undefined 返回 null", () => {
    expect(resolveIcon(undefined)).toBeNull();
    expect(resolveIcon("")).toBeNull();
  });
});
