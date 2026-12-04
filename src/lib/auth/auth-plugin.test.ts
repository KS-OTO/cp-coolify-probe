/**
 * auth-plugin 类型契约测试。
 *
 * 用户故事：作为插件作者，我从 `@/lib/auth/auth-plugin` 导入 `AuthPlugin` 类型并将其注册到
 * `AuthPluginRegister`（declare module 增强）时，希望该类型与官方 `@better-auth-ui/react`
 * 的插件槽位结构完全一致，且该模块不引入任何运行时负担。
 *
 * 契约：
 * - 本文件仅导出类型与模块增强，运行时命名空间为空（Object.keys 为空数组）
 * - `AuthPlugin` 与官方 `AuthPluginPrimitive<AuthPluginComponents, AuthViewProps, SettingsViewProps>`
 *   结构完全一致（expectTypeOf 编译期断言，bun:test 运行时为空操作）
 * - 模块增强已注册：`AuthPluginRegister["shadcn"]` 被收窄为 `AuthPlugin`
 * - `AuthViewProps` / `SettingsViewProps` 的字段形状（均可选）
 */
import { describe, expect, expectTypeOf, it } from "bun:test";

import type { AuthPluginRegister } from "@better-auth-ui/core";
import type { AuthPlugin as AuthPluginPrimitive, AuthPluginComponents } from "@better-auth-ui/react";

import * as authPluginModule from "./auth-plugin";
import type { AuthPlugin, AuthViewProps, SettingsViewProps } from "./auth-plugin";

describe("auth-plugin（纯类型模块）", () => {
  it("运行时无任何导出（仅类型与模块增强，零运行时负担）", () => {
    expect(Object.keys(authPluginModule)).toEqual([]);
  });

  it("AuthPlugin 结构与官方 AuthPluginPrimitive<AuthPluginComponents, AuthViewProps, SettingsViewProps> 完全一致", () => {
    expectTypeOf<AuthPlugin>().toEqualTypeOf<
      AuthPluginPrimitive<AuthPluginComponents, AuthViewProps, SettingsViewProps>
    >();
  });

  it("模块增强已注册：AuthPluginRegister['shadcn'] 收窄为 AuthPlugin", () => {
    expectTypeOf<AuthPluginRegister["shadcn"]>().toEqualTypeOf<AuthPlugin>();
  });

  it("AuthViewProps 字段形状（className / socialLayout / socialPosition 可选）", () => {
    expectTypeOf<AuthViewProps>().toMatchTypeOf<{
      className?: string;
      socialLayout?: "auto" | "horizontal" | "vertical" | "grid";
      socialPosition?: "top" | "bottom";
    }>();
  });

  it("SettingsViewProps 字段形状（className 可选）", () => {
    expectTypeOf<SettingsViewProps>().toMatchTypeOf<{ className?: string }>();
  });
});
