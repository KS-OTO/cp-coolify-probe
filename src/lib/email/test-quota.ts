import "server-only";

/** 管理员测试邮件的额度占位句柄（未接入网关时为 no-op） */
export interface TestQuotaHandle {
  confirm(): Promise<void>;
  release(): Promise<void>;
}

const NOOP_QUOTA: TestQuotaHandle = {
  confirm: async () => {},
  release: async () => {},
};

/**
 * 为测试邮件占用该 SMTP 账号的当日额度。
 *
 * @param providerId - 目标 SMTP 账号
 * @returns 额度句柄；当日额度已耗尽返回 null
 */
export async function reserveTestQuota(providerId: string): Promise<TestQuotaHandle | null> {
  const [
    { getGatewayRouteForProvider },
    { confirmGatewayQuota, releaseGatewayQuota, reserveGatewayQuota },
    { formatGatewayUsageDate },
  ] = await Promise.all([
    import("@/data/email-gateway"),
    import("@/data/email-gateway-usage"),
    import("@/lib/email/gateway-time"),
  ]);
  const route = await getGatewayRouteForProvider(providerId);
  if (!route) return NOOP_QUOTA;
  const reservationId = await reserveGatewayQuota({
    gatewayId: route.gatewayId,
    providerId: route.providerId,
    usageDate: formatGatewayUsageDate(new Date(), route.timezone),
    dailyLimit: route.dailyLimit,
  });
  if (!reservationId) return null;
  return {
    confirm: () => confirmGatewayQuota(reservationId),
    release: () => releaseGatewayQuota(reservationId),
  };
}
