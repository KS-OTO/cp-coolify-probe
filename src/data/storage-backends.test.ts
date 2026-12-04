/**
 * 存储后端 DAL 测试（mock DB + 加密边界）。
 *
 * 覆盖：DTO 不含密钥、创建/更新密钥「留空保持」、endpoint 预设推导、
 * 删除保护（路由引用）、运行时解密。路由/总开关见 storage-routing.test.ts。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const SECRET = ["sk", "live-value"].join("");
const CIPHER = ["v1", "iv", "cipher"].join(".");

const select = mock();
const insert = mock();
const update = mock();
const deleteMock = mock();
mock.module("@/db", () => ({ db: { select, insert, update, delete: deleteMock } }));

const invalidate = mock(() => undefined);
mock.module("@/lib/storage/config", () => ({ invalidateStorageConfigCache: invalidate }));

const encryptSecret = mock(async (value: string, context: string) => `enc(${context})::${value}`);
const decryptSecret = mock(async (payload: string) => {
  if (payload === CIPHER) return SECRET;
  throw new Error("bad cipher");
});
mock.module("@/lib/storage/secret", () => ({
  encryptStorageSecret: encryptSecret,
  decryptStorageSecret: decryptSecret,
  storageSecretContext: (id: string) => `storage-backend:${id}:secret`,
}));

const {
  deleteStorageBackend,
  getStorageBackend,
  getStorageBackendConnection,
  listStorageBackends,
  recordStorageBackendTestResult,
  upsertStorageBackend,
} = await import("./storage-backends");

const NOW = new Date("2026-11-27T00:00:00Z");

/** 一行后端记录（不含密文） */
const baseRow = {
  id: "b1",
  name: "COS 主桶",
  provider: "tencent-cos" as const,
  endpoint: "https://bkt-1.cos.ap-chengdu.myqcloud.com",
  region: "ap-chengdu",
  bucket: "bkt-1",
  accessKeyId: "ak-live",
  publicBaseUrl: null,
  addressing: "auto" as const,
  enabled: true,
  lastTestStatus: null,
  lastTestMessage: null,
  lastTestedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

/** DTO 投影行（密文列只暴露长度） */
function dtoRow(overrides: Record<string, unknown> = {}) {
  return { ...baseRow, secretLength: CIPHER, ...overrides };
}

/** select → from → orderBy 链 */
function listChain(rows: unknown[]) {
  const orderBy = mock(async () => rows);
  const from = mock(() => ({ orderBy }));
  return { from };
}

/** select → from → where → limit 链 */
function limitChain(rows: unknown[]) {
  const limit = mock(async () => rows);
  const where = mock(() => ({ limit }));
  const from = mock(() => ({ where }));
  return { from, where, limit };
}

/** insert → values → returning 链 */
function insertReturning(rows: unknown[]) {
  const returning = mock(async () => rows);
  const values = mock(() => ({ returning }));
  return { values, returning };
}

/** update → set → where → returning 链 */
function updateReturning(rows: unknown[]) {
  const returning = mock(async () => rows);
  const where = mock(() => ({ returning }));
  const set = mock(() => ({ where }));
  return { set, where, returning };
}

/** delete → where → returning 链 */
function deleteReturning(rows: unknown[]) {
  const returning = mock(async () => rows);
  const where = mock(() => ({ returning }));
  return { where, returning };
}

beforeEach(() => {
  select.mockReset();
  insert.mockReset();
  update.mockReset();
  deleteMock.mockReset();
  invalidate.mockClear();
  encryptSecret.mockClear();
  decryptSecret.mockClear();
});

describe("listStorageBackends / getStorageBackend", () => {
  it("列表折叠密文列，只回传 secretConfigured", async () => {
    const chain = listChain([dtoRow()]);
    select.mockReturnValue({ from: chain.from });

    const rows = await listStorageBackends();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "b1", secretConfigured: true });
    expect(rows[0]).not.toHaveProperty("secretEncrypted");
    expect(JSON.stringify(rows)).not.toContain(SECRET);
  });

  it("详情不存在返回 null", async () => {
    select.mockReturnValue({ from: limitChain([]).from });
    await expect(getStorageBackend("missing")).resolves.toBeNull();
  });
});

describe("upsertStorageBackend", () => {
  it("新建：预设平台按 bucket+region 推导 endpoint，密钥加密后落库", async () => {
    const chain = insertReturning([dtoRow()]);
    insert.mockReturnValue({ values: chain.values });

    const dto = await upsertStorageBackend({
      name: "COS 主桶",
      provider: "tencent-cos",
      region: "ap-chengdu",
      bucket: "bkt-1",
      accessKeyId: "ak-live",
      secret: SECRET,
    });

    const values = chain.values.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.endpoint).toBe("https://bkt-1.cos.ap-chengdu.myqcloud.com");
    expect(values.secretEncrypted).toBe(`enc(storage-backend:${values.id as string}:secret)::${SECRET}`);
    expect(values.addressing).toBe("auto");
    expect(values.enabled).toBe(true);
    expect(dto.secretConfigured).toBe(true);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("新建缺密钥 → SECRET_REQUIRED，不触库", async () => {
    await expect(
      upsertStorageBackend({
        name: "S3",
        provider: "s3-compatible",
        endpoint: "https://s3.example.com",
        region: "us-east-1",
        bucket: "bkt",
        accessKeyId: "ak",
      }),
    ).rejects.toThrow("SECRET_REQUIRED");
    expect(insert).not.toHaveBeenCalled();
  });

  it("阿里云 OSS 公开访问域名误填 S3 Endpoint → 拒绝并提示原生域名", async () => {
    await expect(
      upsertStorageBackend({
        name: "OSS",
        provider: "aliyun-oss",
        region: "cn-chengdu",
        bucket: "oss-bkt",
        accessKeyId: "ak",
        secret: SECRET,
        publicBaseUrl: "https://oss-bkt.s3.oss-cn-chengdu.aliyuncs.com",
      }),
    ).rejects.toThrow(/原生域名/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("更新缺 secret → 不写 secretEncrypted（留空保持）", async () => {
    select.mockReturnValue({ from: limitChain([{ publicBaseUrl: null, addressing: "auto", enabled: true }]).from });
    const chain = updateReturning([dtoRow()]);
    update.mockReturnValue({ set: chain.set });

    await upsertStorageBackend({
      id: "b1",
      name: "COS 主桶",
      provider: "tencent-cos",
      region: "ap-chengdu",
      bucket: "bkt-1",
      accessKeyId: "ak-live",
    });

    const updates = chain.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(updates).not.toHaveProperty("secretEncrypted");
    expect(updates.lastTestStatus).toBeNull();
    expect(updates.lastTestedAt).toBeNull();
    expect(updates.updatedAt).toBeInstanceOf(Date);
    expect(encryptSecret).not.toHaveBeenCalled();
  });

  it("更新提供 secret → 重新加密", async () => {
    select.mockReturnValue({ from: limitChain([{ publicBaseUrl: null, addressing: "auto", enabled: true }]).from });
    const chain = updateReturning([dtoRow()]);
    update.mockReturnValue({ set: chain.set });

    await upsertStorageBackend({
      id: "b1",
      name: "COS 主桶",
      provider: "tencent-cos",
      region: "ap-chengdu",
      bucket: "bkt-1",
      accessKeyId: "ak-live",
      secret: SECRET,
    });

    const updates = chain.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(String(updates.secretEncrypted)).toContain(SECRET);
  });

  it("更新目标不存在 → STORAGE_BACKEND_NOT_FOUND", async () => {
    select.mockReturnValue({ from: limitChain([]).from });
    await expect(
      upsertStorageBackend({
        id: "ghost",
        name: "x",
        provider: "tencent-cos",
        region: "ap-chengdu",
        bucket: "bkt-1",
        accessKeyId: "ak",
        secret: SECRET,
      }),
    ).rejects.toThrow("STORAGE_BACKEND_NOT_FOUND");
  });

  it("非法 endpoint / provider → STORAGE_CONFIG_INVALID", async () => {
    await expect(
      upsertStorageBackend({
        name: "S3",
        provider: "s3-compatible",
        endpoint: "ftp://bad",
        region: "us-east-1",
        bucket: "bkt",
        accessKeyId: "ak",
        secret: SECRET,
      }),
    ).rejects.toThrow(/STORAGE_CONFIG_INVALID/);
  });
});

describe("deleteStorageBackend", () => {
  it("仍被路由引用 → STORAGE_BACKEND_IN_USE，不删除", async () => {
    select.mockReturnValue({ from: limitChain([{ scope: "avatar" }]).from });
    await expect(deleteStorageBackend("b1")).rejects.toThrow("STORAGE_BACKEND_IN_USE");
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("未被引用 → 删除并失效缓存", async () => {
    select.mockReturnValue({ from: limitChain([]).from });
    const chain = deleteReturning([{ id: "b1" }]);
    deleteMock.mockReturnValue({ where: chain.where });

    await deleteStorageBackend("b1");
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("记录不存在 → STORAGE_BACKEND_NOT_FOUND", async () => {
    select.mockReturnValue({ from: limitChain([]).from });
    const chain = deleteReturning([]);
    deleteMock.mockReturnValue({ where: chain.where });
    await expect(deleteStorageBackend("ghost")).rejects.toThrow("STORAGE_BACKEND_NOT_FOUND");
  });
});

describe("getStorageBackendConnection", () => {
  it("解密密钥并推导 endpoint", async () => {
    const limit = mock(async () => [
      {
        id: "b1",
        provider: "tencent-cos",
        endpoint: "https://ignored.example.com",
        region: "ap-chengdu",
        bucket: "bkt-1",
        accessKeyId: "ak-live",
        secretEncrypted: CIPHER,
        publicBaseUrl: null,
        addressing: "auto",
      },
    ]);
    select.mockReturnValue({ from: mock(() => ({ where: mock(() => ({ limit })) })) });

    const connection = await getStorageBackendConnection("b1");
    expect(connection?.secretAccessKey).toBe(SECRET);
    expect(connection?.endpoint).toBe("https://bkt-1.cos.ap-chengdu.myqcloud.com");
  });

  it("不存在返回 null", async () => {
    select.mockReturnValue({ from: limitChain([]).from });
    await expect(getStorageBackendConnection("ghost")).resolves.toBeNull();
  });

  it("解密失败 → STORAGE_SECRET_DECRYPT_FAILED（fail-closed）", async () => {
    select.mockReturnValue({
      from: limitChain([
        {
          id: "b1",
          provider: "tencent-cos",
          endpoint: "https://bkt-1.cos.ap-chengdu.myqcloud.com",
          region: "ap-chengdu",
          bucket: "bkt-1",
          accessKeyId: "ak-live",
          secretEncrypted: "corrupted",
          publicBaseUrl: null,
          addressing: "auto",
        },
      ]).from,
    });
    await expect(getStorageBackendConnection("b1")).rejects.toThrow("STORAGE_SECRET_DECRYPT_FAILED");
  });
});

describe("recordStorageBackendTestResult", () => {
  it("写入结果并截断消息", async () => {
    const chain = updateReturning([{ id: "b1" }]);
    update.mockReturnValue({ set: chain.set });

    await recordStorageBackendTestResult("b1", "success", "x".repeat(600));
    const updates = chain.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(updates.lastTestStatus).toBe("success");
    expect(String(updates.lastTestMessage)).toHaveLength(500);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("记录不存在 → STORAGE_BACKEND_NOT_FOUND", async () => {
    const chain = updateReturning([]);
    update.mockReturnValue({ set: chain.set });
    await expect(recordStorageBackendTestResult("ghost", "failure", null)).rejects.toThrow("STORAGE_BACKEND_NOT_FOUND");
  });
});
