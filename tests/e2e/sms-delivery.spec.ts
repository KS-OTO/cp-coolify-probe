/**
 * 短信**最终投递**验收（阿里云 SendSms 仅代表受理，送达以回执为准）。
 *
 * 运行前提（缺省跳过；测试号白名单按设计关闭，网关受理由 sms-management 覆盖）：
 *   E2E_SMS_EXPECT_DELIVERY=1（显式要求验证最终回执时）
 *   E2E_ALIYUN_SMS_ACCESS_KEY_ID / E2E_ALIYUN_SMS_ACCESS_KEY_SECRET
 *   E2E_SMS_DELIVERY_PHONES=18228523819,15555307030
 *   E2E_SMS_SEND_DATE?（yyyyMMdd，缺省北京时间今天）
 *
 * 失败含义：运营商/网关拒投（如 PORT_NOT_REGISTERED=测试号未在阿里云控制台登记），
 * 需在控制台把测试号加入签名/模板测试号码白名单后重跑。
 */
import { describe, expect, test } from "bun:test";

import { queryAliyunSmsSendDetails, type AliyunSmsSendDetail } from "../../src/lib/sms/aliyun";
import "../shared/e2e-env";

const accessKeyId = process.env.E2E_ALIYUN_SMS_ACCESS_KEY_ID ?? process.env.E2E_SMS_ACCESS_KEY_ID ?? "";
const accessKeySecret = process.env.E2E_ALIYUN_SMS_ACCESS_KEY_SECRET ?? process.env.E2E_SMS_ACCESS_KEY_SECRET ?? "";
const phones = (process.env.E2E_SMS_DELIVERY_PHONES ?? "")
  .split(",")
  .map((item) => item.replace(/\D/g, ""))
  .filter(Boolean);
const sendDate =
  process.env.E2E_SMS_SEND_DATE ?? new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");

const enabled =
  Boolean(accessKeyId && accessKeySecret && phones.length > 0) && process.env.E2E_SMS_EXPECT_DELIVERY === "1";

if (!enabled) {
  console.warn(
    "⏭️ 短信最终回执未启用：测试号白名单按设计关闭；网关受理由 sms-management.spec.ts（requestId）覆盖。需要回执时设 E2E_SMS_EXPECT_DELIVERY=1 并在阿里云控制台加白名单。",
  );
}

/** 最近一条回执的人类可读描述 */
function describeLatest(detail: AliyunSmsSendDetail): string {
  return `sendStatus=${detail.sendStatus} errCode=${detail.errCode ?? "-"} sendDate=${detail.sendDate ?? "-"}`;
}

describe.skipIf(!enabled)("短信最终投递回执", () => {
  for (const phone of phones) {
    test(`${phone} 最近一条短信已送达（非失败回执）`, async () => {
      // 回执异步：轮询到终态（3=成功 / 2=失败），最多 60s
      let latest: AliyunSmsSendDetail | undefined;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const { details } = await queryAliyunSmsSendDetails({
          credentials: { accessKeyId, accessKeySecret },
          phoneNumber: phone,
          sendDate,
        });
        expect(details.length, `${phone} 在 ${sendDate} 无发送记录`).toBeGreaterThan(0);
        latest = details[0]!;
        if (latest.sendStatus !== 1) break;
        await Bun.sleep(3000);
      }
      expect(latest?.sendStatus, `${phone} 未送达：${latest ? describeLatest(latest) : "无回执"}`).toBe(3);
    }, 90_000);
  }
});
