import "server-only";
import { connect as connectTcp } from "node:net";
import { connect as connectTls } from "node:tls";

import { createTransport } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import type { SMTPTransportGetSocketCallback } from "nodemailer/lib/smtp-transport";

import { contractInput } from "@/lib/contract/input";

import { assertPublicSmtpHost, assertSafeEmailHeader } from "./security";

export interface SmtpConnectionInput {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
}

export interface SmtpMessageInput {
  fromAddress: string;
  fromName: string;
  replyTo?: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
}
export type SmtpDeliveryErrorCode =
  | "SMTP_DNS_FAILED"
  | "SMTP_CONNECT_FAILED"
  | "SMTP_TLS_FAILED"
  | "SMTP_AUTH_FAILED"
  | "SMTP_RECIPIENT_REJECTED"
  | "SMTP_SEND_FAILED";

export class SmtpDeliveryError extends Error {
  constructor(
    readonly code: SmtpDeliveryErrorCode,
    readonly responseCode?: number,
  ) {
    super(code);
    this.name = "SmtpDeliveryError";
  }
}

interface SmtpErrorShape {
  code?: unknown;
  command?: unknown;
  responseCode?: unknown;
}

function isSmtpErrorShape(error: unknown): error is SmtpErrorShape {
  return typeof error === "object" && error !== null;
}

function includesAny(value: string | undefined, expected: readonly string[]): boolean {
  if (value === undefined) return false;
  // value 已确认非 undefined；显式转 string 语义（子串匹配，非数组查找——
  // 让静态检查识别为字符串，避免误判为循环内数组扫描）
  const text = value;
  return expected.some((candidate) => text.includes(candidate));
}

function isAuthError(code: string | undefined, command: string | undefined): boolean {
  return code === "EAUTH" || command === "AUTH";
}

function isTlsError(code: string | undefined, command: string | undefined): boolean {
  return includesAny(code, ["TLS", "CERT"]) || includesAny(command, ["TLS", "STARTTLS"]);
}

function isConnectionError(code: string | undefined, command: string | undefined): boolean {
  return (
    includesAny(code, ["CONN", "SOCKET", "TIMEDOUT", "REFUSED", "RESET", "HOSTUNREACH"]) ||
    command === "CONN"
  );
}

function classifySmtpError(error: SmtpErrorShape): SmtpDeliveryErrorCode {
  const code = typeof error.code === "string" ? error.code.toUpperCase() : undefined;
  const command = typeof error.command === "string" ? error.command.toUpperCase() : undefined;
  const responseCode = typeof error.responseCode === "number" ? error.responseCode : undefined;
  const classifiers: readonly [boolean, SmtpDeliveryErrorCode][] = [
    [isAuthError(code, command), "SMTP_AUTH_FAILED"],
    [isTlsError(code, command), "SMTP_TLS_FAILED"],
    [command?.startsWith("RCPT") === true, "SMTP_RECIPIENT_REJECTED"],
    [code === "EDNS", "SMTP_DNS_FAILED"],
    [isConnectionError(code, command), "SMTP_CONNECT_FAILED"],
    [(responseCode ?? 0) >= 500 && !command, "SMTP_RECIPIENT_REJECTED"],
  ];
  return classifiers.find(([matches]) => matches)?.[1] ?? "SMTP_SEND_FAILED";
}

function normalizeSmtpError(error: unknown): SmtpDeliveryError {
  if (error instanceof SmtpDeliveryError) return error;
  if (!isSmtpErrorShape(error)) return new SmtpDeliveryError("SMTP_SEND_FAILED");
  const responseCode = typeof error.responseCode === "number" ? error.responseCode : undefined;
  return new SmtpDeliveryError(classifySmtpError(error), responseCode);
}

function reportSmtpFailure(
  operation: "verify" | "send",
  input: SmtpConnectionInput,
  error: SmtpDeliveryError,
): void {
  console.error("[smtp-operation-failed]", {
    operation,
    code: error.code,
    ...(error.responseCode === undefined ? {} : { responseCode: error.responseCode }),
    port: input.port,
    secure: input.secure,
  });
}

function createValidatedSocket(
  input: SmtpConnectionInput,
  addresses: readonly string[],
  timeoutMs: number,
  callback: SMTPTransportGetSocketCallback,
): void {
  let nextAddress = 0;
  let completed = false;
  const finish: SMTPTransportGetSocketCallback = (error, socketOptions) => {
    if (completed) return;
    completed = true;
    callback(error, socketOptions);
  };
  const connectNext = (lastError?: Error) => {
    const address = addresses[nextAddress++];
    if (!address) {
      finish(lastError ?? new Error("No public SMTP addresses"), false);
      return;
    }
    const connection = input.secure
      ? connectTls({
          host: address,
          port: input.port,
          servername: input.host,
          rejectUnauthorized: true,
          timeout: timeoutMs,
        })
      : connectTcp({ host: address, port: input.port, timeout: timeoutMs });
    const successEvent = input.secure ? "secureConnect" : "connect";
    const cleanup = () => {
      connection.removeListener("error", onFailure);
      connection.removeListener("timeout", onTimeout);
      connection.removeListener(successEvent, onSuccess);
    };
    const onFailure = (error: Error) => {
      cleanup();
      connection.on("error", () => undefined);
      connection.destroy();
      connectNext(error);
    };
    const onTimeout = () => {
      onFailure(
        Object.assign(new Error("SMTP socket connection timed out"), { code: "ETIMEDOUT" }),
      );
    };
    const onSuccess = () => {
      cleanup();
      finish(null, input.secure ? { connection, secured: true } : { connection });
    };
    connection.once("error", onFailure);
    connection.once("timeout", onTimeout);
    connection.once(successEvent, onSuccess);
  };
  connectNext();
}
async function createSmtpTransport(input: SmtpConnectionInput) {
  let addresses: string[];
  try {
    addresses = await assertPublicSmtpHost(input.host);
  } catch {
    throw new SmtpDeliveryError("SMTP_DNS_FAILED");
  }
  if (addresses.length === 0) throw new SmtpDeliveryError("SMTP_DNS_FAILED");
  const timeoutMs = 10_000;
  // E2E 逃生门（与 security.assertPublicSmtpHost 同一开关）：Mailpit 本地 sink 无 TLS，
  // 回环地址允许明文；生产/真实私网仍强制 STARTTLS + 证书校验。
  const e2eLoopback =
    process.env.E2E_ALLOW_PRIVATE_SMTP === "1" &&
    (input.host === "127.0.0.1" || input.host === "::1" || input.host === "localhost");
  try {
    return createTransport(
      contractInput<SMTPTransport.Options>({
        host: input.host,
        port: input.port,
        secure: input.secure,
        requireTLS: e2eLoopback ? false : !input.secure,
        auth: { user: input.username, pass: input.password },
        proxy: false,
        connectionTimeout: timeoutMs,
        greetingTimeout: timeoutMs,
        socketTimeout: 15_000,
        tls: { servername: input.host, rejectUnauthorized: !e2eLoopback },
        getSocket: (_options: SMTPTransport.Options, callback: SMTPTransportGetSocketCallback) => {
          createValidatedSocket(input, addresses, timeoutMs, callback);
        },
      }),
    ); // nodemailer 10 类型重构：getSocket/proxy 形状不再重叠，边界一次性收窄
  } catch (error) {
    if (error instanceof SmtpDeliveryError) throw error;
    throw new SmtpDeliveryError("SMTP_CONNECT_FAILED");
  }
}

/** 验证 SMTP 握手与认证。 */
export async function verifySmtpConnection(input: SmtpConnectionInput): Promise<void> {
  const transport = await createSmtpTransport(input);
  try {
    await transport.verify();
  } catch (error) {
    const normalized = normalizeSmtpError(error);
    reportSmtpFailure("verify", input, normalized);
    throw normalized;
  } finally {
    transport.close?.();
  }
}

/** 发送单封 HTML + text multipart 邮件。 */
export async function sendSmtpMail(connection: SmtpConnectionInput, message: SmtpMessageInput) {
  const transport = await createSmtpTransport(connection);
  try {
    return await transport.sendMail({
      from: {
        name: assertSafeEmailHeader(message.fromName),
        address: assertSafeEmailHeader(message.fromAddress),
      },
      to: assertSafeEmailHeader(message.to),
      replyTo: message.replyTo ? assertSafeEmailHeader(message.replyTo) : undefined,
      subject: assertSafeEmailHeader(message.subject),
      html: message.html,
      text: message.text,
      disableFileAccess: true,
      disableUrlAccess: true,
      headers: { "X-Auto-Response-Suppress": "All" },
    });
  } catch (error) {
    const normalized = normalizeSmtpError(error);
    reportSmtpFailure("send", connection, normalized);
    throw normalized;
  } finally {
    transport.close?.();
  }
}
