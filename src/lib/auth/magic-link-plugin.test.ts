import { describe, expect, it } from "bun:test";

import { MagicLink } from "@/components/auth/magic-link";
import { MagicLinkButton } from "@/components/auth/magic-link-button";
import { MagicLinkSent } from "@/components/auth/magic-link-sent";

import { magicLinkPlugin } from "./magic-link-plugin";

describe("magicLinkPlugin（工厂）", () => {
  it("id 为 core 的 magicLink", () => {
    expect(magicLinkPlugin().id).toBe("magicLink");
  });

  it("注册 authButtons = [MagicLinkButton]", () => {
    expect(magicLinkPlugin().authButtons).toEqual([MagicLinkButton]);
  });

  it("注册 magicLink / magicLinkSent 视图", () => {
    const plugin = magicLinkPlugin();
    expect(plugin.views?.auth?.magicLink).toBe(MagicLink);
    expect(plugin.views?.auth?.magicLinkSent).toBe(MagicLinkSent);
  });

  it("fallbackViews.auth.signIn = MagicLink（条件回退而非覆盖）", () => {
    const plugin = magicLinkPlugin();
    expect(plugin.fallbackViews?.auth?.signIn).toBe(MagicLink);
    // 不是覆盖：views.auth.signIn 不应由本插件提供
    expect(plugin.views?.auth?.signIn).toBeUndefined();
  });

  it("localization 默认包含 magicLink 文案，且可被覆盖", () => {
    expect(typeof magicLinkPlugin().localization.magicLink).toBe("string");
    expect(magicLinkPlugin({ localization: { magicLink: "Email link" } }).localization.magicLink).toBe("Email link");
  });
});
