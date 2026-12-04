import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
const mockGetSession = mock(async () => ({ user: { id: "u1" } }));
mock.module("@/lib/auth/cached-session", () => ({ getCachedSession: mockGetSession }));
const deleteMock = mock();
const whereMock = mock(async () => undefined);
deleteMock.mockReturnValue({ where: whereMock });
mock.module("@/db", () => ({ db: { delete: deleteMock } }));
mock.module("@/db/schema/oauth-provider", () => ({
  oauthAccessToken: { userId: "uid", clientId: "cid" },
  oauthRefreshToken: { userId: "uid", clientId: "cid" },
}));

const { revokeOAuthApplicationAction } = await import("./oauth-consents");

beforeEach(() => {
  deleteMock.mockClear();
  whereMock.mockClear();
  mockGetSession.mockResolvedValue({ user: { id: "u1" } });
});

describe("revokeOAuthApplicationAction", () => {
  it("先删 access 再删 refresh", async () => {
    await expect(revokeOAuthApplicationAction("client-1")).resolves.toEqual({ ok: true });
    expect(deleteMock).toHaveBeenCalledTimes(2);
    expect(deleteMock.mock.calls[0]?.[0]).toEqual({ userId: "uid", clientId: "cid" });
  });

  it("未登录/非法参数拒绝", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    await expect(revokeOAuthApplicationAction("client-1")).resolves.toMatchObject({ ok: false });
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    await expect(revokeOAuthApplicationAction("")).resolves.toMatchObject({ ok: false });
  });
});
