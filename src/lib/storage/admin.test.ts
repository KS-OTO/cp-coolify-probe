import { describe, expect, it } from "bun:test";

import { STORAGE_ADMIN_SCOPES } from "./admin";

describe("STORAGE_ADMIN_SCOPES", () => {
  it("只包含已接线的上传点", () => {
    expect(STORAGE_ADMIN_SCOPES).toEqual(["site-logo", "avatar", "document", "diagnostics"]);
  });
});
