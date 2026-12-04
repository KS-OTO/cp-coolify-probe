import { describe, expect, it } from "bun:test";

import { toSocialProviderDisplay } from "./social-provider-display";

describe("toSocialProviderDisplay（DB 显示名 → better-auth-ui 配置）", () => {
  it("品牌名与 id 首字母大写一致 → 保留字符串（官方图标可用）", () => {
    expect(toSocialProviderDisplay({ providerId: "google", name: "Google" })).toBe("google");
    expect(toSocialProviderDisplay({ providerId: "github", name: "GitHub" })).toBe("github");
    // 品牌大小写（GitHub）与 id 不同但不构成「自定义显示名」
    expect(toSocialProviderDisplay({ providerId: "casdoor", name: "Casdoor" })).toBe("casdoor");
  });

  it("自定义显示名（企业微信/Casdoor 别名）→ 自定义对象，避免 UI 显示裸 id", () => {
    expect(toSocialProviderDisplay({ providerId: "wecom", name: "企业微信" })).toEqual({
      id: "wecom",
      label: "企业微信",
    });
  });

  it("空名/仅空白回退字符串 id", () => {
    expect(toSocialProviderDisplay({ providerId: "casdoor", name: "  " })).toBe("casdoor");
  });
});
