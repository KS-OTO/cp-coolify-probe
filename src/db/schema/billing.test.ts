/**
 * 计费域 schema 单测：表名、外键目标、唯一索引与权益投影主键。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { entitlementProjection, paymentEvents, subscriptionCancelJobs, subscriptions } from "@/db/schema/billing";

describe("billing schema", () => {
  it("subscription 外键指向 users.id，且有供应商订阅唯一索引", () => {
    const config = getTableConfig(subscriptions);
    expect(config.name).toBe("subscription");
    const fk = config.foreignKeys[0]?.reference();
    expect(fk?.foreignColumns.map((column) => column.name)).toEqual(["id"]);
    expect(config.indexes.map((index) => index.config.name)).toContain("subscription_provider_subscription_uidx");
  });

  it("payment_event 的 (provider, provider_event_id) 唯一", () => {
    const config = getTableConfig(paymentEvents);
    const unique = config.indexes.find((index) => index.config.name === "payment_event_provider_event_uidx");
    expect(unique?.config.unique).toBe(true);
  });

  it("entitlement_projection 以 user_id 为主键", () => {
    const config = getTableConfig(entitlementProjection);
    expect(config.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(["user_id"]);
  });

  it("subscription_cancel_job 外键级联且同一订阅仅一个未完成任务", () => {
    const config = getTableConfig(subscriptionCancelJobs);
    expect(config.name).toBe("subscription_cancel_job");
    expect(config.foreignKeys[0]?.onDelete).toBe("cascade");
    const unique = config.indexes.find((index) => index.config.name === "subscription_cancel_job_subscription_uidx");
    expect(unique?.config.unique).toBe(true);
  });
});
