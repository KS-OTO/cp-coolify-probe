/**
 * oRPC 测试共享权限 mock（OCR-M1）
 *
 * hasPermission 现查库校验内置角色 enabled——单元测试无 DB 上下文，
 * 各 procedure 测试统一替换为「admin 恒过、其余按用例」的实现。
 * 每个测试文件使用独立模块实例（Bun isolate 运行，互不干扰）。
 */
import { mock } from "bun:test";

/** 权限判定 mock：admin 角色恒有权限，其余角色由用例按需覆盖 */
export const mockHasPermission = mock(async (role: string) => role === "admin");
