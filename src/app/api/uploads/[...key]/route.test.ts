/**
 * 本地对象读取路由测试（真实临时目录 + 读取者解析桩）。
 *
 * 用户故事（#90 US-1/US-6）：合法键 200 + immutable 缓存 + 扩展名 Content-Type；
 * 不存在 404；路径穿越/非法键 400。
 * A-26：未登记 scope fail-closed 404（不触盘）；presign scope 匿名 404、
 * 属主/admin 200 恒 no-store、已认证他人 403。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it, mock } from "bun:test";

const root = mkdtempSync(join(tmpdir(), "cp-uploads-route-"));

/** 读取者桩返回值（null=匿名/未授权；resolveObjectReader 无法解析时的语义） */
type ReaderStub = { userId: string; isAdmin: boolean } | null;
let readerValue: ReaderStub = null;
const mockResolveReader = mock(async (): Promise<ReaderStub> => readerValue);

// 路由经 @/actions/uploads 解析读取者（"use server" 模块），测试整体桩替身，
// 真实 auth/api-key 通道由 uploads.test.ts 覆盖。
mock.module("@/actions/uploads", () => ({
  resolveObjectReader: (headers: Headers) => mockResolveReader(headers),
}));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义），故用后置动态导入
const { GET } = await import("./route");

function get(key: string[]): Promise<Response> {
  return GET(new Request("http://localhost/api/uploads/x"), {
    params: Promise.resolve({ key }),
  });
}

beforeEach(() => {
  process.env.STORAGE_LOCAL_ROOT = root;
  readerValue = null;
  mockResolveReader.mockClear();
});

describe("本地对象读取路由", () => {
  it("合法键返回 200 + immutable 缓存 + 按 ext 判定 Content-Type", async () => {
    mkdirSync(join(root, "avatars", "u1"), { recursive: true });
    writeFileSync(join(root, "avatars", "u1", "abc.webp"), Buffer.from("webp-bytes"));
    const response = await GET(new Request("http://localhost/api/uploads/x"), {
      params: Promise.resolve({ key: ["avatars", "u1", "abc.webp"] }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect(await response.text()).toBe("webp-bytes");
  });

  it("不存在的键返回 404 + no-store", async () => {
    const response = await GET(new Request("http://localhost/api/uploads/x"), {
      params: Promise.resolve({ key: ["avatars", "u1", "missing.webp"] }),
    });
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("路径穿越键返回 400", async () => {
    const response = await GET(new Request("http://localhost/api/uploads/x"), {
      params: Promise.resolve({ key: ["avatars", "..", "escape.webp"] }),
    });
    expect(response.status).toBe(400);
  });

  it("深度不足的键返回 400", async () => {
    const response = await GET(new Request("http://localhost/api/uploads/x"), {
      params: Promise.resolve({ key: ["only-file.png"] }),
    });
    expect(response.status).toBe(400);
  });

  it("文件系统读取异常返回 400 INVALID_KEY（驱动二次校验兜底）", async () => {
    mkdirSync(join(root, "avatars", "u1", "adir.png"), { recursive: true });
    const response = await get(["avatars", "u1", "adir.png"]);
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("A-26 未登记 scope 键 404 + no-store，且不触盘不查读取者", async () => {
    mkdirSync(join(root, "misc", "u1"), { recursive: true });
    writeFileSync(join(root, "misc", "u1", "x.png"), Buffer.from("bytes"));
    const response = await get(["misc", "u1", "x.png"]);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "NOT_FOUND" });
    expect(mockResolveReader).not.toHaveBeenCalled();
  });

  it("A-26 presign 键匿名请求 404 + no-store（字节存在也不出）", async () => {
    mkdirSync(join(root, "docs", "u1"), { recursive: true });
    writeFileSync(join(root, "docs", "u1", "a.pdf"), Buffer.from("secret-bytes"));
    const response = await get(["docs", "u1", "a.pdf"]);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "NOT_FOUND" });
  });

  it("A-26 属主读取 presign 键 200 + no-store（字节出但不缓存）", async () => {
    readerValue = { userId: "u1", isAdmin: false };
    mkdirSync(join(root, "docs", "u1"), { recursive: true });
    writeFileSync(join(root, "docs", "u1", "mine.pdf"), Buffer.from("secret-bytes"));
    const response = await get(["docs", "u1", "mine.pdf"]);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(await response.text()).toBe("secret-bytes");
    expect(mockResolveReader).toHaveBeenCalledTimes(1);
    expect(mockResolveReader.mock.calls[0]?.[0]).toBeInstanceOf(Headers);
  });

  it("A-26 管理员读取他人 presign 键 200 + no-store", async () => {
    readerValue = { userId: "admin9", isAdmin: true };
    mkdirSync(join(root, "docs", "u1"), { recursive: true });
    writeFileSync(join(root, "docs", "u1", "theirs.pdf"), Buffer.from("admin-sees"));
    const response = await get(["docs", "u1", "theirs.pdf"]);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("A-26 已认证非属主读取他人 presign 键 403 + no-store", async () => {
    readerValue = { userId: "u2", isAdmin: false };
    const response = await get(["docs", "u1", "mine.pdf"]);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "FORBIDDEN" });
  });

  it("A-26 属主读取但对象缺失 404 + no-store", async () => {
    readerValue = { userId: "u1", isAdmin: false };
    const response = await get(["docs", "u1", "gone.pdf"]);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("A-26 public scope 读取不触发读取者解析（零授权开销）", async () => {
    const response = await get(["avatars", "u1", "abc.webp"]);
    expect(response.status).toBe(200);
    expect(mockResolveReader).not.toHaveBeenCalled();
  });
});
