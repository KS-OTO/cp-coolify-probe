/**
 * OAuth 客户端管理权限 E2E：平台 admin 可创建，普通用户被 clientPrivileges 拒绝。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import {
  adminSignIn,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  readJsonObject,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

describeE2E("OAuth client management privileges", () => {
  let adminCookie = "";
  let user: { id: string; email: string; cookie: string };
  let clientId = "";

  beforeAll(async () => {
    adminCookie = await adminSignIn();
    user = await provisionUser("oauth-clients");
  });

  afterAll(async () => {
    if (clientId) {
      await e2eFetch("/api/auth/oauth2/delete-client", jsonPostOptions({ client_id: clientId }, adminCookie)).catch(
        () => undefined,
      );
    }
    if (user?.id) await deleteE2EUser(user.id).catch(() => undefined);
  });

  it("admin 创建 OAuth client → 201", async () => {
    const res = await e2eFetch(
      "/api/auth/oauth2/create-client",
      jsonPostOptions(
        {
          client_name: `E2E OAuth ${Date.now()}`,
          redirect_uris: ["https://client.example/callback"],
        },
        adminCookie,
      ),
    );
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await readJsonObject(res);
    clientId = typeof body.client_id === "string" ? body.client_id : "";
    expect(clientId).not.toBe("");
  });

  it("普通用户创建 OAuth client → 401/403", async () => {
    const res = await e2eFetch(
      "/api/auth/oauth2/create-client",
      jsonPostOptions({ client_name: "forbidden", redirect_uris: ["https://evil.example/cb"] }, user.cookie),
    );
    expect([401, 403]).toContain(res.status);
  });
});
