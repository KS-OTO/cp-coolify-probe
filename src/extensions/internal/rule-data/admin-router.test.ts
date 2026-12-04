/**
 * Admin 端 ruleDataAdminRouter 单测（issue #110 Part 2）：
 * 权限点常量、requirePermission 链（mock profile/permissions）、
 * 五路由成功路径、错误映射、fail-closed 无权限分支。
 */
import { call, ORPCError } from "@orpc/server";

import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { RuleDataError, type AdminRuleFileRow, type RuleFileRow } from "./service";

// ─── 依赖 mock（@/server/middlewares 链 + 审计 + 运行时） ──

const mockHasPermission = mock(async () => true);
mock.module("@/data/api-keys", () => ({
  authenticateApiKey: async () => null,
}));
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: (...args: unknown[]) => mockHasPermission(...(args as [string, string])),
  hasPermissionSync: () => true,
}));
mock.module("@/lib/auth/session-user", () => ({
  getUserRole: (user: unknown) =>
    user && typeof user === "object" && "role" in user ? (user as { role?: string }).role : undefined,
  isAdminUser: () => true,
  getUserBanned: () => false,
}));
mock.module("@/data/profile", () => ({
  getProfile: async () => ({ id: "admin-1", banned: false, role: "admin" }),
}));
const mockRecordAudit = mock(async () => {});
mock.module("@/lib/audit", () => ({
  recordAudit: (...args: unknown[]) => mockRecordAudit(...(args as [unknown])),
}));

const store = {
  adminStats: async () => ({ files: 5, users: 3, totalBytes: 100 }),
  adminList: async () => ({ items: [] as AdminRuleFileRow[], nextCursor: null }),
  findById: async () => row(),
  remove: async () => {},
};
const storage = {
  putObject: async () => {},
  deleteObject: async () => {},
  presignGet: () => "https://signed.example.com/rule-data/x",
  publicUrl: (key: string) => `/api/uploads/${key}`,
};
mock.module("./runtime", () => ({
  getRuleDataRuntime: async () => ({ store, storage }),
}));
// #141：admin-router 基座现挂 authMiddleware——单测需 mock 会话解析
// （真实 better-auth getSession 在单测环境不可用）
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({
        response: {
          user: { id: "admin-1", email: "admin@x.c", name: "Admin", role: "admin" },
          session: { id: "s1", expiresAt: new Date(Date.now() + 86400000) },
        },
      }),
    },
  },
}));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）——静态 import 无法满足
const { RULE_DATA_PERMS, ruleDataAdminRouter } = await import("./admin-router");

// ─── 测试数据 ─────────────────────────────────────────────

function row(overrides: Partial<RuleFileRow> = {}): RuleFileRow {
  return {
    id: "f-1",
    userId: "u-1",
    name: "rules.jsonl",
    objectKey: "rule-data/u-1/f-1/v1.jsonl",
    version: 1,
    sizeBytes: 10,
    lineCount: 1,
    sha256: "a".repeat(64),
    lastDeviceId: "dev-1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

function adminRow(name: string): AdminRuleFileRow {
  const r = row({ name });
  return {
    id: r.id,
    userId: r.userId,
    name: r.name,
    version: r.version,
    sizeBytes: r.sizeBytes,
    lineCount: r.lineCount,
    sha256: r.sha256,
    lastDeviceId: r.lastDeviceId,
    createdAtIso: r.createdAt.toISOString(),
    updatedAtIso: r.updatedAt.toISOString(),
    userEmail: `${name}@x.c`,
  };
}

const ADMIN_CTX = {
  user: { id: "admin-1", email: "admin@x.c", name: "Admin", role: "admin" },
  ip: "1.2.3.4",
  headers: new Headers(),
  authType: "session" as const,
  requestId: "req-1",
};

beforeEach(beforeEachAdminReset);

/** 复位 fake 行为（用例内的覆写不跨用例泄漏） */
function beforeEachAdminReset() {
  store.adminStats = async () => ({ files: 5, users: 3, totalBytes: 100 });
  store.adminList = async () => ({ items: [], nextCursor: null });
  store.findById = async () => row();
  store.remove = async () => {};
  storage.deleteObject = async () => {};
  storage.presignGet = () => "https://signed.example.com/rule-data/x";
  mockHasPermission.mockImplementation(async () => true);
  mockRecordAudit.mockClear();
}

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("RULE_DATA_PERMS（内部权限点）", () => {
  it("read/manage 与 §4.5.3 保留命名空间一致", () => {
    expect(RULE_DATA_PERMS).toEqual({
      read: "internal:rule-data:read",
      manage: "internal:rule-data:manage",
    });
  });
});

describe("ruleDataAdminRouter 路由形状", () => {
  it("恰为五路由键", () => {
    expect(Object.keys(ruleDataAdminRouter).toSorted()).toEqual(["downloadUrl", "list", "preview", "remove", "stats"]);
  });
});

describe("stats（US-M1）", () => {
  it("成功：read 权限点校验 + 统计透传", async () => {
    const result = await call(ruleDataAdminRouter.stats, undefined, {
      context: ADMIN_CTX,
    });
    expect(result).toEqual({ files: 5, users: 3, totalBytes: 100 });
    expect(mockHasPermission).toHaveBeenCalledWith("admin", "internal:rule-data:read");
  });

  it("无权限 → FORBIDDEN（fail-closed）", async () => {
    mockHasPermission.mockImplementation(async () => false);
    const error = await call(ruleDataAdminRouter.stats, undefined, {
      context: ADMIN_CTX,
    }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("FORBIDDEN");
  });

  it("RuleDataError 同步抛出 → 映射 ORPCError（throwMapped 全分支）", async () => {
    const cases = [
      ["NAME_TAKEN", "VALIDATION_ERROR"],
      ["VALIDATION_ERROR", "VALIDATION_ERROR"],
      ["QUOTA_EXCEEDED", "QUOTA_EXCEEDED"],
      ["STORAGE_UNAVAILABLE", "STORAGE_UNAVAILABLE"],
      ["NOT_FOUND", "NOT_FOUND"],
    ] as const;
    for (const [domainCode, orpcCode] of cases) {
      beforeEachAdminReset();
      store.adminStats = () => {
        throw new RuleDataError(domainCode, domainCode);
      };
      const error = await call(ruleDataAdminRouter.stats, undefined, {
        context: ADMIN_CTX,
      }).catch((e: unknown) => e);
      expect((error as ORPCError).code, domainCode).toBe(orpcCode);
    }
  });

  it("RuleDataError 异步 reject → 同样映射（回归：runOrThrow 必须 await，否则 500 逃逸）", async () => {
    beforeEachAdminReset();
    store.adminStats = async () => {
      throw new RuleDataError("STORAGE_UNAVAILABLE", "STORAGE_UNAVAILABLE");
    };
    const error = await call(ruleDataAdminRouter.stats, undefined, {
      context: ADMIN_CTX,
    }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("STORAGE_UNAVAILABLE");
  });

  it("非领域错误 → 原样上抛（不映射）", async () => {
    store.adminStats = () => {
      throw new Error("boom");
    };
    const error = await call(ruleDataAdminRouter.stats, undefined, {
      context: ADMIN_CTX,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ORPCError);
    expect((error as Error).message).toBe("boom");
  });
});

describe("list（US-M2）", () => {
  it("成功：透传分页结果；limit 缺省 20、cursor 缺省 null", async () => {
    store.adminList = async (params) => {
      expect(params).toEqual({ userId: undefined, cursor: null, limit: 20 });
      return { items: [adminRow("a.jsonl")], nextCursor: null };
    };
    const result = await call(ruleDataAdminRouter.list, {}, { context: ADMIN_CTX });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ name: "a.jsonl", userEmail: "a.jsonl@x.c" });
  });

  it("userId 过滤 + name 模糊过滤（大小写不敏感）", async () => {
    store.adminList = async (params) => {
      expect(params.userId).toBe("u-2");
      return {
        items: [adminRow("Alpha.jsonl"), adminRow("beta.jsonl")],
        nextCursor: "cursor-1",
      };
    };
    const result = await call(ruleDataAdminRouter.list, { userId: "u-2", name: "BETA" }, { context: ADMIN_CTX });
    expect(result.items.map((r) => r.name)).toEqual(["beta.jsonl"]);
    expect(result.nextCursor).toBe("cursor-1");
  });
});

describe("preview（US-M3）", () => {
  it("成功：服务端拉取对象，行数 ≤50 且 truncated 判定", async () => {
    const lines = Array.from({ length: 51 }, (_, i) => `line-${i}`);
    globalThis.fetch = (async () => new Response(lines.join("\n"), { status: 200 })) as typeof fetch;
    const result = await call(
      ruleDataAdminRouter.preview,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    );
    expect(result.file).toMatchObject({
      id: "f-1",
      userId: "u-1",
      name: "rules.jsonl",
      userEmail: null,
      createdAtIso: "2026-01-01T00:00:00.000Z",
    });
    expect(result.lines).toHaveLength(50);
    expect(result.lines[0]).toBe("line-0");
    expect(result.truncated).toBe(true);
  });

  it("不足 50 行 → truncated false；归属邮箱取自 adminList", async () => {
    globalThis.fetch = (async () => new Response("l1\nl2", { status: 200 })) as typeof fetch;
    store.adminList = async () => ({
      items: [adminRow("owner")],
      nextCursor: null,
    });
    const result = await call(
      ruleDataAdminRouter.preview,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    );
    expect(result.lines).toEqual(["l1", "l2"]);
    expect(result.truncated).toBe(false);
    expect(result.file.userEmail).toBe("owner@x.c");
  });

  it("文件不存在 → NOT_FOUND", async () => {
    store.findById = async () => null;
    const error = await call(
      ruleDataAdminRouter.preview,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("NOT_FOUND");
  });

  it("对象拉取失败 → STORAGE_UNAVAILABLE", async () => {
    globalThis.fetch = (async () => new Response("boom", { status: 500 })) as typeof fetch;
    const error = await call(
      ruleDataAdminRouter.preview,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("STORAGE_UNAVAILABLE");
  });
});

describe("downloadUrl（US-M4）", () => {
  it("成功：预签名 URL + DOWNLOAD 审计", async () => {
    const result = await call(
      ruleDataAdminRouter.downloadUrl,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    );
    expect(result.downloadUrl).toBe("https://signed.example.com/rule-data/x");
    expect(result.expiresAt).toBeTruthy();
    expect(mockRecordAudit).toHaveBeenCalledWith(
      "DOWNLOAD",
      "rule-file",
      "f-1",
      expect.stringContaining("rules.jsonl"),
    );
  });

  it("文件不存在 → NOT_FOUND", async () => {
    store.findById = async () => null;
    const error = await call(
      ruleDataAdminRouter.downloadUrl,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("NOT_FOUND");
  });
});

describe("remove（US-M5）", () => {
  it("成功：删对象 → 删行 → DELETE 审计（含原因）", async () => {
    let removedId: string | null = null;
    store.remove = async (id: string) => {
      removedId = id;
    };
    const result = await call(ruleDataAdminRouter.remove, { id: "f-1", reason: "违规内容" }, { context: ADMIN_CTX });
    expect(result).toBeUndefined();
    expect(removedId).toBe("f-1");
    expect(mockRecordAudit).toHaveBeenCalledWith(
      "DELETE",
      "rule-file",
      "f-1",
      expect.stringContaining("原因=违规内容"),
    );
  });

  it("对象删除失败 → STORAGE_UNAVAILABLE（保留行重试语义）", async () => {
    storage.deleteObject = async () => {
      throw new Error("s3 down");
    };
    let removed = false;
    store.remove = async () => {
      removed = true;
    };
    const error = await call(
      ruleDataAdminRouter.remove,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("STORAGE_UNAVAILABLE");
    expect(removed).toBe(false);
  });

  it("文件不存在 → NOT_FOUND", async () => {
    store.findById = async () => null;
    const error = await call(
      ruleDataAdminRouter.remove,
      { id: "f-1" },
      {
        context: ADMIN_CTX,
      },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("NOT_FOUND");
  });
});
