/**
 * Organization API oRPC Contract（组织 API Key 消费面）。
 *
 * 仅接受 `configId=organization` 的 Bearer Key，主体为组织而非个人；
 * 返回租户只读资料，供外部系统以组织身份集成。个人/平台契约不接受组织 Key。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors } from "@/server/schemas/common";

import { organizationKeySpec } from "./security";

/** 组织资料输出（租户只读） */
export const organizationApiProfileSchema = z
  .object({
    id: z.string().describe("组织 ID"),
    name: z.string().describe("组织名称"),
    slug: z.string().nullable().describe("组织 slug"),
    memberCount: z.number().int().nonnegative().describe("成员数"),
  })
  .meta({ id: "OrganizationApiProfile" });

/** 组织成员输出（租户只读） */
export const organizationApiMemberSchema = z
  .object({
    memberId: z.string().describe("成员关系 ID"),
    userId: z.string().describe("用户 ID"),
    name: z.string().describe("姓名"),
    email: z.string().nullable().describe("邮箱"),
    role: z.string().describe("组织角色"),
  })
  .meta({ id: "OrganizationApiMember" });

/** 组织成员列表输出 */
export const organizationApiMembersSchema = z
  .object({ items: z.array(organizationApiMemberSchema).describe("成员列表") })
  .meta({ id: "OrganizationApiMembers" });

/** Organization API 契约集合 */
export const organizationApiContract = {
  profile: oc
    .route({
      method: "GET",
      path: "/organization-api/profile",
      summary: "组织资料（组织 API Key）",
      description: "以组织 API Key 返回当前租户的组织资料。权限：organization:read。副作用：无。",
      tags: ["organization-api"],
      spec: organizationKeySpec,
    })
    .input(z.object({}))
    .output(organizationApiProfileSchema)
    .errors(commonErrors),

  members: oc
    .route({
      method: "GET",
      path: "/organization-api/members",
      summary: "组织成员（组织 API Key）",
      description: "以组织 API Key 返回当前租户的成员列表。权限：organization:read。副作用：无。",
      tags: ["organization-api"],
      spec: organizationKeySpec,
    })
    .input(z.object({}))
    .output(organizationApiMembersSchema)
    .errors(commonErrors),
};
