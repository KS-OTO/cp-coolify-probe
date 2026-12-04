import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

/** content 模块加载验证 + update 入参扁平结构（防 OpenAPI 双层 body 回归）。 */
describe("content", () => {
  it("模块可加载且导出非空", async () => {
    const mod = await import("./content");
    expect(Object.keys(mod).length).toBeGreaterThan(0);
  });

  it("Banner/公告 update 入参为扁平对象（id + 可更新字段，无 body 包裹）", async () => {
    const { bannerUpdateContractInputSchema, announcementUpdateContractInputSchema } = await import("./content");

    const bannerKeys = Object.keys(bannerUpdateContractInputSchema.shape);
    expect(bannerKeys).toContain("id");
    expect(bannerKeys).toContain("title");
    expect(bannerKeys).not.toContain("body");

    const announcementKeys = Object.keys(announcementUpdateContractInputSchema.shape);
    expect(announcementKeys).toContain("id");
    expect(announcementKeys).toContain("content");
    expect(announcementKeys).not.toContain("body");
  });

  it("update 入参接受 PATCH 部分字段（缺省保留现有）", async () => {
    const { bannerUpdateContractInputSchema } = await import("./content");
    expect(bannerUpdateContractInputSchema.safeParse({ id: "b1", isActive: false }).success).toBe(true);
    expect(bannerUpdateContractInputSchema.safeParse({ id: "b1" }).success).toBe(true);
  });
});
