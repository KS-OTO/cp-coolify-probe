/**
 * Banner 写入联合校验行为测试（与 Server Action / oRPC 同源）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockGetPlacementById = mock(async (_id: string) => null as unknown);
const mockGetAnnouncementById = mock(async (_id: string, _now: Date) => null as unknown);
mock.module("@/data/content", () => ({
  getPlacementById: mockGetPlacementById,
  getAnnouncementById: mockGetAnnouncementById,
}));

const { validateBannerWrite } = await import("./validate-banner");

const NOW = new Date("2026-01-01T00:00:00.000Z");

function input(overrides: Record<string, unknown> = {}) {
  return {
    placementId: "p-1",
    channels: ["web"],
    mediaType: null,
    linkType: "none",
    linkValue: null,
    now: NOW,
    ...overrides,
  } as Parameters<typeof validateBannerWrite>[0];
}

function placement(overrides: Record<string, unknown> = {}) {
  return { channel: "web", isActive: true, mediaModes: "both", ...overrides };
}

function announcement(overrides: Record<string, unknown> = {}) {
  return {
    isActive: true,
    channels: ["web"],
    startsAt: null,
    endsAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  mockGetPlacementById.mockReset();
  mockGetPlacementById.mockResolvedValue(placement());
  mockGetAnnouncementById.mockReset();
  mockGetAnnouncementById.mockResolvedValue(announcement());
});

describe("validateBannerWrite", () => {
  it("运营位不存在/停用 → 拒绝", async () => {
    mockGetPlacementById.mockResolvedValueOnce(null);
    expect(await validateBannerWrite(input())).toContain("运营位不存在");
    mockGetPlacementById.mockResolvedValueOnce(placement({ isActive: false }));
    expect(await validateBannerWrite(input())).toContain("运营位不存在");
  });

  it("运营位渠道不在消费渠道 → 拒绝", async () => {
    expect(await validateBannerWrite(input({ channels: ["app"] }))).toContain("必须包含");
  });

  it("image-only 运营位禁止动态媒体", async () => {
    mockGetPlacementById.mockResolvedValueOnce(placement({ mediaModes: "image" }));
    expect(await validateBannerWrite(input({ mediaType: "video" }))).toContain("不支持动态媒体");
  });

  it("公告目标不存在/停用 → 拒绝", async () => {
    mockGetAnnouncementById.mockResolvedValueOnce(null);
    expect(await validateBannerWrite(input({ linkType: "announcement", linkValue: "a-1" }))).toContain(
      "不存在或未启用",
    );
    mockGetAnnouncementById.mockResolvedValueOnce(announcement({ isActive: false }));
    expect(await validateBannerWrite(input({ linkType: "announcement", linkValue: "a-1" }))).toContain(
      "不存在或未启用",
    );
  });

  it("公告未到展示时间 / 已过展示时间 → 拒绝", async () => {
    mockGetAnnouncementById.mockResolvedValueOnce(announcement({ startsAt: "2026-01-02T00:00:00.000Z" }));
    expect(await validateBannerWrite(input({ linkType: "announcement", linkValue: "a-1" }))).toContain(
      "尚未到展示时间",
    );
    mockGetAnnouncementById.mockResolvedValueOnce(announcement({ endsAt: "2026-01-01T00:00:00.000Z" }));
    expect(await validateBannerWrite(input({ linkType: "announcement", linkValue: "a-1" }))).toContain("已过展示时间");
  });

  it("公告与 Banner 无共享渠道 → 拒绝", async () => {
    mockGetAnnouncementById.mockResolvedValueOnce(announcement({ channels: ["app"] }));
    expect(await validateBannerWrite(input({ linkType: "announcement", linkValue: "a-1" }))).toContain(
      "无共享消费渠道",
    );
  });

  it("合法写入（非公告/公告）→ null", async () => {
    expect(await validateBannerWrite(input())).toBeNull();
    expect(await validateBannerWrite(input({ linkType: "announcement", linkValue: "a-1" }))).toBeNull();
  });
});
