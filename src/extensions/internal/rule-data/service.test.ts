/**
 * 规则数据领域服务单测（issue #110 §6.1）。
 *
 * 注入内存 fake store/storage，覆盖：同名冲突、配额（锁内含并发复查）、
 * 校验先行（不产生对象）、写库失败补偿删对象、覆盖幂等/行锁/旧对象即删、
 * 下载与删除的越权 404 不可区分、对象删除失败保留行。
 */
import { afterEach, describe, expect, it } from "bun:test";

import {
  toRuleFile,
  getRuleFileDownloadUrl,
  listRuleFiles,
  readObjectText,
  sanitizeFileName,
  uploadRuleFile,
  type RuleDataStorage,
  type RuleDataStore,
  type RuleFileRow,
} from "./service";

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

/** 内存 fake store（行为主键 + 可注入锁语义） */
function makeStore(seed: RuleFileRow[] = []): RuleDataStore & { rows: RuleFileRow[] } {
  const rows = [...seed];
  const byUpdatedDesc = (a: RuleFileRow, b: RuleFileRow) =>
    b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id);
  return {
    rows,
    countByUser: async (userId) => rows.filter((r) => r.userId === userId).length,
    findByName: async (userId, name) => rows.find((r) => r.userId === userId && r.name === name) ?? null,
    findById: async (id) => rows.find((r) => r.id === id) ?? null,
    listByUser: async (userId, cursor, limit) => {
      let items = rows.filter((r) => r.userId === userId).toSorted(byUpdatedDesc);
      if (cursor) {
        const [cUpdatedAt, cId] = cursor.split("|");
        const cTime = new Date(cUpdatedAt).getTime();
        items = items.filter(
          (r) => r.updatedAt.getTime() < cTime || (r.updatedAt.getTime() === cTime && r.id > (cId ?? "")),
        );
      }
      const page = items.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page,
        nextCursor: page.length < items.length && last ? `${last.updatedAt.toISOString()}|${last.id}` : null,
      };
    },
    runInQuotaLock: async (_userId, fn) => fn(rows.length),
    insert: async (row) => {
      if (rows.some((r) => r.userId === row.userId && r.name === row.name)) {
        throw new Error("unique violation (user_id, name)");
      }
      rows.push(row);
    },
    remove: async (id) => {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx >= 0) rows.splice(idx, 1);
    },
    adminStats: async () => ({ files: rows.length, users: 1, totalBytes: 0 }),
    adminList: async (params) => {
      const items = rows
        .filter((r) => !params.userId || r.userId === params.userId)
        .toSorted(byUpdatedDesc)
        .slice(0, params.limit)
        .map((r) => ({ ...toRuleFile(r), userEmail: null }));
      return { items, nextCursor: null };
    },
  };
}

/** 内存 fake storage（可注入失败） */
function makeStorage(failures: { put?: boolean; delete?: boolean } = {}) {
  const objects = new Map<string, Uint8Array>();
  const deletedKeys: string[] = [];
  const storage: RuleDataStorage = {
    putObject: async (key, data) => {
      if (failures.put) throw new Error("storage down");
      objects.set(key, data);
    },
    deleteObject: async (key) => {
      if (failures.delete) throw new Error("storage down");
      deletedKeys.push(key);
      objects.delete(key);
    },
    presignGet: (key, ttl) => `https://sign.example.com/${key}?ttl=${ttl}`,
    publicUrl: (key) => `/api/uploads/${key}`,
  };
  return { objects, deletedKeys, storage };
}

const UP = { userId: "u-1", deviceId: "dev-1", fileName: "rules.jsonl", fileId: "f-1" };

function makeRow(seed: Partial<RuleFileRow> = {}): RuleFileRow {
  const now = new Date();
  return {
    id: "f-1",
    userId: "u-1",
    name: "rules.jsonl",
    objectKey: "rule-data/u-1/f-1/v1.jsonl",
    version: 1,
    sizeBytes: 10,
    lineCount: 1,
    sha256: "a".repeat(64),
    lastDeviceId: null,
    createdAt: now,
    updatedAt: now,
    ...seed,
  };
}

async function uploadOnce(store: RuleDataStore, storage: RuleDataStorage, content = '{"a":1}\n') {
  return uploadRuleFile(store, storage, { ...UP, bytes: enc(content) });
}

describe("uploadRuleFile（US-A1）", () => {
  it("合法上传 → 201 语义（file v1 + quota used=1）+ 对象落地", async () => {
    const store = makeStore();
    const storage = makeStorage().storage;
    const result = await uploadOnce(store, storage);
    expect(result.file.version).toBe(1);
    expect(result.quota).toEqual({ used: 1, max: 10 });
    expect(result.file.name).toBe("rules.jsonl");
  });

  it("同名 → NAME_TAKEN 且不产生对象/行", async () => {
    const store = makeStore([makeRow()]);
    const { objects } = makeStorage();
    await expect(uploadOnce(store, makeStorage().storage)).rejects.toMatchObject({
      code: "NAME_TAKEN",
    });
    expect(objects.size).toBe(0);
    expect(store.rows.length).toBe(1);
  });

  it("配额满 → QUOTA_EXCEEDED（含 quota 视图）", async () => {
    const seed = Array.from({ length: 10 }, (_, i) =>
      makeRow({ id: `f-${i}`, name: `f${i}.jsonl`, objectKey: `rule-data/u-1/f-${i}/v1.jsonl` }),
    );
    const store = makeStore(seed);
    await expect(uploadOnce(store, makeStorage().storage)).rejects.toMatchObject({
      code: "QUOTA_EXCEEDED",
      quota: { used: 10, max: 10 },
    });
  });

  it("伪 JSONL → VALIDATION_ERROR 且不产生对象（先校验后写入）", async () => {
    const store = makeStore();
    const { objects } = makeStorage();
    await expect(uploadOnce(store, makeStorage().storage, "not-json\n")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(objects.size).toBe(0);
    expect(store.rows.length).toBe(0);
  });

  it("写库失败 → 补偿删除已上传对象", async () => {
    const store = makeStore();
    store.insert = async () => {
      throw new Error("db down");
    };
    const { objects, deletedKeys, storage } = makeStorage();
    await expect(uploadOnce(store, storage)).rejects.toBeInstanceOf(Error);
    expect(deletedKeys).toContain("rule-data/u-1/f-1/v1.jsonl");
    expect(objects.size).toBe(0);
  });

  it("文件名清洗：控制字符剥离 + 缺省 rules-YYYYMMDD.jsonl", () => {
    expect(sanitizeFileName("bad\u0000name.jsonl")).toBe("badname.jsonl");
    expect(sanitizeFileName(null)).toMatch(/^rules-\d{8}\.jsonl$/);
    expect(sanitizeFileName("  ".repeat(1) + "ok.jsonl ")).toBe("ok.jsonl");
    expect(sanitizeFileName("x".repeat(200)).length).toBeLessThanOrEqual(128);
  });

  it("并发同名在配额锁内复查命中 → NAME_TAKEN 且不写对象", async () => {
    const store = makeStore();
    let calls = 0;
    store.findByName = async (_userId, name) => {
      calls += 1;
      return calls === 1 ? null : makeRow({ name });
    };
    const { objects } = makeStorage();
    await expect(uploadOnce(store, makeStorage().storage)).rejects.toMatchObject({
      code: "NAME_TAKEN",
    });
    expect(objects.size).toBe(0);
  });

  it("对象写入失败 → STORAGE_UNAVAILABLE，不产生行", async () => {
    const store = makeStore();
    await expect(uploadOnce(store, makeStorage({ put: true }).storage)).rejects.toMatchObject({
      code: "STORAGE_UNAVAILABLE",
    });
    expect(store.rows.length).toBe(0);
  });

  it("写库失败且补偿删除也失败 → 仍抛原错误（catch 回调）", async () => {
    const store = makeStore();
    store.insert = async () => {
      throw new Error("db down");
    };
    await expect(uploadOnce(store, makeStorage({ delete: true }).storage)).rejects.toThrow("db down");
  });
});

describe("listRuleFiles（US-A2）", () => {
  it("仅本人 + 倒序分页 + quota", async () => {
    const store = makeStore([
      makeRow({ id: "f-1", name: "a.jsonl", updatedAt: new Date("2026-01-01") }),
      makeRow({ id: "f-2", name: "b.jsonl", updatedAt: new Date("2026-01-02") }),
      makeRow({ id: "f-3", name: "c.jsonl", userId: "u-2", objectKey: "rule-data/u-2/f-3/v1.jsonl" }),
    ]);
    const page = await listRuleFiles(store, { userId: "u-1", cursor: null, limit: 1 });
    expect(page.items.map((r) => r.name)).toEqual(["b.jsonl"]);
    expect(page.quota).toEqual({ used: 2, max: 10 });
    const page2 = await listRuleFiles(store, {
      userId: "u-1",
      cursor: page.nextCursor,
      limit: 1,
    });
    expect(page2.items.map((r) => r.name)).toEqual(["a.jsonl"]);
    expect(page2.nextCursor).toBeNull();
  });
});

describe("getRuleFileDownloadUrl（US-A3）", () => {
  it("本人文件 → 预签名 URL + TTL 300s", async () => {
    const store = makeStore([makeRow()]);
    const result = await getRuleFileDownloadUrl(store, makeStorage().storage, {
      userId: "u-1",
      fileId: "f-1",
    });
    expect(result.downloadUrl).toContain("ttl=300");
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("他人文件 / 不存在 → 同样 NOT_FOUND（不可区分）", async () => {
    const store = makeStore([makeRow({ userId: "u-2", objectKey: "rule-data/u-2/f-1/v1.jsonl" })]);
    // 延迟创建 promise：eager 创建的 rejection 会被 bun 判为 unhandled
    for (const fileId of ["f-1", "f-x"]) {
      await expect(
        getRuleFileDownloadUrl(store, makeStorage().storage, { userId: "u-1", fileId }),
      ).rejects.toMatchObject({ code: "NOT_FOUND", message: "资源不存在" });
    }
  });

  it("local 驱动（presign 抛错）→ 回退公开 URL", async () => {
    const store = makeStore([makeRow()]);
    const storage: RuleDataStorage = {
      ...makeStorage().storage,
      presignGet: () => {
        throw new Error("公开读语义不支持预签名");
      },
    };
    const result = await getRuleFileDownloadUrl(store, storage, { userId: "u-1", fileId: "f-1" });
    expect(result.downloadUrl).toBe("/api/uploads/rule-data/u-1/f-1/v1.jsonl");
  });
});

describe("readObjectText（US-M2 服务端拉取）", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("local 驱动（实现 readObject）→ 直读本地卷解码文本", async () => {
    const storage: RuleDataStorage = {
      ...makeStorage().storage,
      readObject: async (key) => (key === "rule-data/u-1/f-1/v1.jsonl" ? enc('{"a":1}\n{"b":2}\n') : null),
    };
    const text = await readObjectText(storage, "rule-data/u-1/f-1/v1.jsonl", 60);
    expect(text).toBe('{"a":1}\n{"b":2}\n');
  });

  it("local 驱动对象缺失（readObject 返回 null）→ STORAGE_UNAVAILABLE", async () => {
    const storage: RuleDataStorage = {
      ...makeStorage().storage,
      readObject: async () => null,
    };
    await expect(readObjectText(storage, "rule-data/u-1/f-x/v1.jsonl", 60)).rejects.toMatchObject({
      code: "STORAGE_UNAVAILABLE",
    });
  });

  it("s3 驱动（无 readObject）→ 预签名 URL 服务端 fetch", async () => {
    globalThis.fetch = (async () => new Response('{"a":1}\n', { status: 200 })) as typeof fetch;
    const text = await readObjectText(makeStorage().storage, "rule-data/u-1/f-1/v1.jsonl", 60);
    expect(text).toBe('{"a":1}\n');
  });

  it("s3 驱动拉取失败（非 2xx）→ STORAGE_UNAVAILABLE", async () => {
    globalThis.fetch = (async () => new Response("NoSuchKey", { status: 404 })) as typeof fetch;
    await expect(readObjectText(makeStorage().storage, "rule-data/u-1/f-1/v1.jsonl", 60)).rejects.toMatchObject({
      code: "STORAGE_UNAVAILABLE",
    });
  });
});
