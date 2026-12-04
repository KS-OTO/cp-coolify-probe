import { oc } from "@orpc/contract";

import { z } from "zod";

import "@orpc/openapi/extensions/route";
/** OpenAPI spec 生成：权限扩展、响应头与进程级缓存。 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { AUTHENTICATED_PERMISSION } from "@/lib/auth/permission-catalog";
import { permissionMeta } from "@/server/contracts/permissions";
import { protectedSpec } from "@/server/contracts/security";

const pingContract = oc
  .route({ method: "GET", path: "/ping", spec: protectedSpec })
  .meta(permissionMeta(AUTHENTICATED_PERMISSION))
  .output(z.object({ ok: z.boolean() }));

mock.module("@/server/router", () => ({ router: { ping: pingContract } }));
mock.module("@/extensions/app-rest-router", () => ({
  internalAppRouter: {},
  DEVICE_ERROR_STATUS_MAP: {},
  RULE_DATA_ERROR_STATUS_MAP: {},
  ENTRY_ERROR_STATUS_MAP: {},
  NETWORK_ERROR_STATUS_MAP: {},
  POLICY_ERROR_STATUS_MAP: {},
  DIAGNOSTICS_ERROR_STATUS_MAP: {},
  STATS_ERROR_STATUS_MAP: {},
  FEEDBACK_ERROR_STATUS_MAP: {},
  NOTIFICATION_ERROR_STATUS_MAP: {},
}));

const { getOpenApiSpec, resetOpenApiSpecCache } = await import("./spec");

describe("getOpenApiSpec", () => {
  beforeEach(() => {
    resetOpenApiSpecCache();
  });

  it("登录级端点写 x-auth，并为每个响应补 x-request-id", async () => {
    const spec = await getOpenApiSpec();
    const operation = spec.paths?.["/ping"]?.get as Record<string, unknown> | undefined;

    expect(operation?.["x-auth"]).toBe(AUTHENTICATED_PERMISSION);
    expect(operation?.["x-permission"]).toBeUndefined();
    const responses = operation?.responses as Record<string, { headers?: Record<string, unknown> }>;
    for (const response of Object.values(responses)) {
      expect(response.headers?.["x-request-id"]).toBeDefined();
    }
  });

  it("并发/重复调用复用同一个 spec 实例，reset 后重建", async () => {
    const first = await getOpenApiSpec();
    const second = await getOpenApiSpec();
    expect(second).toBe(first);

    resetOpenApiSpecCache();
    const rebuilt = await getOpenApiSpec();
    expect(rebuilt).not.toBe(first);
  });
});
