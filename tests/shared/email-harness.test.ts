/**
 * tests/shared/email-harness 纯逻辑单测（Main 2026-10-30 契约格式自证；
 * 无网络/DB——仅密文格式与上下文键函数）。
 */
import { describe, it, expect } from "bun:test";

import {
  authEmailRecipientContext,
  authEmailVariablesContext,
  decryptEmailPayload,
  emailProviderPasswordContext,
  encryptEmailPayload,
  e2eMailpitProviderId,
} from "./email-harness";

describe("A-09 密文格式与上下文键（镜像 src/lib/email/crypto.ts v2 AAD）", () => {
  it("provider 口令上下文键格式 email-provider:<id>:password", () => {
    expect(emailProviderPasswordContext("p-123")).toBe("email-provider:p-123:password");
  });

  it("事件收件人/变量上下文键格式 auth-email-event:<id>:<field>", () => {
    expect(authEmailRecipientContext("e-1")).toBe("auth-email-event:e-1:recipient");
    expect(authEmailVariablesContext("e-1")).toBe("auth-email-event:e-1:variables");
  });

  it("provider id 走 runId 命名空间", () => {
    expect(e2eMailpitProviderId()).toMatch(/^e2e-[a-z0-9-]+-mailpit$/);
    expect(e2eMailpitProviderId().startsWith("e2e-")).toBe(true);
  });

  it("AES-256-GCM v2：加密→解密往返一致", async () => {
    const cipher = await encryptEmailPayload("user@example.test", "ctx-a");
    expect(cipher.startsWith("v2.")).toBe(true);
    expect(await decryptEmailPayload(cipher, "ctx-a")).toBe("user@example.test");
  });

  it("AAD 绑定：错上下文解密必拒（记录/字段绑定语义）", async () => {
    const cipher = await encryptEmailPayload("secret", "ctx-a");
    expect(await decryptEmailPayload(cipher, "ctx-b").catch(() => null)).toBeNull();
  });

  it("IV 随机性：同明文两次密文不同", async () => {
    const a = await encryptEmailPayload("same", "ctx");
    const b = await encryptEmailPayload("same", "ctx");
    expect(a).not.toBe(b);
    expect(await decryptEmailPayload(a, "ctx")).toBe(await decryptEmailPayload(b, "ctx"));
  });
});
