import { beforeEach, describe, expect, it, mock } from "bun:test";

const adminGetEmailGateway = mock(async () => ({ ok: true, data: { timezone: "UTC", routes: [] } }));
const adminSaveEmailGateway = mock(async () => ({ ok: true, data: { saved: true } }));
mock.module("@/actions/email-gateway-actions", () => ({ adminGetEmailGateway, adminSaveEmailGateway }));

const { hasPriorityConflict, persistGateway, sortDrafts, toDraft } = await import("./gateway-panel-state");

import type { ProviderRow } from "./email-management-view";
import type { EmailContent } from "./smtp-fields";

const providers = [
  { id: "p1", name: "Aliyun", host: "smtp.aliyun.com" },
  { id: "p2", name: "Tencent", host: "smtp.tencent.com" },
] as ProviderRow[];

const content = new Proxy({}, { get: (_target, key) => String(key) }) as EmailContent;

beforeEach(() => {
  adminSaveEmailGateway.mockReset();
  adminSaveEmailGateway.mockResolvedValue({ ok: true, data: { saved: true } });
});

describe("toDraft", () => {
  it("已接入账号取路由参数，未接入使用默认值", () => {
    const drafts = toDraft(providers, [
      { providerId: "p1", priority: 3, dailyLimit: 100, maxRetries: 1, sentToday: 9 },
    ]);
    expect(drafts[0]).toMatchObject({
      providerId: "p1",
      selected: true,
      priority: 3,
      dailyLimit: 100,
      maxRetries: 1,
      sentToday: 9,
    });
    expect(drafts[1]).toMatchObject({
      providerId: "p2",
      selected: false,
      priority: 2,
      dailyLimit: 300,
      maxRetries: 5,
    });
  });
});

describe("sortDrafts", () => {
  it("已接入按优先级在前，未接入在后", () => {
    const drafts = sortDrafts([
      { ...makeDraft("p2", false, 1), providerId: "p2" },
      { ...makeDraft("p1", true, 5), providerId: "p1" },
      { ...makeDraft("p3", true, 2), providerId: "p3" },
    ]);
    expect(drafts.map((draft) => draft.providerId)).toEqual(["p3", "p1", "p2"]);
  });
});

describe("hasPriorityConflict", () => {
  it("重复优先级返回 true", () => {
    expect(hasPriorityConflict([makeDraft("a", true, 1), makeDraft("b", true, 1)])).toBe(true);
    expect(hasPriorityConflict([makeDraft("a", true, 1), makeDraft("b", true, 2)])).toBe(false);
  });
});

describe("persistGateway", () => {
  it("成功返回 null 且只上送路由字段", async () => {
    const failure = await persistGateway("UTC", [makeDraft("p1", true, 1)], content);
    expect(failure).toBeNull();
    expect(adminSaveEmailGateway).toHaveBeenCalledWith({
      timezone: "UTC",
      routes: [{ providerId: "p1", priority: 1, dailyLimit: 300, maxRetries: 2 }],
    });
  });

  it("优先级冲突映射专用文案", async () => {
    adminSaveEmailGateway.mockResolvedValueOnce({
      ok: false,
      error: { code: "PRIORITY_CONFLICT", message: "dup" },
    });
    expect(await persistGateway("UTC", [makeDraft("p1", true, 1)], content)).toBe("gatewayPriorityConflict");
  });

  it("网络异常回落通用失败文案", async () => {
    adminSaveEmailGateway.mockRejectedValueOnce(new Error("boom"));
    expect(await persistGateway("UTC", [makeDraft("p1", true, 1)], content)).toBe("gatewaySaveFailed");
  });
});

/** 构造最小草稿。 */
function makeDraft(providerId: string, selected: boolean, priority: number) {
  return {
    providerId,
    providerName: providerId,
    providerHost: "smtp.example.com",
    selected,
    priority,
    dailyLimit: 300,
    maxRetries: 2,
    sentToday: 0,
  };
}
