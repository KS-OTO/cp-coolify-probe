import { expect, it, mock } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/lib/auth/passkey-plugin", () => ({
  passkeyPlugin: { id: "passkey" },
}));
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ localization: { settings: { cancel: "取消" } } }),
  useAuthPlugin: () => ({
    localization: { passkeys: "通行密钥", addPasskey: "添加通行密钥", noPasskeys: "暂无通行密钥" },
  }),
}));

const { PasskeysEmpty } = await import("./passkeys-empty");

it("空态渲染标题与添加入口", () => {
  const html = renderToStaticMarkup(<PasskeysEmpty onAddPress={() => {}} />);
  expect(html).toContain("暂无通行密钥");
  expect(html).toContain("添加通行密钥");
});
