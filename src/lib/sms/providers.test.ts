/**
 * 短信供应商 DAL 测试（mock DB + 加密边界，只断言外部行为）。
 *
 * 覆盖：DTO 不含密钥、生效唯一通道解密、按 ID 解密（测试发送）、
 * 新建/更新密钥「留空保持」、原子切换生效通道、删除保护（生效中拒绝）、
 * 解密失败映射稳定错误码。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["enc(sms-provider:p1:secret)::sk-value"].join("");
const TEST_FIXTURE_2 = ["super-secret"].join("");
const TEST_FIXTURE_3 = ["new-secret"].join("");
const TEST_FIXTURE_4 = ["cipher"].join("");

mock.module("server-only", () => ({}));

const select = mock();
const insert = mock();
const update = mock();
const deleteMock = mock();
const transaction = mock();
mock.module("@/db", () => ({ db: { select, insert, update, delete: deleteMock, transaction } }));

const encryptSmsSecret = mock(async (value: string, context: string) => `enc(${context})::${value}`);
const decryptSmsSecret = mock(async (payload: string, context: string) =>
  payload.startsWith(`enc(${context})::`) ? payload.slice(`enc(${context})::`.length) : "",
);
mock.module("./crypto", () => ({
  encryptSmsSecret,
  decryptSmsSecret,
  smsSecretContext: (id: string) => `sms-provider:${id}:secret`,
}));

const {
  createSmsProvider,
  deleteSmsProvider,
  getEnabledSmsProvider,
  getSmsProvider,
  getSmsProviderConnection,
  listSmsProviders,
  setActiveSmsProvider,
  updateSmsProvider,
} = await import("./providers");

/** 可 await 的分页链（orderBy 直接返回行） */
function listChain(rows: unknown[]) {
  const orderBy = mock(async () => rows);
  const from = mock(() => ({ orderBy }));
  return { from, orderBy };
}

/** select → from → where → limit 链 */
function limitChain(rows: unknown[]) {
  const limit = mock(async () => rows);
  const where = mock(() => ({ limit }));
  const from = mock(() => ({ where }));
  return { from, where, limit };
}

/** insert/update → returning 链 */
function returningChain(rows: unknown[]) {
  const returning = mock(async () => rows);
  const values = mock(() => ({ returning }));
  const set = mock(() => ({ where: () => ({ returning }) }));
  return { returning, values, set };
}

/** 一行数据库记录（含密文列） */
const baseRow = {
  id: "p1",
  code: "aliyun" as const,
  name: "阿里云-测试",
  enabled: true,
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST" as const,
  authType: "access_key" as const,
  accessKeyId: "LTAI-test",
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify" as const,
  priority: 100,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  secretEncrypted: TEST_FIXTURE_1,
};

/** 列表/详情投影行（生产 SQL 不选择密文，只额外选择密文长度） */
function dtoRow(secretLength: string, overrides: Record<string, unknown> = {}) {
  const rest = { ...baseRow } as Record<string, unknown>;
  void rest.secretEncrypted;
  delete rest.secretEncrypted;
  return { ...rest, secretLength, ...overrides };
}

/** 写入入参 */
const writeInput = {
  name: "阿里云-测试",
  accessKeyId: "LTAI-test",
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify" as const,
};

beforeEach(() => {
  select.mockReset();
  insert.mockReset();
  update.mockReset();
  deleteMock.mockReset();
  transaction.mockReset();
  encryptSmsSecret.mockClear();
  decryptSmsSecret.mockClear();
});

describe("listSmsProviders", () => {
  it("按 priority 排序并折叠密文列（只回传 secretConfigured）", async () => {
    const chain = listChain([dtoRow("cipher")]);
    select.mockReturnValue({ from: chain.from });

    const rows = await listSmsProviders();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "p1", secretConfigured: true });
    expect(rows[0]).not.toHaveProperty("secretEncrypted");
    expect(rows[0]).not.toHaveProperty("secretLength");
    expect(chain.orderBy).toHaveBeenCalledTimes(1);
  });

  it("空密钥列 → secretConfigured=false", async () => {
    const chain = listChain([dtoRow("")]);
    select.mockReturnValue({ from: chain.from });
    const rows = await listSmsProviders();
    expect(rows[0]?.secretConfigured).toBe(false);
  });
});

describe("getSmsProvider", () => {
  it("命中返回 DTO（无密钥）", async () => {
    const chain = limitChain([dtoRow("cipher")]);
    select.mockReturnValue({ from: chain.from });
    const row = await getSmsProvider("p1");
    expect(row).toMatchObject({ id: "p1", secretConfigured: true });
    expect(chain.where).toHaveBeenCalledTimes(1);
  });

  it("未命中返回 null", async () => {
    const chain = limitChain([]);
    select.mockReturnValue({ from: chain.from });
    expect(await getSmsProvider("missing")).toBeNull();
  });
});

describe("getEnabledSmsProvider / getSmsProviderConnection", () => {
  it("解密密钥并返回发送连接（context 绑定记录 ID）", async () => {
    const chain = limitChain([baseRow]);
    select.mockReturnValue({ from: chain.from });

    const connection = await getEnabledSmsProvider();
    expect(connection).toMatchObject({
      id: "p1",
      accessKeyId: "LTAI-test",
      accessKeySecret: "sk-value",
      signName: "社区守望",
      templateCode: "SMS_1",
    });
    expect(decryptSmsSecret).toHaveBeenCalledWith(baseRow.secretEncrypted, "sms-provider:p1:secret");
  });

  it("无生效通道返回 null", async () => {
    const chain = limitChain([]);
    select.mockReturnValue({ from: chain.from });
    expect(await getEnabledSmsProvider()).toBeNull();
  });

  it("解密失败 → SMS_CREDENTIAL_DECRYPT_FAILED", async () => {
    const chain = limitChain([baseRow]);
    select.mockReturnValue({ from: chain.from });
    decryptSmsSecret.mockRejectedValueOnce(new Error("bad key"));
    await expect(getEnabledSmsProvider()).rejects.toMatchObject({
      code: "SMS_CREDENTIAL_DECRYPT_FAILED",
    });
  });

  it("按 ID 读取连接（测试发送路径，不要求已启用）", async () => {
    const chain = limitChain([{ ...baseRow, enabled: false }]);
    select.mockReturnValue({ from: chain.from });
    const connection = await getSmsProviderConnection("p1");
    expect(connection?.id).toBe("p1");
    expect(connection?.accessKeySecret).toBe("sk-value");
  });
});

describe("createSmsProvider", () => {
  it("密钥加密入库、默认不启用、返回 DTO", async () => {
    const chain = returningChain([dtoRow("cipher", { enabled: false })]);
    insert.mockReturnValue({ values: chain.values });

    const created = await createSmsProvider({ ...writeInput, secret: TEST_FIXTURE_2 });
    expect(encryptSmsSecret).toHaveBeenCalledWith("super-secret", expect.stringMatching(/^sms-provider:.+:secret$/));
    const valuesArg = chain.values.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(valuesArg).toMatchObject({
      code: "aliyun",
      enabled: false,
      authType: "access_key",
      endpoint: "dysmsapi.aliyuncs.com",
      method: "POST",
      priority: 100,
    });
    expect(String(valuesArg.secretEncrypted)).toContain("super-secret");
    expect(created.secretConfigured).toBe(true);
    expect(created).not.toHaveProperty("secretEncrypted");
  });

  it("缺少密钥 → SECRET_REQUIRED（绝不落库空密钥）", async () => {
    await expect(createSmsProvider({ ...writeInput, secret: "" })).rejects.toThrow("SECRET_REQUIRED");
    expect(insert).not.toHaveBeenCalled();
  });
});

describe("updateSmsProvider", () => {
  it("secret 缺省 → 保留现有密文（不写 secretEncrypted 键）", async () => {
    const chain = returningChain([dtoRow("cipher")]);
    update.mockReturnValue({ set: chain.set });

    await updateSmsProvider("p1", { ...writeInput, name: "改名" });
    const updates = chain.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(updates.name).toBe("改名");
    expect(updates).not.toHaveProperty("secretEncrypted");
    expect(encryptSmsSecret).not.toHaveBeenCalled();
    expect(updates.updatedAt).toBeInstanceOf(Date);
  });

  it("secret 提供 → 重新加密（同名 context）", async () => {
    const chain = returningChain([dtoRow("cipher")]);
    update.mockReturnValue({ set: chain.set });

    await updateSmsProvider("p1", { ...writeInput, secret: TEST_FIXTURE_3 });
    expect(encryptSmsSecret).toHaveBeenCalledWith("new-secret", "sms-provider:p1:secret");
    const updates = chain.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(String(updates.secretEncrypted)).toContain("new-secret");
  });

  it("记录不存在 → SMS_PROVIDER_NOT_FOUND", async () => {
    const chain = returningChain([]);
    update.mockReturnValue({ set: chain.set });
    await expect(updateSmsProvider("missing", writeInput)).rejects.toThrow("SMS_PROVIDER_NOT_FOUND");
  });
});

describe("setActiveSmsProvider", () => {
  it("先停用全部再启用目标（事务内两条 update）", async () => {
    const returning = mock(async () => [{ ...baseRow, secretLength: TEST_FIXTURE_4 }]);
    const txUpdate = mock(() => ({
      set: (values: Record<string, unknown>) =>
        values.enabled === false ? { where: mock(async () => {}) } : { where: mock(() => ({ returning })) },
    }));
    transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({ update: txUpdate }));

    const row = await setActiveSmsProvider("p1");
    expect(txUpdate).toHaveBeenCalledTimes(2);
    expect(row?.id).toBe("p1");
  });

  it("id=null → 仅停用全部并返回 null", async () => {
    const where = mock(async () => {});
    const txUpdate = mock(() => ({ set: () => ({ where }) }));
    transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({ update: txUpdate }));

    expect(await setActiveSmsProvider(null)).toBeNull();
    expect(txUpdate).toHaveBeenCalledTimes(1);
  });

  it("目标不存在 → SMS_PROVIDER_NOT_FOUND", async () => {
    const txUpdate = mock(() => ({
      set: (values: Record<string, unknown>) =>
        values.enabled === false
          ? { where: mock(async () => {}) }
          : { where: mock(() => ({ returning: mock(async () => []) })) },
    }));
    transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({ update: txUpdate }));
    await expect(setActiveSmsProvider("missing")).rejects.toThrow("SMS_PROVIDER_NOT_FOUND");
  });
});

describe("deleteSmsProvider", () => {
  it("已停用通道 → 删除记录", async () => {
    const chain = limitChain([{ enabled: false }]);
    select.mockReturnValue({ from: chain.from });
    const where = mock(async () => {});
    deleteMock.mockReturnValue({ where });

    await deleteSmsProvider("p1");
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(where).toHaveBeenCalledTimes(1);
  });

  it("生效中的通道 → CONFLICT（绝不删除）", async () => {
    const chain = limitChain([{ enabled: true }]);
    select.mockReturnValue({ from: chain.from });
    await expect(deleteSmsProvider("p1")).rejects.toThrow("CONFLICT");
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("记录不存在 → SMS_PROVIDER_NOT_FOUND", async () => {
    const chain = limitChain([]);
    select.mockReturnValue({ from: chain.from });
    await expect(deleteSmsProvider("missing")).rejects.toThrow("SMS_PROVIDER_NOT_FOUND");
    expect(deleteMock).not.toHaveBeenCalled();
  });
});
