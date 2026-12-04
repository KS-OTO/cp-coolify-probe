import { getTableColumns } from "drizzle-orm";

import { expect, it } from "bun:test";

import { jwks } from "./jwks";

it("jwks 表包含 id/publicKey/privateKey/createdAt", () => {
  expect(Object.keys(getTableColumns(jwks)).toSorted()).toEqual(
    ["alg", "createdAt", "crv", "expiresAt", "id", "privateKey", "publicKey"].toSorted(),
  );
});
