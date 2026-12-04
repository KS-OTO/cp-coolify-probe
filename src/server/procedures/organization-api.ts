/**
 * Organization API Procedure 实现：组织 API Key 的租户只读消费面。
 *
 * 认证由 `requireOrganizationKey` 完成（user 为空，仅 organization 配置 Key），
 * 数据查询复用组织 DAL；不暴露平台管理写路径。
 */
import { implement } from "@orpc/server";

import type { Context } from "@/server/context";
import { organizationApiContract } from "@/server/contracts/organization-api";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import { authMiddleware, requireOrganizationKey } from "@/server/middlewares";

const impl = implement(attachPermissionMeta(organizationApiContract)).$context<Context>();
const proc = impl.use(authMiddleware);

/** Organization API 契约实现。 */
export const organizationApi = impl.router({
  profile: proc.profile.use(requireOrganizationKey).handler(async ({ context }) => {
    const { getOrganizationById } = await import("@/data/organizations");
    const org = await getOrganizationById(context.apiKeyOrganizationId!);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    return {
      id: org.id,
      name: org.name,
      slug: org.slug ?? null,
      memberCount: org.memberCount,
    };
  }),

  members: proc.members.use(requireOrganizationKey).handler(async ({ context }) => {
    const { listOrganizationMembers } = await import("@/data/organizations-members");
    const members = await listOrganizationMembers(context.apiKeyOrganizationId!);
    return {
      items: members.map((member) => ({
        memberId: member.memberId,
        userId: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
      })),
    };
  }),
});
