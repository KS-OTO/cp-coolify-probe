/**
 * 账号阻断判定单测（mock DB）：定时封禁到期、撤销短名单、用户不存在、缓存。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const results: unknown[][] = [];
const limit = mock(async () => results.shift() ?? []);
const where = mock(() => ({ limit }));
const from = mock(() => ({ where }));
const select = mock(() => ({ from }));

mock.module("@/db", () => ({ db: { select } }));

const { clearAccountBlockedCache, isAccountBlocked } = await import("./account-status");

beforeEach(() => {
  results.length = 0;
  select.mockClear();
});

afterEach(() => clearAccountBlockedCache());

describe("isAccountBlocked", () => {
  it("永久封禁 / 未到期封禁 → 阻断", async () => {
    results.push([{ banned: true, banExpires: null }]);
    await expect(isAccountBlocked("u-perm")).resolves.toBe(true);
    results.push([{ banned: true, banExpires: new Date(Date.now() + 60_000) }]);
    await expect(isAccountBlocked("u-future")).resolves.toBe(true);
  });

  it("到期封禁 → 放行；撤销短名单命中 → 阻断", async () => {
    results.push([{ banned: true, banExpires: new Date(Date.now() - 60_000) }], []);
    await expect(isAccountBlocked("u-expired")).resolves.toBe(false);
    results.push([{ banned: false, banExpires: null }], [{ userId: "u-revoked" }]);
    await expect(isAccountBlocked("u-revoked")).resolves.toBe(true);
  });

  it("用户不存在 → 阻断", async () => {
    results.push([]);
    await expect(isAccountBlocked("u-missing")).resolves.toBe(true);
  });

  it("清缓存后重新查询", async () => {
    results.push([{ banned: true, banExpires: null }]);
    await expect(isAccountBlocked("u-cache")).resolves.toBe(true);
    results.push([{ banned: false, banExpires: null }], []);
    await expect(isAccountBlocked("u-cache")).resolves.toBe(true); // 缓存
    clearAccountBlockedCache("u-cache");
    await expect(isAccountBlocked("u-cache")).resolves.toBe(false);
  });
});
