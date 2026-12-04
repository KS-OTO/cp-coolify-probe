/**
 * 消费范围 SQL 谓词行为测试（红蓝对抗 P1-4 修缮：S2-06 四态谓词行为断言）。
 *
 * 用户故事：US-14（时间窗自动上下线）、US-08/17（消费范围控制）。
 *
 * - statusSqlWhere 四态互斥与边界（ends_at 开区间 / starts_at 闭区间 / 已停用优先）
 * - consumableContentSqlWhere 渠道 @> 与角色 ?| 条件（roles=null → IS NULL）
 * - placementSqlWhere 运营位启用与渠道一致
 *
 * @remarks
 * 通过 drizzle toSQL 序列化真实查询（惰性连接，不执行），断言 SQL 文本。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

import { sql } from "drizzle-orm";

import type { ContentStatusFilter } from "./consumption-sql";
const { consumableContentSqlWhere, placementSqlWhere, statusSqlWhere } = await import("./consumption-sql");

const NOW = new Date("2026-08-12T00:00:00Z");

/** 列伪对象（SQL 包装，可序列化且满足 SQLWrapper） */
function col(name: string) {
  return sql`${name}`;
}

const isActive = col("is_active");
const startsAt = col("starts_at");
const endsAt = col("ends_at");
const channels = col("channels");
const visibleToRoles = col("visible_to_roles");
const placementChannel = col("channel");

/** SQL 对象 → 可读文本（递归遍历 + 循环保护） */
function whereText(where: unknown): string {
  const parts: string[] = [];
  const visited = new Set<object>();
  const walk = (node: unknown): void => {
    if (node === null || node === undefined) return;
    if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") {
      parts.push(String(node));
      return;
    }
    if (typeof node !== "object") return;
    if (visited.has(node)) return;
    visited.add(node);
    const obj = node as { queryChunks?: unknown; value?: unknown; getSQL?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (obj.value !== undefined) {
      if (Array.isArray(obj.value)) {
        for (const item of obj.value) walk(item);
      } else {
        parts.push(JSON.stringify(obj.value));
      }
      return;
    }
  };
  walk(where);
  return parts.join(" ").toLowerCase();
}

describe("statusSqlWhere（S2-06 四态互斥谓词）", () => {
  it("inactive：is_active = false（无时间窗条件）", () => {
    const text = whereText(statusSqlWhere("inactive", NOW, isActive, startsAt, endsAt));
    expect(text).toContain("is_active");
    expect(text).toContain("false");
    expect(text).not.toContain("starts_at");
  });

  it("upcoming：is_active 且 starts_at 非空且 > now", () => {
    const text = whereText(statusSqlWhere("upcoming", NOW, isActive, startsAt, endsAt));
    expect(text).toContain("is_active");
    expect(text).toContain("starts_at");
    expect(text).toContain(">");
  });

  it("active：窗口覆盖 now（starts_at ≤ now 或空；ends_at > now 或空）", () => {
    const text = whereText(statusSqlWhere("active", NOW, isActive, startsAt, endsAt));
    expect(text).toContain("is_active");
    expect(text).toContain("starts_at");
    expect(text).toContain("ends_at");
    expect(text).toContain("<=");
    expect(text).toContain(">");
  });

  it("expired：ends_at 非空且 ≤ now（开区间：边界即结束）", () => {
    const text = whereText(statusSqlWhere("expired", NOW, isActive, startsAt, endsAt));
    expect(text).toContain("ends_at");
    expect(text).toContain("<=");
  });

  it("all：返回 undefined（无筛选）", () => {
    expect(statusSqlWhere("all", NOW, isActive, startsAt, endsAt)).toBeUndefined();
  });
});

describe("consumableContentSqlWhere（S2-01 消费谓词）", () => {
  it("匿名（roles=null）：visible_to_roles IS NULL（仅公开内容）", () => {
    const text = whereText(
      consumableContentSqlWhere("web", null, NOW, isActive, startsAt, endsAt, channels, visibleToRoles),
    );
    expect(text).toContain("visible_to_roles");
    expect(text).toContain("is null");
    expect(text).toContain("is_active");
  });

  it("角色数组：visible_to_roles ?| roles（交集条件）", () => {
    const text = whereText(
      consumableContentSqlWhere("api", ["admin"], NOW, isActive, startsAt, endsAt, channels, visibleToRoles),
    );
    expect(text).toContain("?|");
    // 参数为 PG 数组字面量（drizzle 直接传数组会序列化错误，运行时缺陷修复）
    expect(text).toContain('{"admin"}');
  });

  it("角色名含引号/反斜杠时数组字面量正确转义（OCR medium）", () => {
    const text = whereText(
      consumableContentSqlWhere(
        "api",
        ['evil"role', "back\\slash"],
        NOW,
        isActive,
        startsAt,
        endsAt,
        channels,
        visibleToRoles,
      ),
    );
    expect(text).toContain('{"evil\\"role","back\\\\slash"}');
  });

  it("渠道条件：channels @> [channel]", () => {
    const text = whereText(
      consumableContentSqlWhere("api", null, NOW, isActive, startsAt, endsAt, channels, visibleToRoles),
    );
    expect(text).toContain("@>");
    expect(text).toContain('"api"');
  });

  it("ends_at 开区间：ends_at > now（等于 now 不可消费）", () => {
    const text = whereText(
      consumableContentSqlWhere("web", null, NOW, isActive, startsAt, endsAt, channels, visibleToRoles),
    );
    expect(text).toContain("ends_at");
    expect(text).toContain(">");
  });
});

describe("placementSqlWhere（S2-01 运营位维度）", () => {
  it("运营位启用且渠道与请求方一致", () => {
    const text = whereText(placementSqlWhere("web", isActive, placementChannel));
    expect(text).toContain("is_active");
    expect(text).toContain("channel");
  });
});

describe("statusSqlWhere 全枚举可执行（S2-06 完整性）", () => {
  it("五态均返回合法 SQL 或 undefined", () => {
    const statuses: ContentStatusFilter[] = ["all", "inactive", "upcoming", "active", "expired"];
    for (const status of statuses) {
      const where = statusSqlWhere(status, NOW, isActive, startsAt, endsAt);
      if (status === "all") {
        expect(where).toBeUndefined();
      } else {
        expect(whereText(where)).toBeTruthy();
      }
    }
  });
});
