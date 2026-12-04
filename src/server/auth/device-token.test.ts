/**
 * 设备令牌服务测试。
 *
 * 用户故事（P1-02 / C-40）：设备令牌是 256-bit 不透明串 —— 库里只有
 * sha256、可即时吊销、90 天滑动；且 150k 设备的心跳节律下**不能**每次校验都打 DB。
 */
import { describe, expect, it } from "bun:test";

import {
  CACHE_TTL_MS,
  DEVICE_TOKEN_PREFIX,
  DeviceTokenService,
  SLIDING_TTL_MS,
  TOUCH_INTERVAL_MS,
  generateDeviceToken,
  hashDeviceToken,
  safeHashEqual,
  type DeviceSessionRecord,
  type DeviceSessionStore,
} from "./device-token";

/** 内存存储 + 调用计数（用于断言缓存与节流真的生效） */
function createMemoryStore() {
  const rows = new Map<string, DeviceSessionRecord>();
  const calls = { find: 0, insert: 0, touch: 0, revoke: 0 };
  const store: DeviceSessionStore = {
    async findByTokenHash(tokenHash) {
      calls.find += 1;
      return rows.get(tokenHash) ?? null;
    },
    async insert(record) {
      calls.insert += 1;
      rows.set(record.tokenHash, record);
    },
    async touch(tokenHash, at) {
      calls.touch += 1;
      const row = rows.get(tokenHash);
      if (row) row.lastSeenAt = at;
    },
    async revoke(tokenHash, reason, at) {
      calls.revoke += 1;
      const row = rows.get(tokenHash);
      if (row) {
        row.revokedAt = at;
        row.revokedReason = reason;
      }
    },
    async revokeAll(deviceId, reason, at) {
      let revokedAt: Date | null = null;
      for (const row of rows.values()) {
        if (row.deviceId !== deviceId || row.revokedAt !== null) continue;
        row.revokedAt = at;
        row.revokedReason = reason;
        revokedAt = at;
      }
      if (revokedAt !== null) calls.revoke += 1;
      return revokedAt;
    },
    async setConsentEpoch(tokenHash, epoch) {
      const row = rows.get(tokenHash);
      if (row) row.consentEpoch = epoch;
    },
  };
  return { store, rows, calls };
}

/** 可拨动的时钟 */
function createClock(start: Date) {
  let current = start;
  return {
    now: () => current,
    advance(ms: number) {
      current = new Date(current.getTime() + ms);
    },
  };
}

const T0 = new Date("2026-01-01T00:00:00.000Z");

describe("generateDeviceToken", () => {
  it("每次生成不同令牌，且只以 sha256 形态入库", () => {
    const a = generateDeviceToken();
    const b = generateDeviceToken();
    expect(a.token.startsWith(DEVICE_TOKEN_PREFIX)).toBe(true);
    expect(a.token).not.toBe(b.token);
    expect(a.tokenHash).toHaveLength(64);
    expect(a.tokenHash).not.toContain(a.token);
    expect(hashDeviceToken(a.token)).toBe(a.tokenHash);
  });

  it("safeHashEqual 比较摘要而非明文", () => {
    const { token, tokenHash } = generateDeviceToken();
    expect(safeHashEqual(hashDeviceToken(token), tokenHash)).toBe(true);
    expect(safeHashEqual(hashDeviceToken(token), hashDeviceToken("dst_other"))).toBe(false);
    expect(safeHashEqual(tokenHash, "short")).toBe(false);
  });
});

describe("DeviceTokenService.verify", () => {
  it("100 次连续校验只回源 1 次（进程内缓存）", async () => {
    const { store, calls } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: "acc_1" });

    for (let i = 0; i < 100; i += 1) {
      expect(await service.verify(token)).not.toBeNull();
    }
    expect(calls.find).toBe(1);
  });

  it("缓存过期后重新回源", async () => {
    const { store, calls } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });

    await service.verify(token);
    clock.advance(CACHE_TTL_MS + 1);
    await service.verify(token);
    expect(calls.find).toBe(2);
  });

  it("超过 90 天滑动有效期 → null（调用方回 401 EC-04）", async () => {
    const { store } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });

    clock.advance(SLIDING_TTL_MS);
    expect(await service.verify(token)).toBeNull();
  });

  it("吊销后立即失效（即便缓存仍热）", async () => {
    const { store, rows } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });

    const principal = await service.verify(token);
    expect(principal).not.toBeNull();
    await service.revoke(principal!.tokenHash, "rotated");

    expect(await service.verify(token)).toBeNull();
    expect(rows.get(principal!.tokenHash)?.revokedReason).toBe("rotated");
  });

  it("last_seen_at 只按 24h 节流回写", async () => {
    const { store, calls } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });

    await service.verify(token);
    const afterFirst = calls.touch;

    clock.advance(23 * 60 * 60 * 1000);
    await service.verify(token);
    expect(calls.touch).toBe(afterFirst);

    clock.advance(TOUCH_INTERVAL_MS);
    await service.verify(token);
    expect(calls.touch).toBe(afterFirst + 1);
  });

  it("非本系统前缀的令牌一律拒绝（不查库）", async () => {
    const { store, calls } = createMemoryStore();
    const service = new DeviceTokenService(store);
    expect(await service.verify("Bearer abc")).toBeNull();
    expect(calls.find).toBe(0);
  });
});

describe("DeviceTokenService.explain（P1-05：失效原因分流）", () => {
  it("非本系统令牌 → unknown（不查库）", async () => {
    const { store, calls } = createMemoryStore();
    const service = new DeviceTokenService(store);
    expect(await service.explain("nope")).toEqual({ status: "unknown", reason: null });
    expect(calls.find).toBe(0);
  });

  it("已吊销 → revoked + 原因（suspended / removed 供上层映射 hint 与 404）", async () => {
    const { store } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });
    await service.revoke(hashDeviceToken(token), "suspended");

    expect(await service.explain(token)).toEqual({ status: "revoked", reason: "suspended" });
  });

  it("滑动 TTL 到期 → expired", async () => {
    const { store } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });

    clock.advance(SLIDING_TTL_MS);
    expect(await service.explain(token)).toEqual({ status: "expired", reason: null });
  });

  it("有效令牌 → unknown（verify 已通过的场景不应走到 explain）", async () => {
    const { store } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_ok", accountId: null });

    expect(await service.explain(token)).toEqual({ status: "unknown", reason: null });
  });
});

describe("DeviceTokenService 会话维护", () => {
  it("revokeDevice 吊销该设备全部会话，无有效会话返回 null", async () => {
    const { store, rows } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_1", accountId: null });
    expect((await service.verify(token))?.deviceId).toBe("dev_1");

    expect(await service.revokeDevice("dev_1", "suspended")).toEqual(T0);
    expect(await service.verify(token)).toBeNull();
    expect([...rows.values()].every((row) => row.revokedReason === "suspended")).toBe(true);
    expect(await service.revokeDevice("dev_absent", "removed")).toBeNull();
  });

  it("syncConsentEpoch 刷新缓存并写库", async () => {
    const { store } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now });
    const { token } = await service.issue({ deviceId: "dev_2", accountId: null });
    expect((await service.verify(token))?.consentEpoch).toBe(0);

    await service.syncConsentEpoch(hashDeviceToken(token), 4);

    expect((await service.verify(token))?.consentEpoch).toBe(4);
  });

  it("缓存条目超上限时淘汰最旧，回源次数随之增加", async () => {
    const { store, calls } = createMemoryStore();
    const clock = createClock(T0);
    const service = new DeviceTokenService(store, { now: clock.now, cacheMaxEntries: 1 });
    const first = await service.issue({ deviceId: "dev_a", accountId: null });
    const second = await service.issue({ deviceId: "dev_b", accountId: null });

    await service.verify(first.token);
    await service.verify(second.token);
    const afterBoth = calls.find;
    await service.verify(first.token);

    expect(calls.find).toBe(afterBoth + 1);
  });

  it("未注入时钟时回落到系统时间", async () => {
    const { store } = createMemoryStore();
    const service = new DeviceTokenService(store);
    const { token } = await service.issue({ deviceId: "dev_sys", accountId: null });

    expect((await service.verify(token))?.deviceId).toBe("dev_sys");
  });
});
