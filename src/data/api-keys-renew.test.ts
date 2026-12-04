/**
 * API Key 续期测试（#136：管理台「延长一年」）。
 *
 * 覆盖：插件行命中即按 now + 一年写入；插件未命中回落 legacy 且仅 active；
 * 两表均未命中返回 false（不复活已吊销/过期凭据）；窗口常量固定 365 天。
 *
 * @remarks 通过 mock.module 隔离数据库；仅断言外部行为。
 * mock.module 必须在被测模块导入前声明（bun 加载边界）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const updateMock = mock();

beforeEach(() => {
  updateMock.mockReset();
  mock.module("@/db", () => ({ db: { update: updateMock } }));
});

/** 预置一次 update：捕获 set 值，where 后返回给定行 */
function queueUpdate(rows: unknown[], captured?: Array<Record<string, unknown>>) {
  updateMock.mockImplementationOnce(
    () =>
      ({
        set: (values: Record<string, unknown>) => {
          captured?.push(values);
          return { where: () => ({ returning: () => rows }) };
        },
      }) as never,
  );
}

/** 从 drizzle SQL 对象中提取绑定参数值（用于断言筛选条件） */
function sqlParams(value: unknown): unknown[] {
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== "object") {
      if (["string", "boolean", "number"].includes(typeof node)) params.push(node);
      return;
    }
    const obj = node as { queryChunks?: unknown; value?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (obj.value !== undefined && !Array.isArray(obj.value)) params.push(obj.value);
  };
  walk(value);
  return params;
}

import { API_KEY_RENEW_WINDOW_MS, renewApiKeyExpiry } from "./api-keys-renew";

describe("renewApiKeyExpiry（#136：只续期 active，一年窗口）", () => {
  const now = new Date("2026-11-22T00:00:00.000Z");

  it("插件行命中即续期，并按 now + 一年写入 expiresAt", async () => {
    const captured: Array<Record<string, unknown>> = [];
    queueUpdate([{ id: "p1" }], captured);

    await expect(renewApiKeyExpiry("p1", "user-1", now)).resolves.toBe(true);
    expect(captured[0]?.["expiresAt"]).toEqual(new Date("2027-11-22T00:00:00.000Z"));
    expect(captured[0]?.["updatedAt"]).toBe(now);
    expect(updateMock).toHaveBeenCalledTimes(1);
  });

  it("插件未命中回落 legacy，条件含 active 与归属用户", async () => {
    queueUpdate([]);
    const captured: unknown[] = [];
    updateMock.mockImplementationOnce(
      () =>
        ({
          set: () => ({
            where: (sql: unknown) => {
              captured.push(sqlParams(sql));
              return { returning: () => [{ id: "key-123", status: "active" }] };
            },
          }),
        }) as never,
    );

    await expect(renewApiKeyExpiry("key-123", "user-1", now)).resolves.toBe(true);
    const params = captured[0] as unknown[];
    expect(params.filter((v) => v === "active")).toHaveLength(1);
    expect(params.filter((v) => v === "user-1")).toHaveLength(1);
  });

  it("两表均未命中（已吊销/不存在）返回 false，绝不复活凭据", async () => {
    queueUpdate([]);
    queueUpdate([]);

    await expect(renewApiKeyExpiry("ghost", "user-1", now)).resolves.toBe(false);
  });

  it("续期窗口常量固定为 365 天", () => {
    expect(API_KEY_RENEW_WINDOW_MS).toBe(365 * 24 * 60 * 60 * 1000);
  });
});
