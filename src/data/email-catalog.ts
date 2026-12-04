/**
 * 邮件目录 DAL：管理源、场景与模板。
 *
 * 从 `email.ts` 拆出以控制单文件行数；对外仍经 `@/data/email` 重导出。
 */
import "server-only";
import { and, eq, ne } from "drizzle-orm";

import { db } from "@/db";
import { emailManagementSources, emailScenarios, emailTemplates } from "@/db/schema/email";
import type { EmailManagementSource, EmailScenarioKey } from "@/lib/email/domain";

export async function listEmailManagementSources() {
  return db.select().from(emailManagementSources).orderBy(emailManagementSources.id);
}

/** 切换管理源；未实现的 Casdoor 必须明确拒绝。 */
export async function setActiveEmailManagementSource(source: EmailManagementSource) {
  const [target] = await db
    .select()
    .from(emailManagementSources)
    .where(eq(emailManagementSources.id, source))
    .limit(1);
  if (!target?.implemented) throw new Error("SOURCE_NOT_AVAILABLE");
  return db.transaction(async (tx) => {
    await tx
      .update(emailManagementSources)
      .set({ enabled: false, updatedAt: new Date() })
      .where(and(eq(emailManagementSources.enabled, true), ne(emailManagementSources.id, source)));
    const [row] = await tx
      .update(emailManagementSources)
      .set({ enabled: true, updatedAt: new Date() })
      .where(eq(emailManagementSources.id, source))
      .returning();
    if (!row) throw new Error("SOURCE_NOT_AVAILABLE");
    return row;
  });
}

export async function listEmailScenarios() {
  return db
    .select({ scenario: emailScenarios, activeTemplate: emailTemplates })
    .from(emailScenarios)
    .innerJoin(emailTemplates, eq(emailScenarios.activeTemplateId, emailTemplates.id))
    .orderBy(emailScenarios.scenarioKey);
}

export async function listEmailTemplates() {
  return db.select().from(emailTemplates).orderBy(emailTemplates.scenario, emailTemplates.name);
}

export async function getEnabledEmailScenario(scenarioKey: EmailScenarioKey) {
  const [row] = await db
    .select({ scenario: emailScenarios, template: emailTemplates })
    .from(emailScenarios)
    .innerJoin(emailTemplates, eq(emailScenarios.activeTemplateId, emailTemplates.id))
    .where(and(eq(emailScenarios.scenarioKey, scenarioKey), eq(emailScenarios.enabled, true)))
    .limit(1);
  return row ?? null;
}

/** 原子更新场景，并验证活动模板属于同一场景。 */
export async function updateEmailScenario(
  scenarioKey: EmailScenarioKey,
  input: { enabled: boolean; activeTemplateId: string },
) {
  return db.transaction(async (tx) => {
    const [template] = await tx
      .select({ id: emailTemplates.id })
      .from(emailTemplates)
      .where(
        and(
          eq(emailTemplates.id, input.activeTemplateId),
          eq(emailTemplates.scenario, scenarioKey),
        ),
      )
      .limit(1);
    if (!template) throw new Error("TEMPLATE_NOT_FOUND");
    const [row] = await tx
      .update(emailScenarios)
      .set({
        enabled: input.enabled,
        activeTemplateId: input.activeTemplateId,
        updatedAt: new Date(),
      })
      .where(eq(emailScenarios.scenarioKey, scenarioKey))
      .returning();
    if (!row) throw new Error("EMAIL_SCENARIO_NOT_FOUND");
    return row;
  });
}
