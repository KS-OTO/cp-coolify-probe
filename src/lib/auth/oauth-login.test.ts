/**
 * resolveOAuthLoginDecision 判定状态机测试（契约 v2.2 §3.1，U1-01~22）。
 *
 * 行为契约：
 * - supports_roles=true：任一 denied 即拒（C12）、全无规则默认拒绝、allowed 映射、ROLE_NOT_FOUND/ROLE_DISABLED fail-closed
 * - supports_roles=false：default_local_role 兜底；缺失/非法 → OAUTH_PROVIDER_CONFIG_INVALID
 * - banned/DELETED → USER_DISABLED（P0-2）
 * - 唯一字段冲突（reject）→ ACCOUNT_CONFLICT；空 unique_fields 视为配置非法（P0-4 修订）
 * - 判定输出含写回字段（localRole/externalRole）
 * - 依赖注入查询异常 → fail-closed 拒绝
 */
import { describe, expect, it, mock } from "bun:test";

import {
  resolveOAuthLoginDecision,
  type OAuthLoginDecision,
  type OAuthProviderDecisionInput,
  type OAuthRuleDeps,
} from "./oauth-login";

/** 构造输入 */
function input(overrides: Partial<OAuthProviderDecisionInput> = {}): OAuthProviderDecisionInput {
  return {
    providerId: "casdoor",
    supportsRoles: true,
    defaultLocalRole: null,
    uniqueFields: ["email"],
    duplicatePolicy: "reject",
    profile: { email: "u@example.com", id: "sub-1", roles: ["role-app-normal-user"] },
    ...overrides,
  };
}

/** 默认依赖（全通过） */
function deps(overrides: Partial<OAuthRuleDeps> = {}): OAuthRuleDeps {
  return {
    findRule: async () => ({ access: "allowed", mappedRole: "normal-user" }),
    getRole: async () => ({ name: "normal-user", enabled: true }),
    findBoundUser: async () => null,
    findUserByUniqueField: async () => null,
    ...overrides,
  };
}

/** 便捷断言 */
async function decide(
  i: Partial<OAuthProviderDecisionInput>,
  d: Partial<OAuthRuleDeps> = {},
): Promise<OAuthLoginDecision> {
  return resolveOAuthLoginDecision(input(i), deps(d));
}

describe("U1-01~06 supports_roles=true 角色判定", () => {
  it("U1-01 外部角色有 allowed 规则 → 通过并携带写回字段", async () => {
    const out = await decide({}, { findRule: async () => ({ access: "allowed", mappedRole: "normal-user" }) });
    expect(out).toEqual({ allow: true, localRole: "normal-user", externalRole: "role-app-normal-user" });
  });

  it("U1-02 外部角色有 denied 规则 → OAUTH_ROLE_DENIED", async () => {
    const out = await decide({}, { findRule: async () => ({ access: "denied", mappedRole: "normal-user" }) });
    expect(out).toEqual({ allow: false, code: "OAUTH_ROLE_DENIED" });
  });

  it("U1-03 外部角色无规则 → OAUTH_ROLE_NOT_CONFIGURED（默认拒绝）", async () => {
    const out = await decide({}, { findRule: async () => null });
    expect(out).toEqual({ allow: false, code: "OAUTH_ROLE_NOT_CONFIGURED" });
  });

  it("U1-04 多角色含 denied + allowed（双向序）→ 均拒绝 OAUTH_ROLE_DENIED（C12 denied 优先）", async () => {
    const roles = ["a", "b"];
    // 序 1：a allowed、b denied
    const out1 = await decide(
      { profile: { email: "u@example.com", id: "sub-1", roles } },
      {
        findRule: async (_pid, r) =>
          r === "a"
            ? { access: "allowed", mappedRole: "normal-user" }
            : { access: "denied", mappedRole: "normal-user" },
      },
    );
    expect(out1).toEqual({ allow: false, code: "OAUTH_ROLE_DENIED" });
    // 序 2：a denied、b allowed
    const out2 = await decide(
      { profile: { email: "u@example.com", id: "sub-1", roles: ["b", "a"] } },
      {
        findRule: async (_pid, r) =>
          r === "b"
            ? { access: "allowed", mappedRole: "normal-user" }
            : { access: "denied", mappedRole: "normal-user" },
      },
    );
    expect(out2).toEqual({ allow: false, code: "OAUTH_ROLE_DENIED" });
  });

  it("U1-05 多角色全 allowed 取首个命中", async () => {
    const out = await decide(
      { profile: { email: "u@example.com", id: "sub-1", roles: ["a", "b"] } },
      { findRule: async (_pid, r) => (r === "b" ? { access: "allowed", mappedRole: "paid-user" } : null) },
    );
    expect(out).toEqual({ allow: true, localRole: "paid-user", externalRole: "b" });
  });

  it("U1-06 profile 无 roles claim → OAUTH_ROLE_NOT_CONFIGURED（保守）", async () => {
    const out = await decide({ profile: { email: "u@example.com", id: "sub-1", roles: null } });
    expect(out).toEqual({ allow: false, code: "OAUTH_ROLE_NOT_CONFIGURED" });
  });
});

describe("U1-07~08 supports_roles=false 默认角色", () => {
  it("U1-07 default_local_role 正常 → 通过", async () => {
    const out = await decide(
      { supportsRoles: false, defaultLocalRole: "normal-user" },
      { findRule: async () => null, getRole: async () => ({ name: "normal-user", enabled: true }) },
    );
    expect(out).toEqual({ allow: true, localRole: "normal-user", externalRole: null });
  });

  it("U1-08 default_local_role 缺失 → OAUTH_PROVIDER_CONFIG_INVALID", async () => {
    const out = await decide({ supportsRoles: false, defaultLocalRole: null });
    expect(out).toEqual({ allow: false, code: "OAUTH_PROVIDER_CONFIG_INVALID" });
  });

  it("U1-08b default_local_role 不在角色目录 → OAUTH_PROVIDER_CONFIG_INVALID", async () => {
    const out = await decide({ supportsRoles: false, defaultLocalRole: "ghost" }, { getRole: async () => null });
    expect(out).toEqual({ allow: false, code: "OAUTH_PROVIDER_CONFIG_INVALID" });
  });
});

describe("U1-09~10 本地角色 enabled/存在性", () => {
  it("U1-09 映射角色 enabled=false → ROLE_DISABLED", async () => {
    const out = await decide({}, { getRole: async () => ({ name: "normal-user", enabled: false }) });
    expect(out).toEqual({ allow: false, code: "ROLE_DISABLED" });
  });

  it("U1-10 映射角色不存在（规则引用被删角色）→ ROLE_NOT_FOUND（fail-closed）", async () => {
    const out = await decide({}, { getRole: async () => null });
    expect(out).toEqual({ allow: false, code: "ROLE_NOT_FOUND" });
  });
});

describe("U1-11~15 唯一字段冲突", () => {
  it("U1-11 email 冲突（其他用户）→ ACCOUNT_CONFLICT", async () => {
    const out = await decide({}, { findUserByUniqueField: async () => ({ id: "other", banned: false }) });
    expect(out).toEqual({ allow: false, code: "ACCOUNT_CONFLICT" });
  });

  it("U1-12 phone 已废弃（A-58）：仅含 phone → 跳过检查并告警（不因此拒绝）", async () => {
    const warn = mock(() => {});
    const original = console.warn;
    console.warn = warn as never;
    try {
      const out = await decide(
        {
          uniqueFields: ["phone"],
          supportsRoles: false,
          defaultLocalRole: "normal-user",
          profile: { email: "u@example.com", id: "sub-1", roles: [] },
        },
        {
          findRule: async () => null,
          getRole: async () => ({ name: "normal-user", enabled: true }),
          findUserByUniqueField: async () => ({ id: "other", banned: false }),
        },
      );
      expect(out).toEqual({ allow: true, localRole: "normal-user", externalRole: null });
      expect(warn).toHaveBeenCalled();
    } finally {
      console.warn = original;
    }
  });

  it("U1-12b phone+email 混合：email 冲突仍 ACCOUNT_CONFLICT（phone 跳过）", async () => {
    const out = await decide(
      {
        uniqueFields: ["phone", "email"],
        supportsRoles: false,
        defaultLocalRole: "normal-user",
        profile: { email: "u@example.com", id: "sub-1", roles: [] },
      },
      {
        findRule: async () => null,
        getRole: async () => ({ name: "normal-user", enabled: true }),
        findUserByUniqueField: async () => ({ id: "other", banned: false }),
      },
    );
    expect(out).toEqual({ allow: false, code: "ACCOUNT_CONFLICT" });
  });

  it("U1-13 id/sub 冲突（其他 provider 绑定同 sub）→ ACCOUNT_CONFLICT", async () => {
    const out = await decide(
      { uniqueFields: ["id"] },
      { findUserByUniqueField: async () => ({ id: "other", banned: false }) },
    );
    expect(out).toEqual({ allow: false, code: "ACCOUNT_CONFLICT" });
  });

  it("U1-14 同一用户二次登录（本 provider 已绑定）不触发冲突", async () => {
    const out = await decide(
      {},
      {
        findBoundUser: async () => ({ id: "me", banned: false }),
        findUserByUniqueField: async () => ({ id: "me", banned: false }),
      },
    );
    expect(out.allow).toBe(true);
  });

  it("U1-15 unique_fields 空数组 → OAUTH_PROVIDER_CONFIG_INVALID（隐式关联已关，无合并路径）", async () => {
    const out = await decide({ uniqueFields: [] });
    expect(out).toEqual({ allow: false, code: "OAUTH_PROVIDER_CONFIG_INVALID" });
  });
});

describe("U1-16 banned/DELETED", () => {
  it("U1-16a 已绑定用户 banned → USER_DISABLED", async () => {
    const out = await decide({}, { findBoundUser: async () => ({ id: "me", banned: true }) });
    expect(out).toEqual({ allow: false, code: "USER_DISABLED" });
  });

  it("U1-16b 唯一字段命中 DELETED 用户 → USER_DISABLED（不报 ACCOUNT_CONFLICT，防复活）", async () => {
    const out = await decide({}, { findUserByUniqueField: async () => ({ id: "ghost", banned: true }) });
    expect(out).toEqual({ allow: false, code: "USER_DISABLED" });
  });
});

describe("U1-17~22 输出与异常", () => {
  it("U1-17 通过时输出写回字段（externalRole/externalRoleProvider 派生）", async () => {
    const out = await decide({});
    expect(out).toMatchObject({ allow: true, localRole: "normal-user", externalRole: "role-app-normal-user" });
  });

  it("U1-18 规则查询 DB 异常 → fail-closed 拒绝（OAUTH_ROLE_NOT_CONFIGURED 语义内）", async () => {
    const out = await decide(
      {},
      {
        findRule: async () => {
          throw new Error("db down");
        },
      },
    );
    expect(out.allow).toBe(false);
  });

  it("U1-19 用户定位查询 DB 异常 → fail-closed 拒绝", async () => {
    const out = await decide(
      {},
      {
        findUserByUniqueField: async () => {
          throw new Error("db down");
        },
      },
    );
    expect(out.allow).toBe(false);
  });

  it("U1-20 输出对象无值为 undefined 的键（防 spread 覆盖 provider 原始值）", async () => {
    const out = await decide({});
    const json = JSON.parse(JSON.stringify(out));
    expect(json).toEqual(out);
  });

  it("U1-22 二次登录（已绑定 + 规则变更）判定输出新角色（写回路径输入）", async () => {
    const out = await decide(
      {},
      {
        findBoundUser: async () => ({ id: "me", banned: false }),
        findRule: async () => ({ access: "allowed", mappedRole: "paid-user" }),
        findUserByUniqueField: async () => ({ id: "me", banned: false }),
      },
    );
    expect(out).toEqual({ allow: true, localRole: "paid-user", externalRole: "role-app-normal-user" });
  });
});
