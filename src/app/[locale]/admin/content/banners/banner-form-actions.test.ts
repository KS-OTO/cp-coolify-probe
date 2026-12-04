/**
 * banner-form-actions 测试（#2 拆分文件：校验纯函数 + 保存流程）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
const mockToastError = mock(() => {});
const mockToastSuccess = mock(() => {});
mock.module("sonner", () => ({ toast: { error: mockToastError, success: mockToastSuccess } }));

const mockCreateBanner = mock(async () => ({ ok: true }));
const mockUpdateBanner = mock(async () => ({ ok: true }));
mock.module("@/actions/content", () => ({
  adminCreateBanner: mockCreateBanner,
  adminUpdateBanner: mockUpdateBanner,
}));

const { validateBannerInput, saveBannerForm } = await import("./banner-form-actions");
const { EMPTY_BANNER_FORM } = await import("./banner-form-model");

/** 用例间隔离：清除调用记录，避免跨用例断言串扰（#36 覆盖率补齐时发现） */
beforeEach(() => {
  mockCreateBanner.mockClear();
  mockUpdateBanner.mockClear();
  mockToastError.mockClear();
  mockToastSuccess.mockClear();
});

describe("banner-form-actions（#2）", () => {
  it("validateBannerInput：必填缺失返回提示", () => {
    expect(validateBannerInput({ ...EMPTY_BANNER_FORM, title: "" }, {})).toBe("请完整填写必填项");
    expect(validateBannerInput({ ...EMPTY_BANNER_FORM, placementId: "" }, {})).toBe("请完整填写必填项");
  });

  it("validateBannerInput：时间窗顺序错误返回提示（#2）", () => {
    const form = {
      ...EMPTY_BANNER_FORM,
      title: "t",
      placementId: "p",
      imageUrl: "https://x/y.png",
      startsAt: "2026-08-20T10:00",
      endsAt: "2026-08-20T09:00",
    };
    expect(validateBannerInput(form, { formWindowOrder: "结束必须晚于开始" })).toBe("结束必须晚于开始");
  });

  it("validateBannerInput：合法输入返回 null", () => {
    const form = {
      ...EMPTY_BANNER_FORM,
      title: "t",
      placementId: "p",
      imageUrl: "https://x/y.png",
      startsAt: "2026-08-20T10:00",
      endsAt: "2026-08-21T00:00",
    };
    expect(validateBannerInput(form, {})).toBeNull();
  });

  it("saveBannerForm：校验失败不发请求", async () => {
    const result = await saveBannerForm(
      { ...EMPTY_BANNER_FORM, title: "" },
      null,
      () => {},
      () => {},
      {},
    );
    expect(result).toBe(false);
    expect(mockCreateBanner).not.toHaveBeenCalled();
  });

  it("saveBannerForm：创建成功回调 onSaved", async () => {
    let saved = false;
    const result = await saveBannerForm(
      { ...EMPTY_BANNER_FORM, title: "t", placementId: "p", imageUrl: "https://x/y.png" },
      null,
      () => {
        saved = true;
      },
      () => {},
      {},
    );
    expect(result).toBe(true);
    expect(saved).toBe(true);
  });

  it("saveBannerForm：服务端业务失败 → 返回 false 且提示服务端文案（不关闭、不刷新）", async () => {
    mockToastError.mockClear();
    mockCreateBanner.mockResolvedValueOnce({
      ok: false,
      error: { message: "运营位不可用" },
    });
    let saved = false;
    let closed = false;

    const result = await saveBannerForm(
      { ...EMPTY_BANNER_FORM, title: "t", placementId: "p", imageUrl: "https://x/y.png" },
      null,
      () => {
        saved = true;
      },
      () => {
        closed = true;
      },
      {},
    );

    expect(result).toBe(false);
    expect(mockToastError).toHaveBeenCalledWith("运营位不可用");
    expect(saved).toBe(false);
    expect(closed).toBe(false);
  });

  it("saveBannerForm：业务失败且无文案 → 提示兜底「保存失败」", async () => {
    mockToastError.mockClear();
    mockCreateBanner.mockResolvedValueOnce({ ok: false });

    await saveBannerForm(
      { ...EMPTY_BANNER_FORM, title: "t", placementId: "p", imageUrl: "https://x/y.png" },
      null,
      () => {},
      () => {},
      {},
    );

    expect(mockToastError).toHaveBeenCalledWith("保存失败");
  });

  it("saveBannerForm：action 抛异常 → 兜底文案且返回 false（编辑路径）", async () => {
    mockToastError.mockClear();
    mockUpdateBanner.mockRejectedValueOnce(new Error("ECONNREFUSED 127.0.0.1:5432"));

    const result = await saveBannerForm(
      { ...EMPTY_BANNER_FORM, title: "t", placementId: "p", imageUrl: "https://x/y.png" },
      { id: "b1" },
      () => {},
      () => {},
      {},
    );

    expect(result).toBe(false);
    expect(mockToastError).toHaveBeenCalledWith("保存失败，请重试");
    // 不泄露底层异常信息
    const calls = mockToastError.mock.calls.flat().join(" ");
    expect(calls).not.toContain("ECONNREFUSED");
  });

  it("saveBannerForm：编辑成功 → 以编辑 id 调用更新并关闭弹窗", async () => {
    mockUpdateBanner.mockResolvedValueOnce({ ok: true });
    let closed = false;
    const result = await saveBannerForm(
      { ...EMPTY_BANNER_FORM, title: "t", placementId: "p", imageUrl: "https://x/y.png" },
      { id: "b9" },
      () => {},
      () => {
        closed = true;
      },
      {},
    );
    expect(result).toBe(true);
    expect(mockUpdateBanner.mock.calls[0]?.[0]).toBe("b9");
    expect(closed).toBe(true);
  });
});
