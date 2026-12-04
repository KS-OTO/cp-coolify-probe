/**
 * delete-user UI 插件装配测试（src/lib/auth/delete-user-plugin.ts）：
 * - 注册官方 DeleteUser 插件 id 与 DangerZone 安全卡片；
 * - 默认与服务端 `sendDeleteAccountVerification` 同口径（先发验证邮件）；
 * - 调用方可显式覆盖（关闭邮件验证 → 本地即时删除）。
 */
import { describe, it, expect } from "bun:test";

import { deleteUserPlugin } from "./delete-user-plugin";

describe("deleteUserPlugin（删除账号 UI 插件）", () => {
  it("注册官方插件 id 与 DangerZone 安全卡片", () => {
    const plugin = deleteUserPlugin();
    expect(plugin.id).toBe("deleteUser");
    expect(plugin.securityCards).toHaveLength(1);
    expect(plugin.localization.deleteAccount).toBeTruthy();
  });

  it("默认不再自行开启邮件确认（A-34：由调用方注入服务端真值）", () => {
    expect(deleteUserPlugin().sendDeleteAccountVerification).toBe(false);
  });

  it("服务端能力为真时按注入值渲染邮件确认流程", () => {
    expect(deleteUserPlugin({ sendDeleteAccountVerification: true }).sendDeleteAccountVerification).toBe(true);
  });

  it("允许调用方覆盖验证邮件行为", () => {
    expect(deleteUserPlugin({ sendDeleteAccountVerification: false }).sendDeleteAccountVerification).toBe(false);
  });
});
