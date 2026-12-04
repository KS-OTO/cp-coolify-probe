/**
 * 错误目录查询测试：只断言目录语义（空号/别名/可返回性），不断言生成物文本。
 */
import { describe, expect, it } from "bun:test";

import { ERROR_CATALOG, ERROR_CATALOG_SIZE, lookupError, lookupReturnableError } from "./errors";

describe("目录规模", () => {
  it("至少包含 CP 100 条以内与组织段 901", () => {
    expect(ERROR_CATALOG_SIZE).toBeGreaterThanOrEqual(100);
  });
});

describe("空号", () => {
  it("EC-28（reserved，历史 409）与 EC-71（httpStatus 空）都不可作为响应体", () => {
    expect(lookupError("EC-28")?.disposition).toBe("reserved");
    expect(lookupReturnableError("EC-28")).toBeUndefined();
    expect(lookupError("EC-71")?.httpStatus).toEqual([]);
    expect(lookupReturnableError("EC-71")).toBeUndefined();
  });
});

describe("可返回码", () => {
  it("EC-55 可返回且带 422，且不是端侧本地码", () => {
    const entry = lookupReturnableError("EC-55");
    expect(entry?.httpStatus).toContain(422);
    expect(entry?.clientSideOnly).toBe(false);
  });

  it("EC-901 是组织级兜底：503 且可重试", () => {
    const entry = lookupReturnableError("EC-901");
    expect(entry?.httpStatus).toEqual([503]);
    expect(entry?.retryable).toBe(true);
  });

  it("EC-43/EC-95 是端侧本地码：即使目录带 503 也不得作为响应体", () => {
    expect(lookupError("EC-43")?.clientSideOnly).toBe(true);
    expect(lookupError("EC-43")?.httpStatus).toEqual([503]);
    expect(lookupReturnableError("EC-43")).toBeUndefined();
    expect(lookupError("EC-95")?.clientSideOnly).toBe(true);
    expect(lookupReturnableError("EC-95")).toBeUndefined();
  });

  it("所有 clientSideOnly 条目一律拒绝返回", () => {
    const clientSideOnlyCodes = Object.values(ERROR_CATALOG)
      .filter((entry) => entry.clientSideOnly)
      .map((entry) => entry.code);
    expect(clientSideOnlyCodes.length).toBeGreaterThan(0);
    for (const code of clientSideOnlyCodes) {
      expect(lookupReturnableError(code)).toBeUndefined();
    }
  });
});

describe("未登记", () => {
  it("未登记码查不到（由信封层降级为 EC-901）", () => {
    expect(lookupError("EC-9999")).toBeUndefined();
    expect(lookupReturnableError("EC-9999")).toBeUndefined();
    expect(lookupError("NOT_A_CODE")).toBeUndefined();
  });
});
