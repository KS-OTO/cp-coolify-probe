/**
 * 订阅取消适配器单测：Stripe 幂等取消、重试/人工判定、商店订阅转人工。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

import { cancelProviderSubscription } from "./cancel-subscription";

const originalEnv = { ...process.env };
const fetchMock = mock(async () => new Response("{}", { status: 200 }));
globalThis.fetch = fetchMock as unknown as typeof fetch;

afterEach(() => {
  process.env = { ...originalEnv };
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
});

describe("cancelProviderSubscription", () => {
  it("Stripe 200/404 → succeeded", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
    await expect(cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" })).resolves.toEqual({
      status: "succeeded",
    });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    await expect(cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" })).resolves.toEqual({
      status: "succeeded",
    });
  });

  it("Stripe 5xx/429 → retry；4xx → manual_review", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
    fetchMock.mockResolvedValueOnce(new Response("busy", { status: 503 }));
    await expect(
      cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" }),
    ).resolves.toMatchObject({ status: "retry" });
    fetchMock.mockResolvedValueOnce(new Response("bad", { status: 400 }));
    await expect(
      cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" }),
    ).resolves.toMatchObject({ status: "manual_review" });
  });

  it("Stripe 4xx 且响应体读取失败 → manual_review（不抛错）", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => {
        throw new Error("body stream");
      },
    } as unknown as Response);
    await expect(
      cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" }),
    ).resolves.toMatchObject({ status: "manual_review" });
  });

  it("Stripe 未配置密钥 → manual_review（不无限重试）", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    await expect(
      cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" }),
    ).resolves.toMatchObject({ status: "manual_review" });
  });

  it("Stripe 网络异常 → retry", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(cancelProviderSubscription({ provider: "stripe", providerSubscriptionId: "sub_1" })).resolves.toEqual({
      status: "retry",
      error: "network down",
    });
  });

  it("Apple/Google/未知供应商 → manual_review", async () => {
    for (const provider of ["apple", "google", "iap", "play", "unknown"]) {
      await expect(cancelProviderSubscription({ provider, providerSubscriptionId: "x" })).resolves.toMatchObject({
        status: "manual_review",
      });
    }
  });
});
