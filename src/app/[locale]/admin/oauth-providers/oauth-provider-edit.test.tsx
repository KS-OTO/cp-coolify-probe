/// <reference lib="dom" />

/**
 * 用户故事（issue #17）：外部 OAuth 提供方编辑走 4 步向导。
 *
 * - 第 1 步只读回显 Provider ID，密钥不回显；
 * - 第 2 步 Client Secret 留空 = 不修改，填写 = 轮换；
 * - 第 4 步确认页汇总 scopes 与密钥状态；
 * - v2.2 脏数据（无角色源缺默认本地角色）在第 3 步被拦下，不提交。
 *
 * 基准串与交互辅助见 test-utils.ts。
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  clickEl,
  currentStepTitle,
  dialogContent,
  fill,
  findButton,
  lastToast,
  mockList,
  mockToastSuccess,
  mockUpdate,
  mountLoaded,
  PROVIDER_MISSING_DEFAULT_ROLE,
  PROVIDER_ROLE_CAPABLE,
  q,
  resetHarness,
  rows,
  settle,
} from "./test-utils";

beforeEach(resetHarness);

afterEach(() => {
  document.body.innerHTML = "";
});

describe("OAuthProviderPage 编辑向导", () => {
  it("编辑回显：Provider ID 只读、密钥留空且提示不修改，步骤切换保留值", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    clickEl(findButton(rows(container)[0], "编辑"));

    const dialog = dialogContent();
    expect(dialog.textContent).toContain("编辑 OAuth 提供方");
    const providerId = q<HTMLInputElement>(dialog, "#provider-id");
    expect(providerId.disabled).toBe(true);
    expect(providerId.value).toBe("casdoor");
    expect(q<HTMLInputElement>(dialog, "#provider-name").value).toBe("Casdoor");
    expect(q<HTMLInputElement>(dialog, "#provider-discovery").value).toBe(
      "https://casdoor.example.com/.well-known/openid-configuration",
    );
    expect(dialog.querySelector("#provider-secret")).toBeNull();

    clickEl(findButton(dialogContent(), "下一步"));
    expect(q<HTMLInputElement>(dialogContent(), "#provider-secret").value).toBe("");
    expect(q<HTMLInputElement>(dialogContent(), "#provider-client-id").value).toBe("casdoor-client-id");
    expect(dialogContent().textContent).toContain("留空保持不变");

    clickEl(findButton(dialogContent(), "上一步"));
    clickEl(findButton(dialogContent(), "下一步"));
    expect(q<HTMLInputElement>(dialogContent(), "#provider-secret").value).toBe("");
    unmount();
  });

  it("确认页汇总 scopes 与「保持不变」，提交不修改密钥但提交 scopes", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    clickEl(findButton(rows(container)[0], "编辑"));
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "下一步"));
    expect(currentStepTitle()).toContain("确认");
    const review = dialogContent().textContent ?? "";
    expect(review).toContain("保持不变（未重新填写）");
    expect(review).toContain("openid, profile, email, roles");
    expect(review).toContain("邮箱, 第三方 ID");

    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockUpdate).toHaveBeenCalledWith("p1", {
      name: "Casdoor",
      type: "oidc",
      clientId: "casdoor-client-id",
      enabled: true,
      sortOrder: 3,
      scopes: ["openid", "profile", "email", "roles"],
      supportsRoles: true,
      roleClaim: "roles",
      uniqueFields: ["email", "id"],
      duplicatePolicy: "reject",
      discoveryUrl: "https://casdoor.example.com/.well-known/openid-configuration",
    });
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty("clientSecret");
    expect(lastToast(mockToastSuccess)).toBe("已更新");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("编辑时填写新密钥：提交 clientSecret 以轮换", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    clickEl(findButton(rows(container)[0], "编辑"));
    clickEl(findButton(dialogContent(), "下一步"));
    fill("#provider-secret", "rotated-secret");
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("将替换为新密钥");
    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockUpdate).toHaveBeenCalledWith("p1", expect.objectContaining({ clientSecret: "rotated-secret" }));
    unmount();
  });

  it("编辑脏数据：无角色源缺默认本地角色时第 3 步拦截，不提交", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_MISSING_DEFAULT_ROLE]);
    clickEl(findButton(rows(container)[0], "编辑"));
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "下一步"));
    expect(currentStepTitle()).toContain("范围与映射");

    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("请选择登录默认角色");
    expect(currentStepTitle()).toContain("范围与映射");
    expect(mockUpdate).not.toHaveBeenCalled();
    unmount();
  });
});
