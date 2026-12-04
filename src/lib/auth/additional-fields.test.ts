import { describe, expect, it } from "bun:test";

import { buildAdditionalFields } from "./additional-fields";

describe("buildAdditionalFields（契约 §5.2 用户附加字段）", () => {
  it("返回 role/bio/timezone/locale + v2.2.5 OAuth 快照字段 + A-37 改密标记", () => {
    const fields = buildAdditionalFields();
    expect(Object.keys(fields).toSorted()).toEqual([
      "bio",
      "externalRole",
      "externalRoleProvider",
      "locale",
      "mustChangePassword",
      "oauthRoles",
      "role",
      "timezone",
    ]);
  });

  it("服务端专写字段 input:false（OAuth 快照 + mustChangePassword；role/bio/timezone/locale 用户可编辑）", () => {
    const fields = buildAdditionalFields();
    for (const key of ["externalRole", "externalRoleProvider", "mustChangePassword"]) {
      expect(fields[key as keyof typeof fields].input, key).toBe(false);
    }
    // role 仍为服务端专写
    expect(fields.role.input).toBe(false);
  });

  it("oauthRoles 必须 input:true 才能穿过 provider-profile 解析，由验签钩子防伪", () => {
    // better-auth 1.7.14 parseAdditionalUserInputFromProviderProfile 丢弃 input:false，
    // input:false 会让新用户 OAuth 准入判定整体失效（永不执行）。
    expect(buildAdditionalFields().oauthRoles.input).toBe(true);
  });

  it("mustChangePassword 为 boolean 且非必填（A-37 会话投影源）", () => {
    const field = buildAdditionalFields().mustChangePassword;
    expect(field.type).toBe("boolean");
    expect(field.required).toBe(false);
  });

  it("role 默认 normal-user（v2.2 角色目录化）", () => {
    expect(buildAdditionalFields().role.defaultValue).toBe("normal-user");
  });
});
