/**
 * 订阅取消适配器（billing worker 调用）。
 *
 * 原则：只有能证明取消成功的供应商才返回 `succeeded`；应用商店订阅由用户在
 * 商店取消（服务端无取消 API）→ `manual_review`；配置缺失/永久 4xx 同样转人工，
 * 避免无意义重试。
 */
import "server-only";

/** 供应商取消结果 */
export type CancelProviderOutcome =
  | { status: "succeeded" }
  | { status: "manual_review"; reason: string }
  | { status: "retry"; error: string };

/** 取消目标 */
export interface CancelProviderInput {
  /** 供应商（`stripe` / `apple` / `google` / 其他） */
  provider: string;
  /** 供应商订阅 ID */
  providerSubscriptionId: string;
}

/** Stripe 取消端点（DELETE 立即取消） */
const STRIPE_SUBSCRIPTIONS_URL = "https://api.stripe.com/v1/subscriptions";

/**
 * 取消 Stripe 订阅。
 *
 * @param subscriptionId - `sub_...`
 * @returns 适配器结果
 */
async function cancelStripe(subscriptionId: string): Promise<CancelProviderOutcome> {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return { status: "manual_review", reason: "STRIPE_SECRET_KEY 未配置" };
  let response: Response;
  try {
    response = await fetch(`${STRIPE_SUBSCRIPTIONS_URL}/${encodeURIComponent(subscriptionId)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : "stripe network error",
    };
  }
  // 404 = 已不存在，取消目标已达成（幂等）
  if (response.ok || response.status === 404) return { status: "succeeded" };
  const detail = await response.text().catch(() => "");
  if (response.status === 429 || response.status >= 500) {
    return { status: "retry", error: `stripe ${response.status} ${detail.slice(0, 200)}` };
  }
  return {
    status: "manual_review",
    reason: `stripe ${response.status} ${detail.slice(0, 200)}`,
  };
}

/**
 * 取消供应商订阅。
 *
 * @param input - provider + providerSubscriptionId
 * @returns 适配器结果
 */
export async function cancelProviderSubscription(
  input: CancelProviderInput,
): Promise<CancelProviderOutcome> {
  switch (input.provider) {
    case "stripe":
      return cancelStripe(input.providerSubscriptionId);
    case "apple":
    case "google":
    case "iap":
    case "play":
      return {
        status: "manual_review",
        reason: "应用商店订阅需用户在商店侧取消（服务端无取消 API）",
      };
    default:
      return { status: "manual_review", reason: `未知支付供应商：${input.provider}` };
  }
}
