/**
 * 阿里云短信签名与发送器测试（零网络）。
 *
 * 关键断言：官方《V3 版本请求体 & 签名机制》文档给出的已知向量
 * （AccessKeyId/Secret、nonce、date、RunInstances 示例）必须复现出文档签名
 * `06563a9e1b43f5dfe96b81484da74bceab24a1d853912eee15083a6f0f3283c0`——
 * 签名算法任何一处偏差都会在此处失败，避免把错误签名发到生产。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const assertPublicSmtpHost = mock(async () => ["203.0.113.10"]);
mock.module("@/lib/email/security", () => ({ assertPublicSmtpHost }));

const {
  assertSmsEndpoint,
  buildCanonicalQueryString,
  normalizeEndpoint,
  percentEncode,
  queryAliyunSmsSendDetails,
  sendAliyunSms,
  signAliyunRequest,
} = await import("./aliyun");
const { SmsDeliveryError } = await import("./domain");

/** 官方文档向量（签名机制页「验证你的签名实现」） */
const DOC_VECTOR = {
  credentials: { accessKeyId: "YourAccessKeyId", accessKeySecret: "YourAccessKeySecret" },
  endpoint: "ecs.cn-shanghai.aliyuncs.com",
  method: "POST" as const,
  params: {
    RegionId: "cn-shanghai",
    ImageId: "win2019_1809_x64_dtc_zh-cn_40G_alibase_20230811.vhd",
  },
  action: "RunInstances",
  version: "2014-05-26",
  now: new Date("2023-10-26T10:22:32Z"),
  nonce: "3156853299f313e23d1673dc12e1703d",
};

const DOC_SIGNATURE = "06563a9e1b43f5dfe96b81484da74bceab24a1d853912eee15083a6f0f3283c0";

/** 成功响应体（阿里云 SendSms 成功形状） */
const OK_BODY = JSON.stringify({
  Code: "OK",
  Message: "OK",
  RequestId: "req-1",
  BizId: "biz-1",
});

/** 构造一次可断言的发送入参 */
function sendInput(fetchImpl: typeof fetch) {
  return {
    credentials: { accessKeyId: "ak", accessKeySecret: "sk" },
    endpoint: "dysmsapi.aliyuncs.com",
    method: "POST" as const,
    phoneNumber: "18200000000",
    signName: "测试签名",
    templateCode: "SMS_1",
    code: "123456",
    now: new Date("2026-01-01T00:00:00Z"),
    nonce: "nonce-1",
    fetchImpl,
  };
}

describe("percentEncode", () => {
  it("仅保留 RFC3986 unreserved 字符，空格与 !'()* 全部转义", () => {
    expect(percentEncode("a b")).toBe("a%20b");
    expect(percentEncode("a*b")).toBe("a%2Ab");
    expect(percentEncode("a'b(c)d!e")).toBe("a%27b%28c%29d%21e");
    expect(percentEncode("A-z_0.9~")).toBe("A-z_0.9~");
    expect(percentEncode("签名")).toBe("%E7%AD%BE%E5%90%8D");
  });
});

describe("buildCanonicalQueryString", () => {
  it("按参数名升序并逐值编码", () => {
    expect(buildCanonicalQueryString({ B: "2", A: "1 2" })).toBe("A=1%202&B=2");
    expect(buildCanonicalQueryString({})).toBe("");
  });
});

describe("normalizeEndpoint", () => {
  it("只接受主机名（可带端口），拒绝协议/路径/查询", () => {
    expect(normalizeEndpoint("Dysmsapi.aliyuncs.com")).toBe("dysmsapi.aliyuncs.com");
    expect(normalizeEndpoint(" sms.internal:8443 ")).toBe("sms.internal:8443");
    expect(normalizeEndpoint("https://dysmsapi.aliyuncs.com")).toBeNull();
    expect(normalizeEndpoint("dysmsapi.aliyuncs.com/path")).toBeNull();
    expect(normalizeEndpoint("dysmsapi.aliyuncs.com?x=1")).toBeNull();
    expect(normalizeEndpoint("")).toBeNull();
  });
});

describe("assertSmsEndpoint", () => {
  it("默认端点跳过 DNS 复查；自定义端点必须解析到公网地址", async () => {
    expect(await assertSmsEndpoint("dysmsapi.aliyuncs.com")).toBe("dysmsapi.aliyuncs.com");
    expect(assertPublicSmtpHost).not.toHaveBeenCalled();
    assertPublicSmtpHost.mockRejectedValueOnce(new Error("private"));
    await expect(assertSmsEndpoint("sms.example.com")).rejects.toMatchObject({
      code: "SMS_ENDPOINT_INVALID",
    });
    assertPublicSmtpHost.mockResolvedValueOnce(["203.0.113.10"]);
    expect(await assertSmsEndpoint("sms.example.com")).toBe("sms.example.com");
  });

  it("非法端点直接拒绝", async () => {
    await expect(assertSmsEndpoint("https://x/y")).rejects.toBeInstanceOf(SmsDeliveryError);
  });
});

describe("signAliyunRequest（官方已知向量）", () => {
  const signed = signAliyunRequest(DOC_VECTOR);

  it("复现官方文档签名", () => {
    expect(signed.headers.authorization).toBe(
      `ACS3-HMAC-SHA256 Credential=YourAccessKeyId,SignedHeaders=host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,Signature=${DOC_SIGNATURE}`,
    );
  });

  it("URL 使用 canonical query 原文且端点固定 https", () => {
    expect(signed.url).toBe(
      "https://ecs.cn-shanghai.aliyuncs.com/?ImageId=win2019_1809_x64_dtc_zh-cn_40G_alibase_20230811.vhd&RegionId=cn-shanghai",
    );
  });

  it("公共头齐备（空 body 摘要为 e3b0c44…）", () => {
    expect(signed.headers["x-acs-action"]).toBe("RunInstances");
    expect(signed.headers["x-acs-version"]).toBe("2014-05-26");
    expect(signed.headers["x-acs-date"]).toBe("2023-10-26T10:22:32Z");
    expect(signed.headers["x-acs-signature-nonce"]).toBe("3156853299f313e23d1673dc12e1703d");
    expect(signed.headers["x-acs-content-sha256"]).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    // 不手工设置 host（fetch 禁止），但仍参与签名
    expect(signed.headers.host).toBeUndefined();
  });

  it("缺凭据或端点非法时抛稳定错误码", () => {
    expect(() => signAliyunRequest({ ...DOC_VECTOR, credentials: { accessKeyId: "", accessKeySecret: "" } })).toThrow(
      SmsDeliveryError,
    );
    expect(() => signAliyunRequest({ ...DOC_VECTOR, endpoint: "https://x" })).toThrow(SmsDeliveryError);
  });
});

describe("sendAliyunSms", () => {
  it("发送成功返回 requestId/bizId，并按官方参数名传参", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(OK_BODY, { status: 200 });
    }) as unknown as typeof fetch;

    const result = await sendAliyunSms(sendInput(fetchImpl));
    expect(result).toEqual({ requestId: "req-1", bizId: "biz-1" });
    expect(calls[0]?.url).toContain("PhoneNumbers=18200000000");
    expect(calls[0]?.url).toContain("TemplateCode=SMS_1");
    expect(decodeURIComponent(calls[0]?.url ?? "")).toContain('TemplateParam={"code":"123456"}');
    expect(calls[0]?.init.redirect).toBe("error");
    expect(calls[0]?.init.headers).toMatchObject({ accept: "application/json" });
  });

  it("供应商错误码映射为稳定码并保留原始码", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ Code: "isv.BUSINESS_LIMIT_CONTROL", Message: "limit" }), {
        status: 200,
      })) as unknown as typeof fetch;

    const error = await sendAliyunSms(sendInput(fetchImpl)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SmsDeliveryError);
    expect((error as InstanceType<typeof SmsDeliveryError>).code).toBe("SMS_RATE_LIMITED");
    expect((error as InstanceType<typeof SmsDeliveryError>).providerCode).toBe("isv.BUSINESS_LIMIT_CONTROL");
  });

  it("号码非法码 → SMS_INVALID_PHONE", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ Code: "isv.MOBILE_NUMBER_ILLEGAL" }), {
        status: 200,
      })) as unknown as typeof fetch;
    await expect(sendAliyunSms(sendInput(fetchImpl))).rejects.toMatchObject({
      code: "SMS_INVALID_PHONE",
    });
  });

  it("网络异常 → SMS_NETWORK_FAILED", async () => {
    const fetchImpl = (async () => {
      throw new Error("boom");
    }) as unknown as typeof fetch;
    await expect(sendAliyunSms(sendInput(fetchImpl))).rejects.toMatchObject({
      code: "SMS_NETWORK_FAILED",
    });
  });

  it("响应非 JSON → SMS_RESPONSE_INVALID", async () => {
    const fetchImpl = (async () => new Response("<html>oops</html>", { status: 200 })) as unknown as typeof fetch;
    await expect(sendAliyunSms(sendInput(fetchImpl))).rejects.toMatchObject({
      code: "SMS_RESPONSE_INVALID",
    });
  });

  it("HTTP 非 2xx 且无 Code → SMS_NETWORK_FAILED", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ Message: "bad gateway" }), {
        status: 502,
      })) as unknown as typeof fetch;
    await expect(sendAliyunSms(sendInput(fetchImpl))).rejects.toMatchObject({
      code: "SMS_NETWORK_FAILED",
    });
  });
});

describe("queryAliyunSmsSendDetails", () => {
  const credentials = { accessKeyId: "ak", accessKeySecret: "sk" };
  const queryInput = (fetchImpl: typeof fetch) => ({
    credentials,
    phoneNumber: "18228523819",
    sendDate: "20261103",
    fetchImpl,
  });

  it("解析成功/失败回执明细，并按官方参数查询", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify({
          Code: "OK",
          RequestId: "req-detail",
          TotalCount: 2,
          SmsSendDetailDTOs: {
            SmsSendDetailDTO: [
              {
                PhoneNum: "18228523819",
                SendStatus: 2,
                ErrCode: "PORT_NOT_REGISTERED",
                Content: "【社区守望】验证码",
                SendDate: "2026-11-03 13:24:38",
                ReceiveDate: "2026-11-03 13:26:04",
                TemplateCode: "SMS_1",
              },
              { PhoneNum: "18228523819", SendStatus: 3, ErrCode: "DELIVERED", Content: null },
            ],
          },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const result = await queryAliyunSmsSendDetails(queryInput(fetchImpl));
    expect(result.requestId).toBe("req-detail");
    expect(result.details).toHaveLength(2);
    expect(result.details[0]).toMatchObject({ sendStatus: 2, errCode: "PORT_NOT_REGISTERED" });
    expect(result.details[1]).toMatchObject({ sendStatus: 3, content: null, errCode: "DELIVERED" });
    expect(decodeURIComponent(calls[0] ?? "")).toContain("PhoneNumber=18228523819");
    expect(decodeURIComponent(calls[0] ?? "")).toContain("SendDate=20261103");
  });

  it("供应商错误/网络异常抛稳定错误码", async () => {
    const providerError = (async () =>
      new Response(JSON.stringify({ Code: "isv.INVALID_PARAMETERS" }), {
        status: 400,
      })) as unknown as typeof fetch;
    await expect(queryAliyunSmsSendDetails(queryInput(providerError))).rejects.toMatchObject({
      code: "SMS_PROVIDER_REJECTED",
      providerCode: "isv.INVALID_PARAMETERS",
    });

    const networkError = (async () => {
      throw new Error("boom");
    }) as unknown as typeof fetch;
    await expect(queryAliyunSmsSendDetails(queryInput(networkError))).rejects.toMatchObject({
      code: "SMS_NETWORK_FAILED",
    });
  });

  it("明细缺失时返回空数组", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ Code: "OK", RequestId: "r" }), { status: 200 })) as unknown as typeof fetch;
    const result = await queryAliyunSmsSendDetails(queryInput(fetchImpl));
    expect(result).toEqual({ requestId: "r", details: [] });
  });
});
