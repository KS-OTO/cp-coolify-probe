import { withE2ESql } from "./e2e-db";
/**
 * 邮件 E2E 基座（W8 · A-09 / Q-03）。
 *
 * 链路（与生产一致，零 mock）：
 * 1. CI/本地注入 `EMAIL_CREDENTIALS_KEY`（32B base64）——没有它 outbox 写入在
 *    better-auth 后台任务中抛错被吞（04-qa §4.1），邮件从未真正入队；
 * 2. `seedEmailProviderForE2E()` 把 email_providers 指向 Mailpit SMTP sink
 *   （port 2525 满足 `email_providers_port_allowed` CHECK）；
 * 3. 业务端点触发 → `auth_email_events` 出现密文行 → `waitForAuthEmailEvent`
 *    解密断言收件人与模板变量（真实入队证据）；
 * 4. `consumeAuthEmailEvent(eventId)` 经子进程 `email-worker-once.ts` 单次消费
 *    队列（复用生产 `processNextAuthEmailEvent`，非自造发送逻辑）；
 * 5. 投递断言以 Mailpit HTTP API（8025）收件为准（Main 2026-10-30 契约）。
 *
 * @remarks 密文格式镜像 `src/lib/email/crypto.ts`（v2 AAD）——上游格式变化会在此
 * 红掉，这是有意的耦合信号。`email_changed` 场景无生产者
 * （changeEmail 未配置 sendUpdatedEmail 钩子）# A-09 pending W1 hook——不 seed 启用。
 */
import { E2E_RUN_ID, checkE2EDatabasePolicy, withTimeout } from "./e2e-env";
import {
  type GatewayRouteSnapshot,
  restoreGatewayRoutes,
  snapshotAndSeedGatewayRoute,
} from "./email-gateway-fixture";
import { emailProviderPasswordContext, encryptEmailPayload } from "./email-harness-crypto";
import { E2E_EMAIL_SCENARIOS } from "./email-harness-types";
import { runEmailWorkerOnce } from "./email-worker-runner";

export { runEmailWorkerOnce };
export {
  encryptEmailPayload,
  decryptEmailPayload,
  emailProviderPasswordContext,
  authEmailRecipientContext,
  authEmailVariablesContext,
} from "./email-harness-crypto";
export * from "./email-harness-events";
export { E2E_EMAIL_SCENARIOS, type AuthEmailScenario } from "./email-harness-types";

/** Mailpit HTTP API 基址（v1 messages / message 端点） */
const MAILPIT_API = process.env.E2E_MAILPIT_API ?? "http://127.0.0.1:8025";
/** Mailpit SMTP sink（1025 → CI 映射 2525，满足 provider CHECK 约束） */
const SMTP_HOST = process.env.E2E_SMTP_HOST ?? "127.0.0.1";
const SMTP_PORT = Number(process.env.E2E_SMTP_PORT ?? "2525");

/** 就绪判定结果 */
export interface EmailE2EReady {
  /** 配置齐备（key 有效 + 数据库白名单）；false → 显式 skip */
  configured: boolean;
  /** Mailpit API 可达；configured && !reachable && 硬模式（isE2EHardMode）→ 用例红（环境故障不许静默） */
  reachable: boolean;
  reasons: string[];
}

/** 32B base64 密钥校验（test-setup 占位串已在 e2e-env 替换逻辑处理） */
function emailKeyValid(): boolean {
  const raw = process.env.EMAIL_CREDENTIALS_KEY;
  if (!raw) return false;
  try {
    return Buffer.from(raw, "base64").length === 32;
  } catch {
    return false;
  }
}

/** Mailpit 可达性探针（GET /api/v1/messages?limit=1）。 */
async function probeMailpit(): Promise<boolean> {
  try {
    const res = await withTimeout(Bun.fetch(`${MAILPIT_API}/api/v1/messages?limit=1`), 3_000);
    if (!res.ok) return false;
    const json = (await res.json()) as { messages?: unknown };
    return Array.isArray(json.messages);
  } catch {
    return false;
  }
}

/**
 * 邮件 E2E 就绪判定（spec 据此 skip / 红 / 跑）。
 *
 * 硬模式契约（A-09 验收「删 key → 邮件用例必须红」）：E2E_REQUIRE_SERVER=1（CI job 注入）
 * 时 configured=false → 用例必须红——集成 job 已注入 key，缺 key = 配置被删 = 验收信号；
 * 软模式（本地）→ 显式 skip。
 */
export async function emailE2EReady(): Promise<EmailE2EReady> {
  const reasons: string[] = [];
  const db = checkE2EDatabasePolicy();
  if (!db.ok) reasons.push(db.reason);
  if (!emailKeyValid()) reasons.push("EMAIL_CREDENTIALS_KEY 缺失/非法（32B base64 要求）");
  const configured = db.ok && emailKeyValid();
  if (!configured) return { configured: false, reachable: false, reasons };
  const reachable = await probeMailpit();
  if (!reachable) reasons.push(`Mailpit API 不可达：${MAILPIT_API}`);
  return { configured: true, reachable, reasons };
}

export type { GatewayRouteSnapshot } from "./email-gateway-fixture";

/** seed 状态（afterAll 还原用） */
export interface EmailFixtureSeedState {
  providerId: string;
  priorEnabledProviderId: string | null;
  priorScenarioEnabled: Record<string, boolean>;
  priorGatewayRoutes: GatewayRouteSnapshot[];
}

/** E2E Mailpit provider 行 id（runId 命名空间） */
export function e2eMailpitProviderId(): string {
  return `e2e-${E2E_RUN_ID}-mailpit`;
}

/**
 * 幂等 seed：Mailpit provider（禁用其余）+ 8 个认证场景启用。
 *
 * @returns 还原所需状态（shared 本地库跑完后必须 restore）
 */
export async function seedEmailProviderForE2E(): Promise<EmailFixtureSeedState> {
  const providerId = e2eMailpitProviderId();
  const passwordEncrypted = await encryptEmailPayload(
    "mailpit",
    emailProviderPasswordContext(providerId),
  );
  const priorEnabledProviderId = await withE2ESql(async (sql) => {
    const rows =
      await sql`select id from email_providers where enabled = true and id <> ${providerId}`;
    const prior = rows[0]?.id ? String(rows[0].id) : null;
    if (prior) await sql`update email_providers set enabled = false where id = ${prior}`;
    await sql`
      insert into email_providers
        (id, source_id, name, host, port, secure, username, password_encrypted,
         from_address, from_name, reply_to, enabled, created_at, updated_at)
      values
        (${providerId}, 'better_auth', ${`E2E Mailpit ${E2E_RUN_ID}`}, ${SMTP_HOST}, ${SMTP_PORT},
         false, 'e2e', ${passwordEncrypted}, 'e2e@mailpit.test', 'E2E Mailpit', null, true,
         now(), now())
      on conflict (id) do update set
        host = excluded.host, port = excluded.port, password_encrypted = excluded.password_encrypted,
        enabled = true, updated_at = now()
    `;
    return prior;
  });
  const priorScenarioEnabled = await withE2ESql(async (sql) => {
    const prior: Record<string, boolean> = {};
    for (const key of E2E_EMAIL_SCENARIOS) {
      const rows = await sql`select enabled from email_scenarios where scenario_key = ${key}`;
      if (!rows[0]) throw new Error(`email_scenarios 缺失场景 ${key}（迁移 0015 未应用？）`);
      prior[key] = Boolean(rows[0].enabled);
      await sql`update email_scenarios set enabled = true, updated_at = now() where scenario_key = ${key}`;
    }
    return prior;
  });
  const priorGatewayRoutes = await snapshotAndSeedGatewayRoute(providerId);
  return { providerId, priorEnabledProviderId, priorScenarioEnabled, priorGatewayRoutes };
}

/** afterAll 还原（共享本地库卫生；CI 一次性库无副作用） */
export async function restoreEmailProviderAfterE2E(state: EmailFixtureSeedState): Promise<void> {
  await withE2ESql(async (sql) => {
    await sql`update email_providers set enabled = false where id = ${state.providerId}`;
    if (state.priorEnabledProviderId) {
      await sql`update email_providers set enabled = true where id = ${state.priorEnabledProviderId}`;
    }
    for (const [key, enabled] of Object.entries(state.priorScenarioEnabled)) {
      await sql`update email_scenarios set enabled = ${enabled}, updated_at = now() where scenario_key = ${key}`;
    }
  });
  await restoreGatewayRoutes(state.priorGatewayRoutes);
}
