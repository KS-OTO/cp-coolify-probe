/**
 * 头像上传/删除 Server Action 测试。
 *
 * 用户故事（#90 US-1/2/3/6/7）：未登录/被禁拒绝、伪图片拒绝、成功链路
 * （存储写入 → update-user → 旧对象清理）、写库失败补偿删新对象、限流。
 * A-26：私有对象读取三件套（resolveObjectReader 会话/API Key 双通道、
 * readScopedObjectAction 归属放行与 presign/回退、purgeUserStorageObjects 递归清理）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import {
  assertScopeEnabled as realAssertScopeEnabled,
  getScopeDef as realGetScopeDef,
  isScopePubliclyReadable as realIsScopePubliclyReadable,
  resolveScopeByObjectKey as realResolveScopeByObjectKey,
  SCOPE_CATALOG as realScopeCatalog,
} from "@/lib/storage/registry";

const mockGuard = mock();
const mockUpdateUser = mock();
const mockGetUserById = mock();
const mockResolveDriver = mock();
const mockGetConfiguredPublicBases = mock(() => ["/api/uploads"]);
const mockGetSession = mock();
const mockVerifyApiKey = mock();

const putCalls: [string, Uint8Array, string][] = [];
const deleteCalls: string[] = [];
/** 删除失败的键集合（模拟平台删除异常，验证告警不阻断路径） */
const failingDeleteKeys = new Set<string>();
/** 全量删除失败开关（补偿路径测试用：新键为运行时 nanoid，无法预知） */
let failAllDeletes = false;

const fakeDriver = {
  name: "fake",
  putObject: async (key: string, data: Uint8Array, type: string) => {
    putCalls.push([key, data, type]);
  },
  deleteObject: async (key: string) => {
    if (failAllDeletes || failingDeleteKeys.has(key)) throw new Error("delete down");
    deleteCalls.push(key);
  },
  publicUrl: (key: string) => `/api/uploads/${key}`,
  presignGet: () => {
    throw new Error("not supported");
  },
};

mock.module("@/lib/auth/guards", () => ({
  requireUserWithSession: (...args: unknown[]) => mockGuard(...args),
}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
  },
}));
// W4 冻结契约（verifyApiKeyForRequest）：真实模块落地前以桩替身运行
mock.module("@/lib/auth/api-key-server-plugin", () => ({
  verifyApiKeyForRequest: (...args: unknown[]) => mockVerifyApiKey(...args),
}));
mock.module("next/headers", () => ({
  headers: async () => new Headers({ cookie: "irrelevant=1" }),
}));
mock.module("@/data/users", () => ({
  getUserById: (...args: unknown[]) => mockGetUserById(...args),
}));
// 注册表部分 mock：scope 目录/键反查/公开读判定走真实实现（授权语义断言
// 有效），驱动与 publicBase 换测试替身。真实函数在 mock 注册前静态捕获
// （mock.module 不影响既有绑定）。
mock.module("@/lib/storage/registry", () => ({
  assertScopeEnabled: realAssertScopeEnabled,
  getScopeDef: realGetScopeDef,
  SCOPE_CATALOG: realScopeCatalog,
  isScopePubliclyReadable: realIsScopePubliclyReadable,
  resolveScopeByObjectKey: realResolveScopeByObjectKey,
  resolveScopeDriver: (...args: unknown[]) => mockResolveDriver(...args),
  getConfiguredPublicBases: (...args: unknown[]) => mockGetConfiguredPublicBases(...args),
}));

const mockAuthenticateApp = mock();
mock.module("@/extensions/internal/rule-data/app-auth", () => ({
  authenticateAppRequest: async (input: { audit?: () => Promise<unknown> }) => {
    await input.audit?.();
    return mockAuthenticateApp(input);
  },
  createDefaultAppAuthDeps: () => ({}),
  extractBearerToken: (authorization: string) => authorization.replace(/^Bearer\s+/i, ""),
}));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义），故用后置动态导入
const {
  uploadAvatarAction,
  deleteAvatarAction,
  __resetUploadsLimiterForTests,
  resolveObjectReader,
  readScopedObjectAction,
} = await import("./uploads");

const OK_GUARD = { ok: true, session: { user: { id: "u1", name: "U" } } };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

function pngFile(): File {
  return new File([PNG], "a.png", { type: "image/png" });
}

const OLD_IMAGE = "/api/uploads/avatars/u1/old000000000000000000.webp";

describe("头像上传/删除 Action", () => {
  beforeEach(async () => {
    mockGuard.mockClear();
    mockUpdateUser.mockClear();
    mockGetUserById.mockClear();
    mockResolveDriver.mockClear();
    putCalls.length = 0;
    deleteCalls.length = 0;
    failingDeleteKeys.clear();
    failAllDeletes = false;
    await __resetUploadsLimiterForTests();
    mockGuard.mockImplementation(async () => OK_GUARD);
    mockUpdateUser.mockImplementation(async () => ({}));
    mockGetUserById.mockImplementation(async () => ({ id: "u1", image: OLD_IMAGE }));
    mockResolveDriver.mockImplementation(() => fakeDriver);
  });

  it("未登录 → UNAUTHORIZED 且不触碰存储", async () => {
    mockGuard.mockImplementation(async () => ({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    }));
    const result = await uploadAvatarAction(pngFile());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNAUTHORIZED");
    expect(putCalls).toHaveLength(0);
  });

  it("非 File 入参 → VALIDATION_ERROR（zod 边界）", async () => {
    const result = await uploadAvatarAction("not-a-file" as unknown as File);
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });

  it("伪图片（声明 png 内容 jpeg）→ VALIDATION_ERROR 且不写存储", async () => {
    const fake = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "fake.png", { type: "image/png" });
    const result = await uploadAvatarAction(fake);
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(putCalls).toHaveLength(0);
  });

  it("成功链路：写存储 → updateUser(image=url) → 清理旧对象", async () => {
    const result = await uploadAvatarAction(pngFile());
    expect(result.ok).toBe(true);
    expect(putCalls).toHaveLength(1);
    const [key, , type] = putCalls[0]!;
    expect(key).toMatch(/^avatars\/u1\/[A-Za-z0-9_-]{21}\.png$/);
    expect(type).toBe("image/png");
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    const call = mockUpdateUser.mock.calls[0]?.[0] as { body: { image: string } };
    expect(call.body.image).toBe(`/api/uploads/${key}`);
    expect(deleteCalls).toEqual(["avatars/u1/old000000000000000000.webp"]);
  });

  it("updateUser 失败 → 补偿删除新对象并返回 INTERNAL_ERROR", async () => {
    mockUpdateUser.mockImplementation(async () => {
      throw new Error("db down");
    });
    const result = await uploadAvatarAction(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
    expect(putCalls).toHaveLength(1);
    expect(deleteCalls).toEqual([putCalls[0]![0]]);
  });

  it("存储未配置 → STORAGE_UNAVAILABLE", async () => {
    mockResolveDriver.mockImplementation(() => {
      throw new Error("STORAGE_MISCONFIGURED：驱动 cosimg 缺少配置 X");
    });
    const result = await uploadAvatarAction(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
  });

  it("每用户限流：第 7 次（1 分钟窗口内）→ RATE_LIMITED", async () => {
    mockGuard.mockImplementation(async () => ({
      ok: true,
      session: { user: { id: "u-limit", name: "L" } },
    }));
    mockGetUserById.mockImplementation(async () => ({ id: "u-limit", image: null }));
    for (let i = 0; i < 6; i += 1) {
      await expect(uploadAvatarAction(pngFile())).resolves.toMatchObject({ ok: true });
    }
    const seventh = await uploadAvatarAction(pngFile());
    expect(seventh).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });

  it("删除头像：image 置 null 并清理旧对象", async () => {
    const result = await deleteAvatarAction();
    expect(result.ok).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    const call = mockUpdateUser.mock.calls[0]?.[0] as { body: { image: null } };
    expect(call.body.image).toBeNull();
    expect(deleteCalls).toEqual(["avatars/u1/old000000000000000000.webp"]);
  });

  it("删除头像：无旧头像时不调用清理删除", async () => {
    mockGetUserById.mockImplementation(async () => ({ id: "u1", image: null }));
    await deleteAvatarAction();
    expect(deleteCalls).toHaveLength(0);
  });

  it("旧对象删除失败 → 告警不阻断，上传仍成功（US-2 容错）", async () => {
    failingDeleteKeys.add("avatars/u1/old000000000000000000.webp");
    const warnCalls: unknown[] = [];
    const originalWarn = console.warn;
    console.warn = (message: unknown, payload: unknown) => warnCalls.push(message, payload);
    try {
      const result = await uploadAvatarAction(pngFile());
      expect(result.ok).toBe(true);
      expect(warnCalls.filter((m) => m === "[uploads] 旧头像对象清理失败")).toHaveLength(1);
    } finally {
      console.warn = originalWarn;
    }
  });

  it("补偿删除失败 → 告警并返回 INTERNAL_ERROR", async () => {
    mockUpdateUser.mockImplementation(async () => {
      throw new Error("db down");
    });
    failAllDeletes = true;
    const warnCalls: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message: string) => warnCalls.push(message);
    try {
      const result = await uploadAvatarAction(pngFile());
      expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
      expect(warnCalls).toContain("[uploads] 补偿删除失败");
    } finally {
      console.warn = originalWarn;
    }
  });

  it("删除头像：updateUser 失败 → INTERNAL_ERROR（不触碰存储删除）", async () => {
    mockUpdateUser.mockImplementation(async () => {
      throw new Error("db down");
    });
    const result = await deleteAvatarAction();
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
    expect(deleteCalls).toHaveLength(0);
  });

  it("存储写入失败（putObject 抛错）→ 补偿并返回 INTERNAL_ERROR（外层兜底箭头）", async () => {
    mockResolveDriver.mockImplementation(() => ({
      ...fakeDriver,
      putObject: async () => {
        throw new Error("s3 io error");
      },
    }));
    // 同时令补偿删除失败：覆盖 .catch 告警箭头（平台删除异常的容错分支）
    failAllDeletes = true;
    const warnCalls: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message: string) => warnCalls.push(message);
    try {
      const result = await uploadAvatarAction(pngFile());
      expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
      expect(warnCalls).toContain("[uploads] 异常路径补偿删除失败");
    } finally {
      console.warn = originalWarn;
    }
  });

  it("对象存储拒绝公开 ACL → STORAGE_UNAVAILABLE 且给出可执行提示", async () => {
    mockResolveDriver.mockImplementation(() => ({
      ...fakeDriver,
      putObject: async () => {
        throw new Error("Put public object acl is not allowed");
      },
    }));
    const result = await uploadAvatarAction(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
    expect(result.ok === false && result.error.message).toContain("阻止公共访问");
  });

  it("旧头像清理检查异常 → 告警不阻断，上传仍成功（外层 catch）", async () => {
    mockGetConfiguredPublicBases.mockImplementationOnce(() => {
      throw new Error("registry exploded");
    });
    const warnCalls: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message: string) => warnCalls.push(message);
    try {
      const result = await uploadAvatarAction(pngFile());
      expect(result.ok).toBe(true);
      expect(warnCalls).toContain("[uploads] 旧头像清理检查失败");
    } finally {
      console.warn = originalWarn;
    }
  });

  it("写库前读旧头像失败 → 告警跳过清理且上传成功（外层兜底）", async () => {
    mockGuard.mockImplementation(async () => ({
      ok: true,
      session: { user: { id: "u-cleanup", name: "C" } },
    }));
    mockGetUserById.mockImplementation(async () => {
      throw new Error("query failed");
    });
    const warnCalls: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message: string) => warnCalls.push(message);
    try {
      const result = await uploadAvatarAction(pngFile());
      expect(result.ok).toBe(true);
      expect(warnCalls).toContain("[uploads] 读取当前头像失败，跳过旧对象清理");
    } finally {
      console.warn = originalWarn;
    }
  });
});

/** 会话响应最小形状（对齐 uploads.ts SessionUserResponse） */
const sessionAs = (id: string, role = "normal-user") => ({ user: { id, role }, session: {} });

/** W4 契约成功返回形状（API Key 主体） */
const apiKeyVerified = (userId: string) => ({
  ok: true,
  principal: {
    keyId: "k1",
    configId: "c1",
    kind: "user",
    userId,
    organizationId: null,
    memberRole: null,
    permissions: null,
  },
});

/** API Key 通道默认拒绝（未授权） */
const KEY_UNAUTHORIZED = { ok: false, status: 401, code: "UNAUTHORIZED" } as const;

describe("对象读取者解析（A-26）", () => {
  beforeEach(async () => {
    mockGetSession.mockReset();
    mockVerifyApiKey.mockReset();
    mockGetSession.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue(KEY_UNAUTHORIZED);
  });

  it("有效会话 → { userId, isAdmin }（role=admin→true，否则 false；不触碰 API Key）", async () => {
    mockGetSession.mockResolvedValue(sessionAs("adm", "admin"));
    expect(await resolveObjectReader(new Headers())).toEqual({ userId: "adm", isAdmin: true });
    mockGetSession.mockResolvedValue(sessionAs("u1"));
    expect(await resolveObjectReader(new Headers())).toEqual({ userId: "u1", isAdmin: false });
    expect(mockVerifyApiKey).not.toHaveBeenCalled();
  });

  it("无会话且无 Authorization → null（不触碰 API Key 通道）", async () => {
    expect(await resolveObjectReader(new Headers())).toBeNull();
    expect(mockVerifyApiKey).not.toHaveBeenCalled();
  });

  it("无会话 + Bearer API Key → 按 uploads.access 校验主体（恒非 admin）", async () => {
    mockVerifyApiKey.mockResolvedValue(apiKeyVerified("u9"));
    expect(await resolveObjectReader(new Headers({ authorization: "Bearer key-123" }))).toEqual({
      userId: "u9",
      isAdmin: false,
    });
    expect(mockVerifyApiKey).toHaveBeenCalledWith("key-123", "uploads.access");
  });

  it("API Key 校验失败（ok:false）或抛错 → null（fail-closed）", async () => {
    expect(await resolveObjectReader(new Headers({ authorization: "Bearer bad-key" }))).toBeNull();
    mockVerifyApiKey.mockRejectedValue(new Error("key backend down"));
    expect(await resolveObjectReader(new Headers({ authorization: "Bearer boom-key" }))).toBeNull();
  });

  it("非 Bearer 方案 / 空令牌 → null 且不调用校验", async () => {
    expect(await resolveObjectReader(new Headers({ authorization: "Token abc" }))).toBeNull();
    expect(await resolveObjectReader(new Headers({ authorization: "Bearer   " }))).toBeNull();
    expect(mockVerifyApiKey).not.toHaveBeenCalled();
  });

  it("getSession 抛错 → 按无会话 fail-closed，继续 API Key 通道", async () => {
    mockGetSession.mockRejectedValue(new Error("session backend down"));
    mockVerifyApiKey.mockResolvedValue(apiKeyVerified("u8"));
    expect(await resolveObjectReader(new Headers({ authorization: "Bearer k-8" }))).toEqual({
      userId: "u8",
      isAdmin: false,
    });
  });

  it("rule-data 前缀：API Key 不匹配时回落 App JWT；成功映射 / 失败 null", async () => {
    mockAuthenticateApp.mockResolvedValue({ userId: "u-rule" });
    expect(
      await resolveObjectReader(new Headers({ authorization: "Bearer app-token" }), "rule-data/accounts/a.json"),
    ).toEqual({ userId: "u-rule", isAdmin: false });
    mockAuthenticateApp.mockRejectedValue(new Error("invalid app token"));
    expect(
      await resolveObjectReader(new Headers({ authorization: "Bearer app-token" }), "rule-data/accounts/a.json"),
    ).toBeNull();
    // 非 Bearer 方案不触发 Casdoor 通道
    mockAuthenticateApp.mockClear();
    expect(await resolveObjectReader(new Headers(), "rule-data/accounts/a.json")).toBeNull();
    expect(mockAuthenticateApp).not.toHaveBeenCalled();
  });
});

describe("私有对象读取 Action（A-26）", () => {
  const presignDriver = {
    ...fakeDriver,
    presignGet: (key: string, expiresInSeconds: number) => `https://cdn.example/${key}?e=${expiresInSeconds}`,
  };

  beforeEach(async () => {
    mockGetSession.mockReset();
    mockVerifyApiKey.mockReset();
    mockResolveDriver.mockClear();
    mockGetSession.mockResolvedValue(null);
    mockVerifyApiKey.mockResolvedValue(KEY_UNAUTHORIZED);
    mockResolveDriver.mockImplementation(() => fakeDriver);
    await __resetUploadsLimiterForTests();
  });

  it("入参形状非法 → VALIDATION_ERROR", async () => {
    for (const input of [null, { key: 42 }]) {
      await expect(readScopedObjectAction(input)).resolves.toMatchObject({
        ok: false,
        error: { code: "VALIDATION_ERROR" },
      });
    }
  });

  it("非法键/未登记 scope/未认证 → NOT_FOUND（fail-closed，不触驱动、不泄露存在性）", async () => {
    await expect(readScopedObjectAction({ key: "bad" })).resolves.toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    await expect(readScopedObjectAction({ key: "misc/u1/a.pdf" })).resolves.toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    await expect(readScopedObjectAction({ key: "docs/u1/a.pdf" })).resolves.toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect(mockResolveDriver).not.toHaveBeenCalled();
  });

  it("已认证非属主 → FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue(sessionAs("u2"));
    await expect(readScopedObjectAction({ key: "docs/u1/a.pdf" })).resolves.toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });

  it("管理员读取他人对象 → 放行", async () => {
    mockGetSession.mockResolvedValue(sessionAs("adm", "admin"));
    expect(await readScopedObjectAction({ key: "docs/u1/a.pdf" })).toEqual({
      ok: true,
      url: "/api/uploads/docs/u1/a.pdf",
    });
  });

  it("属主 + local 驱动（无预签名能力）→ 回退同路径 /api/uploads/{key}", async () => {
    mockGetSession.mockResolvedValue(sessionAs("u1"));
    expect(await readScopedObjectAction({ key: "docs/u1/a.pdf" })).toEqual({
      ok: true,
      url: "/api/uploads/docs/u1/a.pdf",
    });
  });

  it("属主 + 支持预签名的驱动 → presignGet(key, 300)", async () => {
    mockGetSession.mockResolvedValue(sessionAs("u1"));
    mockResolveDriver.mockImplementation(() => presignDriver);
    expect(await readScopedObjectAction({ key: "docs/u1/a.pdf" })).toEqual({
      ok: true,
      url: "https://cdn.example/docs/u1/a.pdf?e=300",
    });
  });

  it("public scope 键 → 认证读取者直接取 publicUrl", async () => {
    mockGetSession.mockResolvedValue(sessionAs("u1"));
    expect(await readScopedObjectAction({ key: "avatars/u1/a.png" })).toEqual({
      ok: true,
      url: "/api/uploads/avatars/u1/a.png",
    });
  });

  it("驱动解析失败 → STORAGE_UNAVAILABLE", async () => {
    mockGetSession.mockResolvedValue(sessionAs("u1"));
    mockResolveDriver.mockImplementation(() => {
      throw new Error("STORAGE_MISCONFIGURED：驱动 cosdoc 缺少配置 X");
    });
    await expect(readScopedObjectAction({ key: "docs/u1/a.pdf" })).resolves.toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE" },
    });
  });
});
