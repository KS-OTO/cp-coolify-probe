import * as nodeFs from "node:fs/promises";

/**
 * /openapi.json 受保护路由测试（issue #9：封堵 public 静态旁路）。
 *
 * mock 文件读取与会话，验证：管理员 200 输出 spec；匿名 401；非管理员 403。
 * （守卫三态细节由 access.test.ts 与 /api-docs route.test.ts 覆盖）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

const mockResolveCaller = mock(async (): Promise<unknown> => null);
mock.module("@/lib/auth/guards", () => ({
  resolveCaller: mockResolveCaller,
}));

const SPEC = JSON.stringify({ openapi: "3.1.0", info: { title: "spec" } });
const mockReadFile = mock(async (): Promise<string> => SPEC);
mock.module("node:fs/promises", () => ({
  ...nodeFs,
  readFile: mockReadFile,
}));

const { GET } = await import("./route");

beforeEach(() => {
  mockResolveCaller.mockImplementation(async () => null);
  mockReadFile.mockImplementation(async () => SPEC);
});

const normalCaller = { role: "normal-user", banned: false, roleEnabled: true };
const adminCaller = { role: "admin", banned: false, roleEnabled: true };

describe("GET /openapi.json（认证守卫）", () => {
  it("匿名：401 JSON（无重定向，程序化语义明确）", async () => {
    const res = await GET(new Request("https://x/openapi.json"));
    expect(res.status).toBe(401);
    expect(mockReadFile).not.toHaveBeenCalled();
  });

  it("非管理员：403", async () => {
    mockResolveCaller.mockImplementation(async () => normalCaller);
    const res = await GET(new Request("https://x/openapi.json"));
    expect(res.status).toBe(403);
  });

  it("管理员：200 输出 spec + no-store", async () => {
    mockResolveCaller.mockImplementation(async () => adminCaller);
    const res = await GET(new Request("https://x/openapi.json"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = (await res.json()) as { openapi?: string };
    expect(body.openapi).toBe("3.1.0");
  });
});
