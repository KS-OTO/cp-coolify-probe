import { describe, expect, it } from "bun:test";

import {
  createOrganizationColumnHelper,
  ORGANIZATION_TABLE_PAGE_SIZE,
  organizationTableFeatures,
  useOrganizationTable,
} from "./organization-table";

describe("organization-table", () => {
  it("默认分页大小为 10", () => {
    expect(ORGANIZATION_TABLE_PAGE_SIZE).toBe(10);
  });

  it("特性集覆盖排序/分页/筛选/选择/可见性", () => {
    expect(organizationTableFeatures.rowSortingFeature).toBeDefined();
    expect(organizationTableFeatures.rowPaginationFeature).toBeDefined();
    expect(organizationTableFeatures.rowSelectionFeature).toBeDefined();
    expect(organizationTableFeatures.columnVisibilityFeature).toBeDefined();
    expect(organizationTableFeatures.columnFilteringFeature).toBeDefined();
    expect(organizationTableFeatures.globalFilteringFeature).toBeDefined();
  });

  it("导出列工厂与表格 hook", () => {
    expect(typeof createOrganizationColumnHelper).toBe("function");
    expect(typeof useOrganizationTable).toBe("function");
  });
});
