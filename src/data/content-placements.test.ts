/**
 * 运营位数据访问层测试（src/data/content-placements.ts）
 *
 * 用户故事：作为管理端与公开 API，我需要按 code 读取「启用中」的运营位
 * （停用位的内容整体下架），并拿到不含内部字段的 PlacementDTO 供表单与
 * 客户端布局使用。
 *
 * @remarks
 * - mock.module("@/db") 隔离数据库连接，仅断言外部行为（查询参数、DTO 形状）
 * - 公开路径必须带 is_active=true 谓词；停用位对公开调用不可见
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { asc } from "drizzle-orm";

import { placements } from "@/db/schema/content";

// ─── db mock ────────────────────────────────────────

const selectMock = mock();

mock.module("@/db", () => ({ db: { select: selectMock } }));

const fromMock = mock();
const whereMock = mock();
const orderByMock = mock(async () => []);
const limitMock = mock(async () => []);

/** 接线 select().from().where().limit() 与 select().from().orderBy() 两条链 */
function wireChain() {
  selectMock.mockReturnValue({ from: fromMock });
  fromMock.mockReturnValue({ where: whereMock, orderBy: orderByMock });
  whereMock.mockReturnValue({ limit: limitMock });
}

wireChain();

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const { listPlacements, getPlacementById, getPlacementByCode } = await import("./content-placements");

/** 从 drizzle SQL 对象中提取绑定参数值（用于断言筛选条件） */
function extractSqlParams(value: unknown): unknown[] {
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (node === null) return;
    // drizzle 可能将参数作为裸字符串/布尔/数字块放入 queryChunks
    if (typeof node === "string" || typeof node === "boolean" || typeof node === "number") {
      params.push(node);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node as { queryChunks?: unknown; value?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (
      obj.value !== undefined &&
      !Array.isArray(obj.value) &&
      ["string", "boolean", "number"].includes(typeof obj.value)
    ) {
      params.push(obj.value);
    }
  };
  walk(value);
  return params;
}

/** 数据库行（含 DTO 不暴露的时间列） */
const placementRow = {
  id: "pl_web_home_top",
  code: "web_home_top",
  name: "placements.webHomeTop",
  description: "首页顶部大图",
  channel: "web",
  width: 1920,
  height: 600,
  mediaModes: "image_video",
  isActive: true,
  sortOrder: 1,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

beforeEach(() => {
  selectMock.mockClear();
  fromMock.mockClear();
  whereMock.mockClear();
  orderByMock.mockClear();
  limitMock.mockClear();
  wireChain();
  orderByMock.mockResolvedValue([]);
  limitMock.mockResolvedValue([]);
});

describe("listPlacements（管理端下拉数据源）", () => {
  it("按 sort_order 升序查询并映射为 DTO", async () => {
    orderByMock.mockResolvedValue([placementRow]);

    const result = await listPlacements();

    expect(fromMock).toHaveBeenCalledWith(placements);
    expect(orderByMock).toHaveBeenCalledWith(asc(placements.sortOrder));
    expect(result).toEqual([
      {
        id: "pl_web_home_top",
        code: "web_home_top",
        name: "placements.webHomeTop",
        description: "首页顶部大图",
        channel: "web",
        width: 1920,
        height: 600,
        mediaModes: "image_video",
        isActive: true,
        sortOrder: 1,
      },
    ]);
  });

  it("无运营位时返回空数组", async () => {
    orderByMock.mockResolvedValue([]);

    await expect(listPlacements()).resolves.toEqual([]);
  });
});

describe("getPlacementById", () => {
  it("命中时返回 DTO，且不泄漏 createdAt/updatedAt", async () => {
    limitMock.mockResolvedValue([placementRow]);

    const result = await getPlacementById("pl_web_home_top");

    expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual(["pl_web_home_top"]);
    expect(limitMock).toHaveBeenCalledWith(1);
    expect(result).toEqual(expect.objectContaining({ id: "pl_web_home_top", width: 1920 }));
    expect(result).not.toHaveProperty("createdAt");
  });

  it("未命中时返回 null（procedure 层转 404）", async () => {
    limitMock.mockResolvedValue([]);

    await expect(getPlacementById("missing")).resolves.toBeNull();
  });
});

describe("getPlacementByCode（公开路径）", () => {
  it("按 code + is_active=true 查询，停用运营位对公开调用不可见", async () => {
    limitMock.mockResolvedValue([placementRow]);

    const result = await getPlacementByCode("web_home_top");

    // 公开谓词必须同时约束 code 与 is_active（缺 is_active 会放行停用位）
    expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual(["web_home_top", true]);
    expect(result?.code).toBe("web_home_top");
    expect(result?.isActive).toBe(true);
  });

  it("code 不存在（或已停用导致查无结果）时返回 null", async () => {
    limitMock.mockResolvedValue([]);

    await expect(getPlacementByCode("ghost_code")).resolves.toBeNull();
  });

  it("description 为空时 DTO 保留 null（可选字段不塌缩为空串）", async () => {
    limitMock.mockResolvedValue([{ ...placementRow, description: null }]);

    const result = await getPlacementByCode("web_home_top");

    expect(result?.description).toBeNull();
  });
});
