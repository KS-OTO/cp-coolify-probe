import { getTableColumns } from "drizzle-orm";

import { expect, it } from "bun:test";

import { passkeyTable } from "./passkey";

it("passkey 表字段与官方插件 schema 对齐", () => {
  expect(Object.keys(getTableColumns(passkeyTable)).toSorted()).toEqual(
    [
      "aaguid",
      "backedUp",
      "counter",
      "createdAt",
      "credentialID",
      "deviceType",
      "id",
      "name",
      "publicKey",
      "transports",
      "userId",
    ].toSorted(),
  );
  expect(getTableColumns(passkeyTable).credentialID.name).toBe("credential_id");
});
