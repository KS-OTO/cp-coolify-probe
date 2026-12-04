/**
 * 用户故事：作为运维者，我希望在未配置 DATABASE_URL 时数据库模块**导入即失败**，
 * 并给出指向 `.env.local` 的可操作提示——而不是等到首次查询时才在运行期崩溃。
 *
 * 说明：ESM 模块求值错误会被运行时缓存（同一文件内二次 import 只会重抛同一错误），
 * 因此该分支需要独立的测试文件，与正常初始化路径（index.test.ts）隔离。
 */
import { describe, expect, it } from "bun:test";

describe("Drizzle 数据库连接 — 缺少 DATABASE_URL", () => {
  it("导入即抛出可操作错误（提示检查 .env.local）", async () => {
    const original = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await expect(import("./index")).rejects.toThrow("DATABASE_URL is not set. Check your .env.local file.");
    } finally {
      process.env.DATABASE_URL = original;
    }
  });
});
