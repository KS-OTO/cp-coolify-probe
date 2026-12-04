/**
 * 消费范围纯函数测试（S1 接缝）。
 *
 * 用户故事：US-08/17（消费范围控制）、US-10/19（多形态媒体与降级）、
 * US-14（时间窗自动上下线）。
 *
 * 覆盖：
 * - S1-01 isConsumable：is_active=false 恒不可消费
 * - S1-02 时间窗边界（starts_at 闭区间 / ends_at 开区间 / 空端不限）
 * - S1-03 渠道 + 运营位维度
 * - S1-04 角色可见性矩阵
 * - S1-05 computeDisplayStatus 四态
 * - S1-10 shouldUseVideo 网络降级
 */
import { describe, expect, it } from "bun:test";

import {
  computeDisplayStatus,
  isConsumable,
  shouldUseVideo,
  type ContentWindow,
  type ConsumptionContext,
  type PlacementDim,
} from "./consumption";

/** 基线内容（全部放开） */
const baseContent: ContentWindow = {
  isActive: true,
  startsAt: null,
  endsAt: null,
  channels: ["web", "api"],
  visibleToRoles: null,
};

/** 基线上下文（web 渠道 + 匿名） */
const baseCtx: ConsumptionContext = { channel: "web", roles: null, now: new Date("2026-08-12T00:00:00Z") };

describe("isConsumable（消费范围谓词）", () => {
  // S1-01：启停优先
  it("is_active=false 时恒不可消费（四态矩阵中已停用全部 false）", () => {
    const content = { ...baseContent, isActive: false };
    expect(isConsumable(content, { ...baseCtx, channel: "web" })).toBe(false);
    expect(isConsumable(content, { ...baseCtx, channel: "api" })).toBe(false);
    expect(isConsumable(content, { ...baseCtx, roles: ["admin"] })).toBe(false);
    expect(isConsumable(content, baseCtx, { channel: "web", isActive: true })).toBe(false);
  });

  // S1-02：时间窗边界
  it("starts_at=now 可消费（闭区间）；ends_at=now 不可消费（开区间）", () => {
    const now = new Date("2026-08-12T12:00:00Z");
    expect(isConsumable({ ...baseContent, startsAt: now }, { ...baseCtx, now })).toBe(true);
    expect(isConsumable({ ...baseContent, endsAt: now }, { ...baseCtx, now })).toBe(false);
    expect(isConsumable({ ...baseContent, endsAt: new Date(now.getTime() + 1) }, { ...baseCtx, now })).toBe(true);
  });

  it("空端不限（starts_at/ends_at 为 null 均可消费）", () => {
    expect(isConsumable(baseContent, baseCtx)).toBe(true);
  });

  // S1-03：渠道 + 运营位
  it("ctx.channel 不在 channels 中 → false", () => {
    expect(isConsumable({ ...baseContent, channels: ["web"] }, { ...baseCtx, channel: "api" })).toBe(false);
    expect(isConsumable({ ...baseContent, channels: ["web"] }, baseCtx)).toBe(true);
  });

  it("运营位未启用 → false；运营位渠道与 ctx.channel 不一致 → false", () => {
    const placement: PlacementDim = { channel: "web", isActive: true };
    expect(isConsumable(baseContent, baseCtx, placement)).toBe(true);
    expect(isConsumable(baseContent, baseCtx, { ...placement, isActive: false })).toBe(false);
    expect(isConsumable(baseContent, { ...baseCtx, channel: "api" }, placement)).toBe(false);
  });

  it("无运营位参数时不约束运营位（公告场景）", () => {
    expect(isConsumable(baseContent, { ...baseCtx, channel: "api" })).toBe(true);
  });

  // S1-04：角色可见性
  it("visibleToRoles=null → 匿名与任意角色均可消费", () => {
    expect(isConsumable(baseContent, baseCtx)).toBe(true);
    expect(isConsumable(baseContent, { ...baseCtx, roles: ["admin"] })).toBe(true);
  });

  it("visibleToRoles 数组 → 匿名 false、交集非空 true、无交集 false", () => {
    const content = { ...baseContent, visibleToRoles: ["admin"] };
    expect(isConsumable(content, baseCtx)).toBe(false);
    expect(isConsumable(content, { ...baseCtx, roles: ["admin"] })).toBe(true);
    expect(isConsumable(content, { ...baseCtx, roles: ["user"] })).toBe(false);
    expect(isConsumable(content, { ...baseCtx, roles: ["user", "admin"] })).toBe(true);
  });
});

describe("computeDisplayStatus（派生四态）", () => {
  // S1-05
  it("已停用优先：is_active=false 恒为 inactive", () => {
    expect(
      computeDisplayStatus(
        { ...baseContent, isActive: false, startsAt: new Date("2026-01-01Z"), endsAt: new Date("2027-01-01Z") },
        new Date("2026-08-12Z"),
      ),
    ).toBe("inactive");
  });

  it("未开始：starts_at > now", () => {
    expect(computeDisplayStatus({ ...baseContent, startsAt: new Date("2026-09-01Z") }, new Date("2026-08-12Z"))).toBe(
      "upcoming",
    );
  });

  it("展示中：窗口覆盖 now（starts_at=now 属于展示中）", () => {
    const now = new Date("2026-08-12Z");
    expect(computeDisplayStatus({ ...baseContent, startsAt: now }, now)).toBe("active");
    expect(computeDisplayStatus(baseContent, now)).toBe("active");
  });

  it("已结束：ends_at ≤ now（开区间）", () => {
    const now = new Date("2026-08-12Z");
    expect(computeDisplayStatus({ ...baseContent, endsAt: now }, now)).toBe("expired");
    expect(computeDisplayStatus({ ...baseContent, endsAt: new Date("2026-01-01Z") }, now)).toBe("expired");
  });
});

describe("shouldUseVideo（网络降级判定）", () => {
  // S1-10
  it("省流模式 → 不用视频", () => {
    expect(shouldUseVideo({ effectiveType: "4g", saveData: true })).toBe(false);
  });

  it("2g/3g → 不用视频；4g → 用视频", () => {
    expect(shouldUseVideo({ effectiveType: "2g" })).toBe(false);
    expect(shouldUseVideo({ effectiveType: "3g" })).toBe(false);
    expect(shouldUseVideo({ effectiveType: "slow-2g" })).toBe(false);
    expect(shouldUseVideo({ effectiveType: "4g" })).toBe(true);
  });

  it("浏览器不支持 connection API（undefined）→ 尝试视频（onError 兜底）", () => {
    expect(shouldUseVideo({})).toBe(true);
    expect(shouldUseVideo({ effectiveType: undefined, saveData: false })).toBe(true);
  });
});
