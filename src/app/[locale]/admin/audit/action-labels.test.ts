/**
 * 审计动作标签解析测试（P2-16）。
 *
 * 用户故事：管理员在操作日志列表/筛选下拉里看到「用户 · 更新」这类可读动作，
 * 陌生或历史动作（`legacy.unknown`、未登记的新动作、非规范串）必须回退原始串，
 * 不能吞掉审计信息。
 */
import { describe, expect, it } from "bun:test";

import { createAuditActionLabeler, resolveAuditActionLabel, type AuditActionLabels } from "./action-labels";

const labels: AuditActionLabels = {
  resource: {
    user: "用户",
    banner: "Banner",
    policy: "策略",
    "rule-data": "规则数据",
    legacy: "历史记录",
  },
  verb: {
    update: "更新",
    delete: "删除",
    "force-logout": "强制下线",
    upload: "上传",
    unknown: "未知动作",
  },
};

describe("resolveAuditActionLabel（P2-16 动作标签）", () => {
  it("资源 + 动词拼接为「资源 · 动词」", () => {
    expect(resolveAuditActionLabel("user.update", labels)).toBe("用户 · 更新");
    expect(resolveAuditActionLabel("policy.delete", labels)).toBe("策略 · 删除");
    expect(resolveAuditActionLabel("rule-data.upload", labels)).toBe("规则数据 · 上传");
  });

  it("动词含连字符时整体匹配", () => {
    expect(resolveAuditActionLabel("user.force-logout", labels)).toBe("用户 · 强制下线");
  });

  it("资源复数回退为单数词条", () => {
    expect(resolveAuditActionLabel("users.delete", labels)).toBe("用户 · 删除");
  });

  it("未知资源/动词回退原始动作串", () => {
    expect(resolveAuditActionLabel("widget.spin", labels)).toBe("widget.spin");
    expect(resolveAuditActionLabel("user.spin", labels)).toBe("user.spin");
    expect(resolveAuditActionLabel("legacy.unknown", { resource: {}, verb: {} })).toBe("legacy.unknown");
  });

  it("非规范串与非点号串原样返回", () => {
    expect(resolveAuditActionLabel("", labels)).toBe("");
    expect(resolveAuditActionLabel("login", labels)).toBe("login");
    expect(resolveAuditActionLabel(".update", labels)).toBe(".update");
    expect(resolveAuditActionLabel("user.", labels)).toBe("user.");
  });

  it("词表缺失或分组非对象时仍然安全", () => {
    expect(resolveAuditActionLabel("user.update", { resource: undefined, verb: null })).toBe("user.update");
    expect(resolveAuditActionLabel("user.update", { resource: {}, verb: { update: "  " } })).toBe("user.update");
  });

  it("createAuditActionLabeler 绑定词表", () => {
    const label = createAuditActionLabeler(labels);
    expect(label("banner.update")).toBe("Banner · 更新");
    expect(label("unknown.nothing")).toBe("unknown.nothing");
  });
});
