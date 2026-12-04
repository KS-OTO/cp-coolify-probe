/**
 * 站点 logo Server Actions 测试。
 *
 * 覆盖：管理员守卫、校验失败、成功写入/落库/旧对象清理、写库失败补偿删除、
 * 删除 logo 清空设置并清理对象。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockGuard = mock(async () => ({
  ok: true,
  session: { user: { id: "admin-1", name: "管理员", email: "a@example.com" } },
  headers: new Headers(),
}));
mock.module("@/lib/auth/admin-action-guard", () => ({ requireSensitiveAdmin: mockGuard }));

const scope = {
  id: "site-logo",
  mimeTypes: ["image/png", "image/jpeg", "image/webp"],
  maxBytes: 2 * 1024 * 1024,
  pathTemplate: "branding/site-logo",
  access: "public" as const,
};

const putObject = mock(async () => undefined);
const deleteObject = mock(async () => undefined);
const mockDriver = {
  name: "fake",
  putObject,
  deleteObject,
  publicUrl: (key: string) => `/api/uploads/${key}`,
  presignGet: () => {
    throw new Error("not supported");
  },
};
const mockResolveDriver = mock(() => mockDriver);
const mockPublicBases = mock(async () => ["/api/uploads"]);
mock.module("@/lib/storage/registry", () => ({
  assertScopeEnabled: () => undefined,
  getConfiguredPublicBases: mockPublicBases,
  getScopeDef: () => scope,
  resolveScopeDriver: mockResolveDriver,
  SCOPE_CATALOG: { "site-logo": scope },
}));

const mockGetSetting = mock(async (): Promise<string | null> => null);
mock.module("@/data/system-settings", () => ({ getSetting: mockGetSetting }));

const mockPersist = mock(async () => ({ ok: true }));
mock.module("./system-settings-persist", () => ({ persistGroup: mockPersist }));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { adminUploadSiteLogo, adminDeleteSiteLogo } = await import("./site-logo");

const PNG_1X1 = Buffer.from(
  "89504e470d0a1a0a0000000d494844520000000100000001080600000" +
    "01f15c4890000000d49444154789c626001000000ffff030000060005" +
    "57bfabd40000000049454e44ae426082",
  "hex",
);

function pngFile(name = "logo.png"): File {
  return new File([PNG_1X1], name, { type: "image/png" });
}

beforeEach(() => {
  mockGuard.mockReset();
  mockGuard.mockResolvedValue({
    ok: true,
    session: { user: { id: "admin-1", name: "管理员", email: "a@example.com" } },
    headers: new Headers(),
  });
  putObject.mockReset();
  putObject.mockResolvedValue(undefined);
  deleteObject.mockReset();
  deleteObject.mockResolvedValue(undefined);
  mockResolveDriver.mockClear();
  mockPublicBases.mockReset();
  mockPublicBases.mockResolvedValue(["/api/uploads"]);
  mockGetSetting.mockReset();
  mockGetSetting.mockResolvedValue(null);
  mockPersist.mockReset();
  mockPersist.mockResolvedValue({ ok: true });
});

describe("adminUploadSiteLogo", () => {
  it("合法图片 → 写对象、落库 site.logo、返回公开 URL", async () => {
    const result = await adminUploadSiteLogo(pngFile());

    expect(result.ok).toBe(true);
    const url = result.ok ? result.data?.url : "";
    expect(url).toMatch(/^\/api\/uploads\/branding\/site-logo\/[A-Za-z0-9_-]{21}\.png$/);
    expect(putObject).toHaveBeenCalledTimes(1);
    expect(mockPersist).toHaveBeenCalledWith("site", { "site.logo": url });
  });

  it("替换时清理同 scope 旧对象", async () => {
    mockGetSetting.mockResolvedValue("/api/uploads/branding/site-logo/old.png");

    await adminUploadSiteLogo(pngFile());

    expect(deleteObject).toHaveBeenCalledWith("branding/site-logo/old.png");
  });

  it("写库失败 → 补偿删除新对象并返回错误", async () => {
    mockPersist.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "保存失败" },
    });

    const result = await adminUploadSiteLogo(pngFile());

    expect(result.ok).toBe(false);
    expect(putObject).toHaveBeenCalledTimes(1);
    expect(deleteObject).toHaveBeenCalledTimes(1);
  });

  it("非 File 输入 → VALIDATION_ERROR，不写存储", async () => {
    const result = await adminUploadSiteLogo("not-a-file" as never);
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(putObject).not.toHaveBeenCalled();
  });

  it("伪图片（MIME 声明 png 但内容非 png）→ VALIDATION_ERROR", async () => {
    const fake = new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" });
    const result = await adminUploadSiteLogo(fake);
    expect(result.ok).toBe(false);
    expect(putObject).not.toHaveBeenCalled();
  });

  it("管理员守卫失败 → 原样返回，不写存储", async () => {
    mockGuard.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "仅管理员可执行此操作" },
    });
    const result = await adminUploadSiteLogo(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(putObject).not.toHaveBeenCalled();
  });
});

describe("adminDeleteSiteLogo", () => {
  it("清空 site.logo 并清理旧对象", async () => {
    mockGetSetting.mockResolvedValue("/api/uploads/branding/site-logo/old.png");

    const result = await adminDeleteSiteLogo();

    expect(result).toEqual({ ok: true, data: { url: "" } });
    expect(mockPersist).toHaveBeenCalledWith("site", { "site.logo": "" });
    expect(deleteObject).toHaveBeenCalledWith("branding/site-logo/old.png");
  });

  it("无旧 logo 时只清空设置，不调用删除", async () => {
    const result = await adminDeleteSiteLogo();
    expect(result).toEqual({ ok: true, data: { url: "" } });
    expect(deleteObject).not.toHaveBeenCalled();
  });
});

describe("adminUploadSiteLogo 异常路径", () => {
  it("写入抛错 → 补偿删除并返回稳定错误", async () => {
    putObject.mockRejectedValueOnce(new Error("write boom"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result.ok).toBe(false);
    expect(deleteObject).toHaveBeenCalledTimes(1);
  });

  it("存储未配置 → STORAGE_UNAVAILABLE 映射", async () => {
    putObject.mockRejectedValueOnce(new Error("STORAGE_MISCONFIGURED：未绑定"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
  });

  it("对象存储拒绝公开 ACL → STORAGE_UNAVAILABLE 且给出可执行提示", async () => {
    putObject.mockRejectedValueOnce(new Error("Put public object acl is not allowed"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
    expect(result.ok === false && result.error.message).toContain("阻止公共访问");
  });

  it("补偿删除自身失败不覆盖原始错误", async () => {
    putObject.mockRejectedValueOnce(new Error("write boom"));
    deleteObject.mockRejectedValueOnce(new Error("delete boom"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
  });

  it("旧对象清理失败不影响新 logo 成功", async () => {
    mockGetSetting.mockResolvedValue("/api/uploads/branding/site-logo/old.png");
    deleteObject.mockRejectedValueOnce(new Error("cleanup boom"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result.ok).toBe(true);
  });

  it("公开基址解析失败时跳过清理且仍成功", async () => {
    mockGetSetting.mockResolvedValue("/api/uploads/branding/site-logo/old.png");
    mockPublicBases.mockRejectedValueOnce(new Error("config boom"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result.ok).toBe(true);
  });
});

describe("adminDeleteSiteLogo 异常路径", () => {
  it("持久化抛错 → INTERNAL_ERROR", async () => {
    mockPersist.mockRejectedValueOnce(new Error("db down"));
    const result = await adminDeleteSiteLogo();
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
  });
});

describe("site-logo merge edge", () => {
  it("落库失败且补偿删除也失败 → 仍返回原错误", async () => {
    mockPersist.mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "保存失败" },
    });
    deleteObject.mockRejectedValueOnce(new Error("delete boom"));
    const result = await adminUploadSiteLogo(pngFile());
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } });
  });
});
