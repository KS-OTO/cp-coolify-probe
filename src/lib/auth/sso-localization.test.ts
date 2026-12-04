import { expect, it } from "bun:test";

import { zhCNSso } from "./sso-localization";

it("SSO 中文文案覆盖官方核心键", () => {
  for (const key of ["providerList", "addProvider", "domainVerification", "saveProvider"]) {
    expect(zhCNSso).toHaveProperty(key);
    expect(zhCNSso[key as keyof typeof zhCNSso].length).toBeGreaterThan(0);
  }
});
