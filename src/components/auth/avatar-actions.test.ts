import { describe, expect, it, mock } from "bun:test";

const uploadAvatarAction = mock(async () => ({ ok: true as const, data: { url: "https://cdn/a.webp" } }));
const deleteAvatarAction = mock(async () => ({ ok: true as const, data: null }));
mock.module("@/actions/uploads", () => ({ uploadAvatarAction, deleteAvatarAction }));

const { buildAvatarHandlers } = await import("./avatar-actions");

describe("buildAvatarHandlers", () => {
  it("上传返回 URL", async () => {
    const handlers = buildAvatarHandlers();
    await expect(handlers.upload(new File([], "a.png"))).resolves.toBe("https://cdn/a.webp");
  });

  it("失败时抛出错误文案", async () => {
    uploadAvatarAction.mockResolvedValueOnce({ ok: false as const, error: { message: "too big" } } as never);
    deleteAvatarAction.mockResolvedValueOnce({ ok: false as const, error: { message: "boom" } } as never);
    const handlers = buildAvatarHandlers();
    await expect(handlers.upload(new File([], "a.png"))).rejects.toThrow("too big");
    await expect(handlers.delete()).rejects.toThrow("boom");
  });
});
