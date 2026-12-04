/**
 * 内部层开源导出面占位文件断言。
 *
 * 导出管道以本目录文件替换 src/extensions/*.ts 接线文件：
 * 占位注册必须保持为空（编译完整、行为完整、无内部泄漏）。
 */
import { describe, it, expect } from "bun:test";

import { navExtensions } from "./admin-nav";
import { internalAdminRouter } from "./admin-router";
import { userDetailExtraTabs } from "./admin-user-tabs";
import { internalAppRouter } from "./app-rest-router";

describe("内部层导出面占位（空注册）", () => {
  it("admin-nav：导航扩展注册为空数组", () => {
    expect(navExtensions).toEqual([]);
  });

  it("admin-router：内部 Admin oRPC 路由为空对象", () => {
    expect(internalAdminRouter).toEqual({});
  });

  it("admin-user-tabs：用户详情扩展 tab 注册为空数组", () => {
    expect(userDetailExtraTabs).toEqual([]);
  });

  it("app-rest-router：App REST oRPC 路由为空对象", () => {
    expect(internalAppRouter).toEqual({});
  });
});
