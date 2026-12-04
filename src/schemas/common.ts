import { z } from "zod";

/**
 * 通用 schema 定义
 *
 * @remarks
 * 所有模块共享的基础 schema，避免在各模块中重复定义。
 * 总文件集中在 src/schemas/，便于 zod-compiler AOT 编译严格限定扫描范围。
 */

/** 分页查询参数 */
export const PaginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1).describe("页码（从 1 开始）"),
  pageSize: z.coerce.number().int().positive().max(100).default(20).describe("每页条数（1-100）"),
});

/** Nano ID（URL-safe 21 字符） */
export const NanoIdSchema = z.string().length(21).describe("Nano ID（URL-safe 21 字符）");

/** 电子邮件 */
export const EmailSchema = z.email().max(255).describe("电子邮件地址");

/** ISO 8601 日期时间 */
export const DateTimeSchema = z.iso.datetime().describe("ISO 8601 日期时间");

/** 分页响应 */
export const PaginatedResponseSchema = <T extends z.ZodType>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema).describe("数据列表"),
    total: z.number().int().nonnegative().describe("总条数"),
    page: z.number().int().positive().describe("当前页码"),
    pageSize: z.number().int().positive().describe("每页条数"),
  });
