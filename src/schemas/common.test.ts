import { z } from "zod";

/**
 * 通用 Schema 单元测试
 *
 * 用户故事：
 * - 作为 API 开发者，我希望分页参数有合理的默认值和上限，确保分页查询安全可控
 * - 作为数据消费者，我希望 Nano ID 精确 21 字符，保证 ID 格式一致性
 * - 作为系统管理员，我希望邮件和日期时间格式被严格校验
 * - 作为 API 消费者，我希望分页响应结构包含完整的 items / total / page / pageSize
 */
import { describe, it, expect } from "bun:test";

import { PaginationSchema, NanoIdSchema, EmailSchema, DateTimeSchema, PaginatedResponseSchema } from "./common";

describe("PaginationSchema", () => {
  it("使用默认值时通过校验", () => {
    const result = PaginationSchema.safeParse({});
    expect(result.success).toBe(true);
    expect(result.success && result.data.page).toBe(1);
    expect(result.success && result.data.pageSize).toBe(20);
  });

  it("校验合法的自定义分页参数", () => {
    const result = PaginationSchema.safeParse({ page: 2, pageSize: 50 });
    expect(result.success).toBe(true);
    expect(result.success && result.data.page).toBe(2);
    expect(result.success && result.data.pageSize).toBe(50);
  });

  it("从字符串强制转换为数字", () => {
    const result = PaginationSchema.safeParse({ page: "3", pageSize: "30" });
    expect(result.success).toBe(true);
    expect(result.success && result.data.page).toBe(3);
    expect(result.success && result.data.pageSize).toBe(30);
  });

  it("接受最大每页条数 100", () => {
    const result = PaginationSchema.safeParse({ page: 1, pageSize: 100 });
    expect(result.success).toBe(true);
    expect(result.success && result.data.pageSize).toBe(100);
  });

  it("拒绝超过最大每页条数（101）", () => {
    const result = PaginationSchema.safeParse({ page: 1, pageSize: 101 });
    expect(result.success).toBe(false);
  });

  it("拒绝页码为 0", () => {
    const result = PaginationSchema.safeParse({ page: 0, pageSize: 10 });
    expect(result.success).toBe(false);
  });

  it("拒绝负数页码", () => {
    const result = PaginationSchema.safeParse({ page: -1, pageSize: 10 });
    expect(result.success).toBe(false);
  });

  it("拒绝每页条数为 0", () => {
    const result = PaginationSchema.safeParse({ page: 1, pageSize: 0 });
    expect(result.success).toBe(false);
  });

  it("拒绝非整型页码", () => {
    const result = PaginationSchema.safeParse({ page: 1.5, pageSize: 10 });
    expect(result.success).toBe(false);
  });
});

describe("NanoIdSchema", () => {
  it("校验合法的 21 字符 Nano ID", () => {
    const validId = "a".repeat(21);
    const result = NanoIdSchema.safeParse(validId);
    expect(result.success).toBe(true);
  });

  it("拒绝少于 21 字符的 ID", () => {
    const result = NanoIdSchema.safeParse("short");
    expect(result.success).toBe(false);
  });

  it("拒绝多于 21 字符的 ID", () => {
    const result = NanoIdSchema.safeParse("a".repeat(22));
    expect(result.success).toBe(false);
  });

  it("拒绝空字符串", () => {
    const result = NanoIdSchema.safeParse("");
    expect(result.success).toBe(false);
  });

  it("拒绝非字符串类型", () => {
    const result = NanoIdSchema.safeParse(123);
    expect(result.success).toBe(false);
  });
});

describe("EmailSchema", () => {
  it("校验合法的邮箱地址", () => {
    const result = EmailSchema.safeParse("user@example.com");
    expect(result.success).toBe(true);
  });

  it("校验含子域名的邮箱", () => {
    const result = EmailSchema.safeParse("admin@mail.example.co.uk");
    expect(result.success).toBe(true);
  });

  it("拒绝无效邮箱", () => {
    const result = EmailSchema.safeParse("not-an-email");
    expect(result.success).toBe(false);
  });

  it("拒绝空字符串", () => {
    const result = EmailSchema.safeParse("");
    expect(result.success).toBe(false);
  });

  it("拒绝超长邮箱（>255 字符）", () => {
    const longEmail = `${"a".repeat(250)}@example.com`;
    const result = EmailSchema.safeParse(longEmail);
    expect(result.success).toBe(false);
  });
});

describe("DateTimeSchema", () => {
  it("校验合法的 ISO 8601 日期时间", () => {
    const result = DateTimeSchema.safeParse("2026-07-24T10:30:00.000Z");
    expect(result.success).toBe(true);
  });

  it("校验不含毫秒的 ISO 日期时间", () => {
    const result = DateTimeSchema.safeParse("2026-07-24T10:30:00Z");
    expect(result.success).toBe(true);
  });

  it("拒绝无效日期", () => {
    const result = DateTimeSchema.safeParse("not-a-date");
    expect(result.success).toBe(false);
  });

  it("拒绝空字符串", () => {
    const result = DateTimeSchema.safeParse("");
    expect(result.success).toBe(false);
  });
});

describe("PaginatedResponseSchema", () => {
  const StringItemSchema = z.string();

  it("校验合法的分页响应", () => {
    const schema = PaginatedResponseSchema(StringItemSchema);
    const result = schema.safeParse({
      items: ["a", "b", "c"],
      total: 100,
      page: 1,
      pageSize: 20,
    });
    expect(result.success).toBe(true);
    expect(result.success && result.data.items).toEqual(["a", "b", "c"]);
    expect(result.success && result.data.total).toBe(100);
  });

  it("接受空列表", () => {
    const schema = PaginatedResponseSchema(StringItemSchema);
    const result = schema.safeParse({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
    expect(result.success).toBe(true);
    expect(result.success && result.data.items).toEqual([]);
    expect(result.success && result.data.total).toBe(0);
  });

  it("拒绝 items 类型不匹配", () => {
    const schema = PaginatedResponseSchema(StringItemSchema);
    const result = schema.safeParse({
      items: [1, 2, 3],
      total: 3,
      page: 1,
      pageSize: 20,
    });
    expect(result.success).toBe(false);
  });

  it("拒绝负数 total", () => {
    const schema = PaginatedResponseSchema(StringItemSchema);
    const result = schema.safeParse({
      items: ["a"],
      total: -1,
      page: 1,
      pageSize: 20,
    });
    expect(result.success).toBe(false);
  });

  it("拒绝缺失必填字段", () => {
    const schema = PaginatedResponseSchema(StringItemSchema);
    const result = schema.safeParse({ items: ["a"] });
    expect(result.success).toBe(false);
  });
});
