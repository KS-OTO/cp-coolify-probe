/// <reference lib="dom" />
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

afterEach(() => {
  document.body.innerHTML = "";
});

import { apiKeyPlugin } from "./api-key-plugin";

describe("apiKeyPlugin（#135/#136 工厂）", () => {
  it("注册 securityCards = [ApiKeys]", () => {
    const plugin = apiKeyPlugin();
    expect((plugin as { securityCards?: unknown[] }).securityCards).toHaveLength(1);
  });

  it("未启用 organization（组织卡片分支省略）", () => {
    const plugin = apiKeyPlugin() as { organization?: boolean; organizationCards?: unknown[] };
    expect(plugin.organization ?? false).toBe(false);
    expect(plugin.organizationCards).toBeUndefined();
  });

  it("工厂可重复调用（幂等创建）", () => {
    const a = apiKeyPlugin();
    const b = apiKeyPlugin();
    expect(a).toBeDefined();
    expect(b).toBeDefined();
  });
});
