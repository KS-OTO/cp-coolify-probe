/**
 * oauth-user-fields 单测：`oauthRoles` 改 `input:true` 后的写保护。
 *
 * 背景：better-auth 1.7.14 的 provider-profile 解析会丢弃 `input:false` 字段，
 * 为让新用户准入判定拿到签名载荷必须放开 input；因此所有写入路径都要
 * 校验 HMAC，伪造值不得落库（users.oauth_roles 为 NOT NULL 列）。
 */
import { describe, expect, it } from "bun:test";

import { isSignedOAuthPayload, oauthUserUpdateBefore } from "./oauth-user-fields";

describe("isSignedOAuthPayload", () => {
  it("仅非空字符串视为载荷形状", () => {
    expect(isSignedOAuthPayload("v1.abc.def")).toBe(true);
    expect(isSignedOAuthPayload("")).toBe(false);
    expect(isSignedOAuthPayload(null)).toBe(false);
    expect(isSignedOAuthPayload({ token: "x" })).toBe(false);
  });
});

describe("oauthUserUpdateBefore", () => {
  it("伪造载荷被移除，其余字段保留", async () => {
    const data = { name: "N", oauthRoles: "v1.fake.sig" };
    const out = await oauthUserUpdateBefore(data, null);
    expect("oauthRoles" in out).toBe(false);
    expect(out.name).toBe("N");
  });

  it("非字符串载荷被移除", async () => {
    const data: Record<string, unknown> = { oauthRoles: 42 };
    const out = await oauthUserUpdateBefore(data, null);
    expect("oauthRoles" in out).toBe(false);
  });

  it("无该字段时原样返回（不误删其他更新）", async () => {
    const data = { name: "N" };
    const out = await oauthUserUpdateBefore(data, null);
    expect(out).toEqual({ name: "N" });
  });

  it("合法签名载荷保留（由 oauth-signer 验签）", async () => {
    const { signOAuthRoles } = await import("./oauth-signer");
    const token = await signOAuthRoles("casdoor", ["normal-user"]);
    const out = await oauthUserUpdateBefore({ oauthRoles: token }, null);
    expect(out.oauthRoles).toBe(token);
  });
});
