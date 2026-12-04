/** 契约权限点解析（issue #114 / D1）。 */
import { describe, expect, it } from "bun:test";

import { AUTHENTICATED_PERMISSION } from "@/lib/auth/permission-catalog";

import { permissionFromDescription, permissionOfProcedure } from "./permissions";

describe("permissionFromDescription", () => {
  it("解析中英文冒号的权限点", () => {
    expect(permissionFromDescription("权限：users.view。副作用：无")).toBe("users.view");
    expect(permissionFromDescription("权限: api-keys.view")).toBe("api-keys.view");
  });

  it("登录即可访问归一为 authenticated", () => {
    expect(permissionFromDescription("权限：仅需登录（protectedSpec）。")).toBe(AUTHENTICATED_PERMISSION);
    expect(permissionFromDescription("权限：需登录，返回本人数据")).toBe(AUTHENTICATED_PERMISSION);
  });

  it("保留目录中的 API Key 授权动作", () => {
    expect(permissionFromDescription("权限：organization:read。")).toBe("organization:read");
    expect(permissionFromDescription("权限：internal:rule-data:manage。")).toBe("internal:rule-data:manage");
  });

  it("非目录 token 不会被误识别为权限点", () => {
    expect(permissionFromDescription("权限：需 system.edit 权限点")).toBe("system.edit");
    expect(permissionFromDescription("权限：need-something。")).toBeUndefined();
  });

  it("无权限声明返回 undefined", () => {
    expect(permissionFromDescription("公开端点，无权限点")).toBeUndefined();
    expect(permissionFromDescription(undefined)).toBeUndefined();
  });
});

describe("permissionOfProcedure", () => {
  it("从 procedure 的 OpenAPI description 读取", () => {
    expect(
      permissionOfProcedure({
        "~orpc": {
          meta: {
            "~openapi": {
              method: "GET",
              path: "/users",
              description: "权限：users.view",
            },
          },
        },
      }),
    ).toBe("users.view");
  });

  it("优先读取显式 permission meta", () => {
    expect(
      permissionOfProcedure({
        "~orpc": {
          meta: {
            permission: "users.detail",
            "~openapi": {
              method: "GET",
              path: "/users",
              description: "权限：users.view",
            },
          },
        },
      }),
    ).toBe("users.detail");
  });
});
