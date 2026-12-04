/**
 * 查询阿里云短信最终投递回执（SendSms 是异步的，Code=OK 不代表已送达）。
 *
 * 用法：
 *   ALIYUN_SMS_ACCESS_KEY_ID=... ALIYUN_SMS_ACCESS_KEY_SECRET=... \
 *     bun scripts/sms-delivery-check.ts --phone 18228523819 --phone 15555307030
 *
 * 参数：`--phone` 可重复；`--date yyyyMMdd` 缺省为北京时间今天。
 * 退出码：0=最近一条成功/等待回执；1=最近一条失败；2=无记录/参数错误。
 */
import { queryAliyunSmsSendDetails, type AliyunSmsSendDetail } from "@/lib/sms/aliyun";

/** 命令行参数解析结果 */
export interface DeliveryCheckArgs {
  phones: string[];
  sendDate: string;
}

/**
 * 北京时间发送日期（阿里云按北京时间归档回执）。
 *
 * @param now - 当前时刻
 * @returns yyyyMMdd
 */
export function cstSendDate(now: Date): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");
}

/**
 * 解析参数。
 *
 * @param argv - 不含 node/bun 与脚本名的参数
 * @param now - 当前时刻（缺省日期用）
 * @returns 手机号与发送日期
 */
export function parseArgs(argv: readonly string[], now: Date = new Date()): DeliveryCheckArgs {
  const phones: string[] = [];
  let sendDate = cstSendDate(now);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--phone") {
      const value = argv[index + 1];
      if (!value) throw new Error("--phone 需要手机号");
      phones.push(value.replace(/\D/g, ""));
      index += 1;
    } else if (arg === "--date") {
      const value = argv[index + 1];
      if (!value || !/^\d{8}$/.test(value)) throw new Error("--date 需要 yyyyMMdd");
      sendDate = value;
      index += 1;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  if (phones.length === 0) throw new Error("至少提供一个 --phone");
  return { phones, sendDate };
}

/** 最近一条回执的判定结果 */
export interface DeliveryVerdict {
  status: "delivered" | "pending" | "failed" | "missing";
  errCode: string | null;
}

/**
 * 汇总最近一条回执。
 *
 * @param details - 回执明细（新→旧）
 * @returns 投递判定
 */
export function latestVerdict(details: readonly AliyunSmsSendDetail[]): DeliveryVerdict {
  const latest = details[0];
  if (!latest) return { status: "missing", errCode: null };
  if (latest.sendStatus === 3) return { status: "delivered", errCode: latest.errCode };
  if (latest.sendStatus === 2) return { status: "failed", errCode: latest.errCode };
  return { status: "pending", errCode: latest.errCode };
}

async function main(): Promise<void> {
  const accessKeyId = process.env.ALIYUN_SMS_ACCESS_KEY_ID ?? "";
  const accessKeySecret = process.env.ALIYUN_SMS_ACCESS_KEY_SECRET ?? "";
  if (!accessKeyId || !accessKeySecret) {
    console.error("缺少 ALIYUN_SMS_ACCESS_KEY_ID / ALIYUN_SMS_ACCESS_KEY_SECRET");
    process.exit(2);
  }
  const args = parseArgs(process.argv.slice(2));
  let failed = false;
  for (const phone of args.phones) {
    const { details } = await queryAliyunSmsSendDetails({
      credentials: { accessKeyId, accessKeySecret },
      phoneNumber: phone,
      sendDate: args.sendDate,
      ...(process.env.ALIYUN_SMS_ENDPOINT ? { endpoint: process.env.ALIYUN_SMS_ENDPOINT } : {}),
    });
    const verdict = latestVerdict(details);
    console.log(
      `${phone} ${args.sendDate} → ${verdict.status}${verdict.errCode ? ` (${verdict.errCode})` : ""}`,
    );
    for (const item of details.slice(0, 3)) {
      console.log(
        `  ${item.sendDate ?? "-"} sendStatus=${item.sendStatus} ${item.errCode ?? ""} ${item.content ?? ""}`,
      );
    }
    if (verdict.status === "missing" || verdict.status === "failed") failed = true;
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  }
}
