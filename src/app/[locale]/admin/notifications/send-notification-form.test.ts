/**
 * 用户故事：
 * A10 后台发送通知表单的纯逻辑 —— 受众/级别守卫、受众与级别文案、
 * 可提交判定（标题/正文非空 + 所选受众已就位）。
 */
import { describe, expect, it, mock } from "bun:test";

import type { NotifContent, SendFormState } from "./send-notification-form";

// 纯逻辑文件仍会静态 import server action，先打桩避免加载服务端依赖
mock.module("@/actions/notifications", () => ({
  adminSendNotification: mock(async () => ({ ok: true })),
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mock(async () => ({ ok: true, data: [] })),
  adminListRoleOptions: mock(async () => ({ ok: true, data: [] })),
}));
mock.module("@/actions/users", () => ({
  adminListUsers: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
}));
mock.module("sonner", () => ({ toast: { success: mock(() => {}), error: mock(() => {}) } }));

const { audienceLabel, canSubmit, isAudienceKind, isLevel, levelLabel } = await import("./send-notification-form");

/** 字典桩：只填被测文案字段 */
const CONTENT = {
  audienceAll: "全体用户",
  audienceRole: "指定角色",
  audienceUser: "指定用户",
  levelInfo: "普通",
  levelWarning: "提醒",
  levelCritical: "重要",
} as unknown as NotifContent;

/** 表单桩（全体用户 + 普通级别） */
const BASE_FORM: SendFormState = {
  title: "系统维护",
  body: "本周六 02:00 起维护",
  kind: "all",
  role: "",
  userId: "",
  keyword: "",
  level: "info",
};

describe("send-notification-form 纯逻辑", () => {
  it("isAudienceKind / isLevel 只接受白名单值", () => {
    expect(["all", "role", "user"].every(isAudienceKind)).toBe(true);
    expect(isAudienceKind("group")).toBe(false);
    expect(["info", "warning", "critical"].every(isLevel)).toBe(true);
    expect(isLevel("debug")).toBe(false);
  });

  it("受众与级别文案映射", () => {
    expect(audienceLabel("all", CONTENT)).toBe("全体用户");
    expect(audienceLabel("role", CONTENT)).toBe("指定角色");
    expect(audienceLabel("user", CONTENT)).toBe("指定用户");
    expect(levelLabel("info", CONTENT)).toBe("普通");
    expect(levelLabel("warning", CONTENT)).toBe("提醒");
    expect(levelLabel("critical", CONTENT)).toBe("重要");
  });

  it("canSubmit：标题或正文为空时不可提交", () => {
    expect(canSubmit({ ...BASE_FORM, title: "   " })).toBe(false);
    expect(canSubmit({ ...BASE_FORM, body: "" })).toBe(false);
    expect(canSubmit(BASE_FORM)).toBe(true);
  });

  it("canSubmit：role/user 受众需选中目标后才可提交", () => {
    expect(canSubmit({ ...BASE_FORM, kind: "role" })).toBe(false);
    expect(canSubmit({ ...BASE_FORM, kind: "role", role: "teacher" })).toBe(true);
    expect(canSubmit({ ...BASE_FORM, kind: "user" })).toBe(false);
    expect(canSubmit({ ...BASE_FORM, kind: "user", userId: "u1" })).toBe(true);
  });
});
