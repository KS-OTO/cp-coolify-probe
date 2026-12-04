/**
 * Auth Provider 拆分部件单测：bio 字段校验。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("@/actions/uploads", () => ({
  uploadAvatarAction: async () => ({ ok: true, data: { url: "https://cdn.test/a.webp" } }),
  deleteAvatarAction: async () => ({ ok: true, data: null }),
}));

import { buildProfileAdditionalFields } from "./auth-data-provider-parts";

describe("buildProfileAdditionalFields", () => {
  it("≤500 字符通过，超长抛字典文案", () => {
    const [field] = buildProfileAdditionalFields({
      "profile.bioLabel": "简介",
      "profile.bioTooLong": "最多 {{max}} 字",
    });
    expect(field?.label).toBe("简介");
    const validate = field?.validate as (value: unknown) => void;
    expect(() => validate("x".repeat(500))).not.toThrow();
    expect(() => validate("x".repeat(501))).toThrow("最多 500 字");
    expect(() => validate(undefined)).not.toThrow();
  });
});
