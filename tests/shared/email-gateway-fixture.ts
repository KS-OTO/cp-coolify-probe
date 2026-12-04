import { withE2ESql } from "./e2e-db";

/** 网关路由快照（afterAll 还原用） */
export interface GatewayRouteSnapshot {
  id: string;
  providerId: string;
  priority: number;
  dailyLimit: number;
  maxRetries: number;
}

/**
 * 快照现有网关路由，并把默认网关收敛为「仅 Mailpit 一条路由」。
 *
 * @param providerId - E2E provider 行 id
 * @returns 还原所需的路由快照
 * @remarks 网关路由是唯一投递事实源：只写 enabled 不会再触发发送。
 */
export async function snapshotAndSeedGatewayRoute(
  providerId: string,
): Promise<GatewayRouteSnapshot[]> {
  return withE2ESql(async (sql) => {
    const rows = await sql`
      select id, provider_id, priority, daily_limit, max_retries
      from email_gateway_routes where gateway_id = 'default'
    `;
    const prior: GatewayRouteSnapshot[] = rows.map((row) => ({
      id: String(row.id),
      providerId: String(row.provider_id),
      priority: Number(row.priority),
      dailyLimit: Number(row.daily_limit),
      maxRetries: Number(row.max_retries),
    }));
    await sql`insert into email_gateways (id, timezone) values ('default', 'UTC') on conflict (id) do nothing`;
    await sql`delete from email_gateway_routes where gateway_id = 'default'`;
    await sql`
      insert into email_gateway_routes
        (id, gateway_id, provider_id, priority, daily_limit, max_retries, created_at, updated_at)
      values
        (${`${providerId}-route`}, 'default', ${providerId}, 1, 100000, 2, now(), now())
    `;
    return prior;
  });
}

/**
 * 还原网关路由快照（共享本地库卫生；CI 一次性库无副作用）。
 *
 * @param routes - `snapshotAndSeedGatewayRoute` 返回的快照
 */
export async function restoreGatewayRoutes(routes: readonly GatewayRouteSnapshot[]): Promise<void> {
  await withE2ESql(async (sql) => {
    await sql`delete from email_gateway_routes where gateway_id = 'default'`;
    for (const route of routes) {
      await sql`
        insert into email_gateway_routes
          (id, gateway_id, provider_id, priority, daily_limit, max_retries)
        values
          (${route.id}, 'default', ${route.providerId}, ${route.priority}, ${route.dailyLimit}, ${route.maxRetries})
      `;
    }
  });
}
