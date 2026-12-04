/**
 * 最近认证时间写入单测：节流与强制写都只更新 `lastAuthAt`。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const update = mock();
const set = mock();
const where = mock(async () => undefined);
update.mockReturnValue({ set });
set.mockReturnValue({ where });

mock.module("@/db", () => ({ db: { update } }));

const { forceUserLastAuth, touchUserLastAuth } = await import("./users-last-auth");

describe("users-last-auth", () => {
  beforeEach(() => {
    update.mockClear();
    set.mockClear();
    where.mockClear();
  });

  it("节流写更新 lastAuthAt", async () => {
    const now = new Date("2026-11-27T00:00:00Z");
    await touchUserLastAuth("u1", now);
    expect(set).toHaveBeenCalledWith({ lastAuthAt: now });
    expect(where).toHaveBeenCalledTimes(1);
  });

  it("强制写更新 lastAuthAt", async () => {
    const now = new Date("2026-11-27T00:00:00Z");
    await forceUserLastAuth("u1", now);
    expect(set).toHaveBeenCalledWith({ lastAuthAt: now });
    expect(where).toHaveBeenCalledTimes(1);
  });
});
