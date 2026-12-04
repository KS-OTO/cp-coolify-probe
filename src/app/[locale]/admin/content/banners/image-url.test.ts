/**
 * Banner 图片地址校验测试（P2-14）。
 *
 * 用户故事：运营填写 Banner 静态图地址时，非法写法（http、协议相对、非 URL）
 * 在表单内立即被指出并阻止保存，避免上线后图片裂图。
 */
import { describe, expect, it } from "bun:test";

import { checkBannerImageUrl } from "./image-url";

describe("checkBannerImageUrl（P2-14）", () => {
  it("空值与纯空白判为空", () => {
    expect(checkBannerImageUrl("")).toBe("empty");
    expect(checkBannerImageUrl("   ")).toBe("empty");
  });

  it("https 外链通过", () => {
    expect(checkBannerImageUrl("https://cdn.example.com/a.png")).toBe("ok");
    expect(checkBannerImageUrl("  https://cdn.example.com/a.png?x=1 ")).toBe("ok");
  });

  it("站内相对路径通过", () => {
    expect(checkBannerImageUrl("/images/banner.png")).toBe("ok");
  });

  it("http 明文、协议相对、伪 https 判为非法", () => {
    expect(checkBannerImageUrl("http://cdn.example.com/a.png")).toBe("invalid");
    expect(checkBannerImageUrl("//cdn.example.com/a.png")).toBe("invalid");
    expect(checkBannerImageUrl("/")).toBe("invalid");
    expect(checkBannerImageUrl("https://")).toBe("invalid");
    expect(checkBannerImageUrl("javascript:alert(1)")).toBe("invalid");
    expect(checkBannerImageUrl("cdn.example.com/a.png")).toBe("invalid");
    expect(checkBannerImageUrl("images/a.png")).toBe("invalid");
  });
});
