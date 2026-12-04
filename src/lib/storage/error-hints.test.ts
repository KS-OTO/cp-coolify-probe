import { describe, expect, it } from "bun:test";

import { describeStorageFailure } from "./error-hints";

describe("describeStorageFailure", () => {
  it("识别 OSS 公开 ACL 拒绝", () => {
    expect(describeStorageFailure("Put public object acl is not allowed")).toContain("阻止公共访问");
  });

  it("识别鉴权失败", () => {
    expect(describeStorageFailure("SignatureDoesNotMatch")).toContain("鉴权失败");
    expect(describeStorageFailure("InvalidAccessKeyId")).toContain("鉴权失败");
  });

  it("识别桶不存在、时间偏差与网络错误", () => {
    expect(describeStorageFailure("NoSuchBucket")).toContain("存储桶不存在");
    expect(describeStorageFailure("RequestTimeTooSkewed")).toContain("时间偏差");
    expect(describeStorageFailure("fetch failed")).toContain("无法连接");
    expect(describeStorageFailure("getaddrinfo ENOTFOUND example.com")).toContain("无法连接");
  });

  it("未命中返回 null", () => {
    expect(describeStorageFailure("boom")).toBeNull();
  });
});
