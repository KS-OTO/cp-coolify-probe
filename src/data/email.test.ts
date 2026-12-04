/**
 * 邮件数据访问层测试（需求：邮件发送与场景管理，US-2 管理 SMTP 服务 / US-4 场景与模板）
 *
 * - 发送队列（outbox）：加密入队、原子领取租约、sent/dead 状态机
 * - SMTP 服务：密码加密落库、更新保留旧密文、原子唯一启用、删除保护
 * - 管理源/场景/模板：未实现来源显式拒绝、活动模板必须同场景
 * - 投递日志：写入与分页查询
 *
 * @remarks 通过 mock.module 隔离数据库与凭证加密边界，仅断言外部行为；
 * 断言密文列名与明文凭据不会进入公开 DTO。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["invalid-ciphertext"].join("");
const TEST_FIXTURE_2 = ["smtp-super-secret"].join("");

mock.module("server-only", () => ({}));

const select = mock();
const insert = mock();
const update = mock();
const deleteMock = mock();
const transaction = mock();
const execute = mock();
const count = mock();
mock.module("@/db", () => ({
  db: { select, insert, update, delete: deleteMock, transaction, execute, $count: count },
}));

const encryptEmailSecret = mock(async (value: string) => `enc:${value}`);
const decryptEmailSecret = mock(async (value: string) => value.replace("enc:", ""));
mock.module("@/lib/email/crypto", () => ({ encryptEmailSecret, decryptEmailSecret }));

const isProviderInGateway = mock(async () => false);
const saveEmailGateway = mock(async (_input: unknown) => {});
const getEmailGatewaySettings = mock(async () => ({ id: "default", timezone: "UTC" }));
const listEmailGatewayRoutes = mock(async (): Promise<unknown[]> => []);
mock.module("@/data/email-gateway", () => ({
  isProviderInGateway,
  saveEmailGateway,
  getEmailGatewaySettings,
  listEmailGatewayRoutes,
}));

/** update().set().where() 链 */
function updateChain() {
  const where = mock(async () => {});
  const set = mock(() => ({ where }));
  return { set, where };
}

/** update().set().where().returning() 链 */
function updateReturningChain(rows: unknown[] = []) {
  const returning = mock(async () => rows);
  const where = mock(() => ({ returning }));
  const set = mock(() => ({ where }));
  return { set, where, returning };
}

/** 提取 drizzle sql 模板中的插值参数，用于断言驱动层收到的参数类型。 */
function sqlParamValues(statement: unknown): unknown[] {
  if (!statement || typeof statement !== "object" || !("queryChunks" in statement)) return [];
  const { queryChunks } = statement;
  if (!Array.isArray(queryChunks)) return [];
  // 文本片段为 StringChunk（value 是字符串数组），其余条目即插值参数
  return queryChunks.filter((chunk) => {
    if (!chunk || typeof chunk !== "object" || !("value" in chunk)) return true;
    return !Array.isArray(chunk.value);
  });
}

/** 安全 SMTP DTO 行样本 */
function providerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    sourceId: "better_auth",
    name: "SMTP",
    host: "smtp.example.com",
    port: 465,
    secure: true,
    username: "u",
    fromAddress: "noreply@example.com",
    fromName: "App",
    replyTo: null,
    enabled: false,
    maxRetries: 5,
    passwordConfigured: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  select.mockReset();
  insert.mockReset();
  update.mockReset();
  deleteMock.mockReset();
  transaction.mockReset();
  execute.mockReset();
  count.mockReset();
  encryptEmailSecret.mockReset();
  encryptEmailSecret.mockImplementation(async (value: string) => `enc:${value}`);
  decryptEmailSecret.mockReset();
  decryptEmailSecret.mockImplementation(async (value: string) => value.replace("enc:", ""));
  listEmailGatewayRoutes.mockReset();
  listEmailGatewayRoutes.mockResolvedValue([]);
  saveEmailGateway.mockClear();
  isProviderInGateway.mockReset();
  isProviderInGateway.mockResolvedValue(false);
});

describe("auth email outbox DAL", () => {
  it("使用调用方事务写入加密事件", async () => {
    const encrypt = mock(async (value: string) => `cipher:${value}`);
    const values = mock(async () => {});
    const insertInTransaction = mock(() => ({ values }));
    const { insertAuthEmailEvent } = await import("./email");

    await insertAuthEmailEvent(
      { insert: insertInTransaction } as never,
      {
        source: "better_auth",
        scenario: "email_verification",
        recipient: "USER@example.com",
        locale: "en",
        variables: { url: "https://example.com/verify?token=secret" },
      },
      encrypt,
    );

    expect(insertInTransaction).toHaveBeenCalledTimes(1);
    const payload = values.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.recipientEncrypted).toBe("cipher:user@example.com");
    expect(payload.variablesEncrypted).toBe('cipher:{"url":"https://example.com/verify?token=secret"}');
    expect(JSON.stringify(payload)).not.toContain('"recipient":"USER@example.com"');
    expect(encrypt).toHaveBeenNthCalledWith(
      1,
      "user@example.com",
      expect.stringMatching(/^auth-email-event:.+:recipient$/),
    );
    expect(encrypt).toHaveBeenNthCalledWith(
      2,
      '{"url":"https://example.com/verify?token=secret"}',
      expect.stringMatching(/^auth-email-event:.+:variables$/),
    );
  });

  it("createAuthEmailEventWriter 在调用方事务内写入并归一化收件地址", async () => {
    const values = mock(async () => {});
    const insertInTransaction = mock(() => ({ values }));
    const { createAuthEmailEventWriter } = await import("./email");

    const writer = createAuthEmailEventWriter({ insert: insertInTransaction } as never);
    const { id } = await writer.insert({
      source: "better_auth",
      scenario: "password_reset",
      recipient: "  User@Example.com ",
      variables: { url: "https://example.com/reset" },
    });

    expect(id).toHaveLength(21);
    expect(encryptEmailSecret).toHaveBeenCalledWith("user@example.com", `auth-email-event:${id}:recipient`);
    const payload = values.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      source: "better_auth",
      scenario: "password_reset",
      recipientEncrypted: "enc:user@example.com",
    });
    // 未提供 locale 时不写该列，避免覆盖数据库默认值
    expect(payload).not.toHaveProperty("locale");
  });

  it("claimAuthEmailEvent 领取事件并把时间参数序列化为 ISO 字符串", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const claimed = {
      id: "e1",
      source: "better_auth",
      scenario: "email_verification",
      recipientEncrypted: "cipher",
      locale: null,
      variablesEncrypted: "cipher",
      attempts: 1,
    };
    execute.mockResolvedValueOnce([claimed]);
    const { claimAuthEmailEvent } = await import("./email");

    const result = await claimAuthEmailEvent(60_000, now);

    expect(result).toEqual(claimed);
    const params = sqlParamValues(execute.mock.calls[0]?.[0]);
    // 驱动层不接受 Date 实例（ERR_INVALID_ARG_TYPE），必须全部为已序列化字符串
    expect(params.some((value) => value instanceof Date)).toBe(false);
    expect(params).toContain(now.toISOString());
    expect(params).toContain(new Date(now.getTime() + 60_000).toISOString());
  });

  it("claimAuthEmailEvent 无可领取事件时返回 null", async () => {
    execute.mockResolvedValueOnce([]);
    const { claimAuthEmailEvent } = await import("./email");

    expect(await claimAuthEmailEvent(1_000)).toBeNull();
  });

  it("markAuthEmailEventSent 仅对 processing 事件落 sent 与 sentAt", async () => {
    const { set, where } = updateChain();
    update.mockReturnValue({ set });
    const now = new Date("2026-02-02T00:00:00.000Z");
    const { markAuthEmailEventSent } = await import("./email");

    await markAuthEmailEventSent("e1", now);

    expect(set).toHaveBeenCalledWith({
      status: "sent",
      leaseExpiresAt: null,
      lastErrorCode: null,
      sentAt: now,
    });
    expect(where).toHaveBeenCalledTimes(1);
  });

  it("rescheduleAuthEmailEvent 未达上限回到 pending 并保留 availableAt", async () => {
    const { set } = updateChain();
    update.mockReturnValue({ set });
    const availableAt = new Date("2026-03-03T00:00:00.000Z");
    const { rescheduleAuthEmailEvent } = await import("./email");

    await rescheduleAuthEmailEvent({
      id: "e1",
      errorCode: "SMTP_CONNECT_FAILED",
      attempts: 1,
      maxAttempts: 3,
      availableAt,
    });

    expect(set).toHaveBeenCalledWith({
      status: "pending",
      leaseExpiresAt: null,
      lastErrorCode: "SMTP_CONNECT_FAILED",
      availableAt,
    });
  });

  it("rescheduleAuthEmailEvent 达到上限置为 dead 且不写 availableAt", async () => {
    const { set } = updateChain();
    update.mockReturnValue({ set });
    const { rescheduleAuthEmailEvent } = await import("./email");

    await rescheduleAuthEmailEvent({
      id: "e1",
      errorCode: "SMTP_SEND_FAILED",
      attempts: 3,
      maxAttempts: 3,
      availableAt: new Date(),
    });

    const payload = set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.status).toBe("dead");
    expect(payload).not.toHaveProperty("availableAt");
  });

  it("failAuthEmailEvent 置为 dead 并只记录归一化错误码", async () => {
    const { set, where } = updateChain();
    update.mockReturnValue({ set });
    const { failAuthEmailEvent } = await import("./email");

    await failAuthEmailEvent("e1", "TEMPLATE_NOT_FOUND");

    expect(set).toHaveBeenCalledWith({
      status: "dead",
      leaseExpiresAt: null,
      lastErrorCode: "TEMPLATE_NOT_FOUND",
    });
    expect(where).toHaveBeenCalledTimes(1);
  });
});

describe("email DAL", () => {
  it("getUserLocaleByEmail 返回用户语言偏好", async () => {
    const limit = mock(async () => [{ locale: "zh-CN" }]);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const { getUserLocaleByEmail } = await import("./email");

    expect(await getUserLocaleByEmail("  User@Example.com ")).toBe("zh-CN");
  });

  it("getUserLocaleByEmail 未知邮箱返回 null", async () => {
    const limit = mock(async () => []);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const { getUserLocaleByEmail } = await import("./email");

    expect(await getUserLocaleByEmail("nobody@example.com")).toBeNull();
  });

  it("公开列表永不返回密文列", async () => {
    const orderBy = mock(async () => [
      {
        id: "p1",
        name: "SMTP",
        host: "smtp.example.com",
        secure: true,
        fromAddress: "noreply@example.com",
        fromName: "App",
        passwordConfigured: false,
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    select.mockReturnValue({ from: () => ({ leftJoin: () => ({ orderBy }) }) });
    const { listEmailProviders } = await import("./email");
    const [row] = await listEmailProviders();
    expect(row).not.toHaveProperty("passwordEncrypted");
    expect(row).not.toHaveProperty("usernameEncrypted");
    expect(row).not.toHaveProperty("portEncrypted");
    expect(row?.passwordConfigured).toBe(false);
  });

  it("凭据解密失败只抛出稳定错误码", async () => {
    const limit = mock(async () => [
      {
        id: "p1",
        host: "smtp.example.com",
        port: 465,
        secure: true,
        username: "u",
        passwordEncrypted: TEST_FIXTURE_1,
        fromAddress: "noreply@example.com",
        fromName: "App",
        replyTo: null,
      },
    ]);
    decryptEmailSecret.mockRejectedValueOnce(new Error("OperationError: ciphertext detail"));
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const { getEmailProviderConnection } = await import("./email");

    await expect(getEmailProviderConnection("p1")).rejects.toThrow("EMAIL_CREDENTIAL_DECRYPT_FAILED");
  });

  it("getEmailProviderConnection 无匹配服务时返回 null", async () => {
    const limit = mock(async () => []);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const { getEmailProviderConnection } = await import("./email");

    expect(await getEmailProviderConnection("missing")).toBeNull();
  });

  it("getEmailProvider 返回安全 DTO（含启用态、无密文列）", async () => {
    const limit = mock(async () => [providerRow({ enabled: true })]);
    select.mockReturnValue({
      from: () => ({ leftJoin: () => ({ where: () => ({ limit }) }) }),
    });
    const { getEmailProvider } = await import("./email");

    const provider = await getEmailProvider("p1");
    expect(provider).toMatchObject({
      id: "p1",
      enabled: true,
      gatewayPriority: null,
      passwordConfigured: true,
    });
    expect(provider).not.toHaveProperty("passwordEncrypted");
  });

  it("getEmailProvider 无匹配服务时返回 null", async () => {
    const limit = mock(async () => []);
    select.mockReturnValue({
      from: () => ({ leftJoin: () => ({ where: () => ({ limit }) }) }),
    });
    const { getEmailProvider } = await import("./email");

    expect(await getEmailProvider("missing")).toBeNull();
  });

  it("createEmailProvider 加密密码、不隐式启用且落库不含明文", async () => {
    const returning = mock(async () => [providerRow()]);
    const values = mock(() => ({ returning }));
    insert.mockReturnValue({ values });
    const { createEmailProvider } = await import("./email");

    const result = await createEmailProvider({
      sourceId: "better_auth",
      name: "SMTP",
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: TEST_FIXTURE_2,
      fromAddress: "noreply@example.com",
      fromName: "App",
      replyTo: null,
    });

    const payload = values.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.enabled).toBe(false);
    expect(payload.passwordEncrypted).toBe("enc:smtp-super-secret");
    expect(encryptEmailSecret).toHaveBeenCalledWith(
      "smtp-super-secret",
      `email-provider:${payload.id as string}:password`,
    );
    expect(JSON.stringify(payload)).not.toContain('"password":"smtp-super-secret"');
    expect(result).toMatchObject({ id: "p1", passwordConfigured: true });
    expect(result).not.toHaveProperty("passwordEncrypted");
  });

  it("createEmailProvider 未返回行时抛出稳定错误码", async () => {
    const returning = mock(async () => []);
    insert.mockReturnValue({ values: () => ({ returning }) });
    const { createEmailProvider } = await import("./email");

    await expect(
      createEmailProvider({
        sourceId: "better_auth",
        name: "SMTP",
        host: "smtp.example.com",
        port: 465,
        secure: true,
        username: "u",
        password: "p",
        fromAddress: "noreply@example.com",
        fromName: "App",
        replyTo: null,
      }),
    ).rejects.toThrow("EMAIL_PROVIDER_NOT_FOUND");
  });

  it("updateEmailProvider 仅写入变更字段并在提供密码时重新加密", async () => {
    const { set, returning } = updateReturningChain([providerRow({ name: "Updated" })]);
    update.mockReturnValue({ set });
    const { updateEmailProvider } = await import("./email");

    const result = await updateEmailProvider("p1", {
      name: "Updated",
      port: 587,
      secure: false,
      password: TEST_FIXTURE_2,
    });

    const payload = set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).toMatchObject({ name: "Updated", port: 587, secure: false });
    expect(payload).not.toHaveProperty("host");
    expect(payload.updatedAt).toBeInstanceOf(Date);
    expect(encryptEmailSecret).toHaveBeenCalledWith("smtp-super-secret", "email-provider:p1:password");
    expect(result.name).toBe("Updated");
    expect(returning).toHaveBeenCalledTimes(1);
  });

  it("updateEmailProvider 未提供密码时保留既有密文", async () => {
    const { set } = updateReturningChain([providerRow()]);
    update.mockReturnValue({ set });
    const { updateEmailProvider } = await import("./email");

    await updateEmailProvider("p1", { name: "Renamed" });

    const payload = set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("passwordEncrypted");
    expect(encryptEmailSecret).not.toHaveBeenCalled();
  });

  it("updateEmailProvider 目标不存在时抛出稳定错误码", async () => {
    const { set } = updateReturningChain([]);
    update.mockReturnValue({ set });
    const { updateEmailProvider } = await import("./email");

    await expect(updateEmailProvider("missing", { name: "X" })).rejects.toThrow("EMAIL_PROVIDER_NOT_FOUND");
  });

  it("setActiveEmailProvider 通过网关兼容桥追加路由并保留既有配置", async () => {
    const limit = mock(async () => [providerRow({ enabled: true })]);
    select.mockReturnValue({
      from: () => ({ leftJoin: () => ({ where: () => ({ limit }) }) }),
    });
    listEmailGatewayRoutes.mockResolvedValueOnce([{ providerId: "p0", priority: 2, dailyLimit: 100, maxRetries: 1 }]);
    const { setActiveEmailProvider } = await import("./email");

    const result = await setActiveEmailProvider("p1");

    expect(saveEmailGateway).toHaveBeenCalledWith({
      timezone: "UTC",
      routes: [
        { providerId: "p0", priority: 2, dailyLimit: 100, maxRetries: 1 },
        { providerId: "p1", priority: 3, dailyLimit: 300, maxRetries: 5 },
      ],
    });
    expect(result).toMatchObject({ id: "p1", enabled: true });
  });

  it("setActiveEmailProvider(null) 拒绝清空网关（空网关会阻断认证邮件）", async () => {
    const { setActiveEmailProvider } = await import("./email");

    await expect(setActiveEmailProvider(null)).rejects.toThrow("CONFLICT");
    expect(saveEmailGateway).not.toHaveBeenCalled();
  });

  it("setActiveEmailProvider 目标不存在时抛出稳定错误码", async () => {
    const limit = mock(async () => []);
    select.mockReturnValue({
      from: () => ({ leftJoin: () => ({ where: () => ({ limit }) }) }),
    });
    const { setActiveEmailProvider } = await import("./email");

    await expect(setActiveEmailProvider("missing")).rejects.toThrow("EMAIL_PROVIDER_NOT_FOUND");
  });

  it("deleteEmailProvider 拒绝删除已接入网关的服务", async () => {
    const limit = mock(async () => [{ id: "p1" }]);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    isProviderInGateway.mockResolvedValueOnce(true);
    const { deleteEmailProvider } = await import("./email");

    await expect(deleteEmailProvider("p1")).rejects.toThrow("PROVIDER_IN_USE");
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("deleteEmailProvider 对不存在的服务抛出稳定错误码", async () => {
    const limit = mock(async () => []);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const { deleteEmailProvider } = await import("./email");

    await expect(deleteEmailProvider("missing")).rejects.toThrow("EMAIL_PROVIDER_NOT_FOUND");
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("deleteEmailProvider 删除未接入网关的服务", async () => {
    const limit = mock(async () => [{ id: "p1" }]);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    isProviderInGateway.mockResolvedValueOnce(false);
    const where = mock(async () => {});
    deleteMock.mockReturnValue({ where });
    const { deleteEmailProvider } = await import("./email");

    await deleteEmailProvider("p1");

    expect(where).toHaveBeenCalledTimes(1);
  });
});

describe("email 管理源、场景与模板 DAL", () => {
  it("listEmailManagementSources 按 id 排序返回全部来源", async () => {
    const rows = [
      { id: "better_auth", implemented: true, enabled: true },
      { id: "casdoor", implemented: false, enabled: false },
    ];
    const orderBy = mock(async () => rows);
    select.mockReturnValue({ from: () => ({ orderBy }) });
    const { listEmailManagementSources } = await import("./email");

    expect(await listEmailManagementSources()).toEqual(rows);
  });

  it("setActiveEmailManagementSource 拒绝未实现的 casdoor 且不开启事务", async () => {
    const limit = mock(async () => [{ id: "casdoor", implemented: false }]);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const { setActiveEmailManagementSource } = await import("./email");

    await expect(setActiveEmailManagementSource("casdoor")).rejects.toThrow("SOURCE_NOT_AVAILABLE");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("setActiveEmailManagementSource 原子切换唯一启用来源", async () => {
    const limit = mock(async () => [{ id: "better_auth", implemented: true }]);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const returning = mock(async () => [{ id: "better_auth", implemented: true, enabled: true }]);
    const where = mock(() => ({ returning }));
    const set = mock(() => ({ where }));
    const txUpdate = mock(() => ({ set }));
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb({ update: txUpdate }));
    const { setActiveEmailManagementSource } = await import("./email");

    const row = await setActiveEmailManagementSource("better_auth");

    expect(row).toMatchObject({ id: "better_auth", enabled: true });
    expect(set.mock.calls[0]?.[0]).toMatchObject({ enabled: false });
    expect(set.mock.calls[1]?.[0]).toMatchObject({ enabled: true });
  });

  it("setActiveEmailManagementSource 更新无行返回时抛出稳定错误码", async () => {
    const limit = mock(async () => [{ id: "better_auth", implemented: true }]);
    select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
    const returning = mock(async () => []);
    const txUpdate = mock(() => ({ set: () => ({ where: () => ({ returning }) }) }));
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb({ update: txUpdate }));
    const { setActiveEmailManagementSource } = await import("./email");

    await expect(setActiveEmailManagementSource("better_auth")).rejects.toThrow("SOURCE_NOT_AVAILABLE");
  });

  it("listEmailScenarios 联表返回场景与其活动模板", async () => {
    const rows = [{ scenario: { scenarioKey: "email_verification" }, activeTemplate: { id: "t1" } }];
    const orderBy = mock(async () => rows);
    const innerJoin = mock(() => ({ orderBy }));
    select.mockReturnValue({ from: () => ({ innerJoin }) });
    const { listEmailScenarios } = await import("./email");

    expect(await listEmailScenarios()).toEqual(rows);
  });

  it("listEmailTemplates 按场景与名称排序返回模板目录", async () => {
    const rows = [{ id: "t1", scenario: "email_verification", name: "verify" }];
    const orderBy = mock(async () => rows);
    select.mockReturnValue({ from: () => ({ orderBy }) });
    const { listEmailTemplates } = await import("./email");

    expect(await listEmailTemplates()).toEqual(rows);
  });

  it("getEnabledEmailScenario 只返回启用场景的活动模板", async () => {
    const row = { scenario: { scenarioKey: "password_reset" }, template: { id: "t2" } };
    const limit = mock(async () => [row]);
    select.mockReturnValue({ from: () => ({ innerJoin: () => ({ where: () => ({ limit }) }) }) });
    const { getEnabledEmailScenario } = await import("./email");

    expect(await getEnabledEmailScenario("password_reset")).toEqual(row);
  });

  it("getEnabledEmailScenario 场景未启用时返回 null", async () => {
    const limit = mock(async () => []);
    select.mockReturnValue({ from: () => ({ innerJoin: () => ({ where: () => ({ limit }) }) }) });
    const { getEnabledEmailScenario } = await import("./email");

    expect(await getEnabledEmailScenario("magic_link")).toBeNull();
  });

  it("updateEmailScenario 拒绝引用其他场景的模板", async () => {
    const txSelect = mock(() => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }));
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ select: txSelect, update: mock() }),
    );
    const { updateEmailScenario } = await import("./email");

    await expect(
      updateEmailScenario("email_verification", { enabled: true, activeTemplateId: "t-other" }),
    ).rejects.toThrow("TEMPLATE_NOT_FOUND");
  });

  it("updateEmailScenario 原子更新场景活动模板", async () => {
    const txSelect = mock(() => ({
      from: () => ({ where: () => ({ limit: async () => [{ id: "t1" }] }) }),
    }));
    const returning = mock(async () => [{ scenarioKey: "email_verification", enabled: true, activeTemplateId: "t1" }]);
    const set = mock(() => ({ where: () => ({ returning }) }));
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ select: txSelect, update: () => ({ set }) }),
    );
    const { updateEmailScenario } = await import("./email");

    const row = await updateEmailScenario("email_verification", {
      enabled: true,
      activeTemplateId: "t1",
    });

    expect(set).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, activeTemplateId: "t1" }));
    expect(row).toMatchObject({ scenarioKey: "email_verification", activeTemplateId: "t1" });
  });

  it("updateEmailScenario 场景行不存在时抛出稳定错误码", async () => {
    const txSelect = mock(() => ({
      from: () => ({ where: () => ({ limit: async () => [{ id: "t1" }] }) }),
    }));
    const txUpdate = mock(() => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) }));
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ select: txSelect, update: txUpdate }),
    );
    const { updateEmailScenario } = await import("./email");

    await expect(updateEmailScenario("new_device", { enabled: true, activeTemplateId: "t1" })).rejects.toThrow(
      "EMAIL_SCENARIO_NOT_FOUND",
    );
  });
});
