/**
 * `impersonateUserAsAdmin` 单元测试：成功 / 返回错误 / 抛异常三条路径。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const mockImpersonateUser = mock(
  async (..._args: unknown[]): Promise<{ data: unknown; error: { message?: string } | null }> => ({
    data: { user: { id: "u1" } },
    error: null,
  }),
);

mock.module("@/lib/auth/client", () => ({
  authClient: { admin: { impersonateUser: mockImpersonateUser } },
}));

const { impersonateUserAsAdmin } = await import("./admin-impersonation");

beforeEach(() => {
  mockImpersonateUser.mockReset();
  mockImpersonateUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
});

describe("impersonateUserAsAdmin", () => {
  it("调用 better-auth admin 端点并返回成功", async () => {
    const result = await impersonateUserAsAdmin("u1");

    expect(mockImpersonateUser).toHaveBeenCalledWith({ userId: "u1" });
    expect(result).toEqual({ ok: true });
  });

  it("返回错误对象时透传服务端文案", async () => {
    mockImpersonateUser.mockResolvedValueOnce({
      data: null,
      error: { message: "无权执行该操作" },
    });

    expect(await impersonateUserAsAdmin("u2")).toEqual({
      ok: false,
      message: "无权执行该操作",
    });
  });

  it("抛异常时收敛为失败结果且不冒泡", async () => {
    mockImpersonateUser.mockRejectedValueOnce(new Error("network down"));

    expect(await impersonateUserAsAdmin("u3")).toEqual({ ok: false, message: "network down" });
  });
});
