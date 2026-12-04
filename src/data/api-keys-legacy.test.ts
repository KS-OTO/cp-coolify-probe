/**
 * legacy `api_keys` 通道测试（A-26 双读窗口）。
 *
 * 覆盖：哈希匹配 + active + 未过期命中并刷新 lastUsedAt；过期/不存在返回 null 且不写库。
 *
 * @remarks 通过 mock.module 隔离数据库；仅断言外部行为。
 * mock.module 必须在被测模块导入前声明（bun 加载边界）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const selectMock = mock();
const updateMock = mock();

/** 链式查询 mock：select().from().where().limit() 与 update().set().where().returning() */
function chainMock(terminal: () => unknown) {
  const chain: Record<string, unknown> = {
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    set: () => chain,
    returning: terminal,
    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then: (resolve: (value: unknown) => void) => resolve(terminal()),
  };
  return chain;
}

beforeEach(() => {
  selectMock.mockReset();
  updateMock.mockReset();
  selectMock.mockImplementation(() => chainMock(() => []));
  updateMock.mockImplementation(() => chainMock(() => []));
  mock.module("@/db", () => ({ db: { select: selectMock, update: updateMock } }));
});

const legacyRow = {
  id: "key-123",
  userId: "user-1",
  name: "生产环境",
  prefix: "otb_live_abcd",
  keyHash: "test-hash-value",
  lastUsedAt: null,
  expiresAt: null,
  status: "active",
  createdVia: "manual",
  createdAt: new Date("2026-08-01"),
  revokedAt: null,
};

import { authenticateApiKey, revokeLegacyApiKeyById } from "./api-keys-legacy";

describe("authenticateApiKey（A-26 legacy 通道）", () => {
  it("哈希匹配 + active + 未过期返回 Key 并刷新 lastUsedAt", async () => {
    selectMock.mockImplementationOnce(() => chainMock(() => [legacyRow]));
    const row = await authenticateApiKey("otb_live_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(row?.id).toBe("key-123");
    expect(updateMock).toHaveBeenCalledTimes(1);
  });

  it("过期 Key 返回 null 且不刷新使用时间", async () => {
    selectMock.mockImplementationOnce(() =>
      chainMock(() => [{ ...legacyRow, expiresAt: new Date(Date.now() - 1000) }]),
    );
    const row = await authenticateApiKey("otb_live_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
    expect(row).toBeNull();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("已吊销/不存在（SQL 层过滤后无行）返回 null", async () => {
    selectMock.mockImplementationOnce(() => chainMock(() => []));
    const row = await authenticateApiKey("otb_live_cccccccccccccccccccccccccccccccc");
    expect(row).toBeNull();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("revokeLegacyApiKeyById（删除插件行后清理双读残留）", () => {
  it("命中 active 行返回 true，无命中返回 false", async () => {
    updateMock.mockImplementationOnce(() => chainMock(() => [{ id: "legacy-1" }]));
    await expect(revokeLegacyApiKeyById("legacy-1")).resolves.toBe(true);

    updateMock.mockImplementationOnce(() => chainMock(() => []));
    await expect(revokeLegacyApiKeyById("missing")).resolves.toBe(false);
  });
});
