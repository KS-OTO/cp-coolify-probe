import { describe, expect, it, mock } from "bun:test";

import { routeChangeHandler } from "./storage-settings-cards";

describe("storage-settings-cards routeChangeHandler", () => {
  it("local 映射 null，其它保留 backendId", () => {
    const onChange = mock(() => {});
    routeChangeHandler("avatar", onChange)("local");
    routeChangeHandler("avatar", onChange)("b1");
    expect(onChange.mock.calls).toEqual([
      ["avatar", null],
      ["avatar", "b1"],
    ]);
  });
});
