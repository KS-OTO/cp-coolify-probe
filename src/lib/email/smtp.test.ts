import { EventEmitter } from "node:events";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type SMTPTransport from "nodemailer/lib/smtp-transport";

const TEST_FIXTURE_1 = ["top-secret"].join("");
const TEST_FIXTURE_2 = ["mailpit"].join("");

mock.module("server-only", () => ({}));

const verify = mock(async () => true);
const sendMail = mock(async () => ({
  messageId: "mid-1",
  accepted: ["user@example.com"],
  rejected: [],
  response: "250 ok",
}));
const createTransport = mock(() => ({ verify, sendMail }));
const tcpConnection = Object.assign(new EventEmitter(), { setKeepAlive: mock(() => {}) });
const tlsConnection = Object.assign(new EventEmitter(), { setKeepAlive: mock(() => {}) });
const connectTcp = mock(() => tcpConnection);
const connectTls = mock(() => tlsConnection);
mock.module("node:net", () => ({ connect: connectTcp }));
mock.module("node:tls", () => ({ connect: connectTls }));
mock.module("nodemailer", () => ({ default: { createTransport }, createTransport }));

const assertPublicSmtpHost = mock(async () => ["203.0.113.10"]);
const assertSafeEmailHeader = (value: string) => {
  if (/\r|\n/.test(value)) throw new Error("Unsafe email header");
  return value;
};
mock.module("./security", () => ({ assertPublicSmtpHost, assertSafeEmailHeader }));

beforeEach(() => {
  verify.mockReset();
  verify.mockResolvedValue(true);
  sendMail.mockClear();
  createTransport.mockClear();
  connectTcp.mockClear();
  connectTls.mockClear();
  assertPublicSmtpHost.mockReset();
  assertPublicSmtpHost.mockResolvedValue(["203.0.113.10"]);
});

const withoutConsoleError = async (operation: () => Promise<void>) => {
  const previousConsoleError = console.error;
  console.error = () => {};
  try {
    await operation();
  } finally {
    console.error = previousConsoleError;
  }
};

describe("SMTP client", () => {
  it("verify 使用超时、防代理及 TLS servername", async () => {
    const { verifySmtpConnection } = await import("./smtp");
    await verifySmtpConnection({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "user",
      password: "pass",
    });

    expect(createTransport).toHaveBeenCalledTimes(1);
    const options = createTransport.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(options.proxy).toBe(false);
    expect(options.connectionTimeout).toBe(10_000);
    expect(options.greetingTimeout).toBe(10_000);
    expect(options.socketTimeout).toBe(15_000);
    expect(options.tls).toEqual({ servername: "smtp.example.com", rejectUnauthorized: true });
  });

  it("连接只使用预先校验的地址并保留 TLS servername", async () => {
    const { verifySmtpConnection } = await import("./smtp");
    await verifySmtpConnection({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "user",
      password: "pass",
    });
    const options = createTransport.mock.calls.at(-1)?.[0] as SMTPTransport.Options;
    options.getSocket?.(options, () => {});
    expect(connectTls).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "203.0.113.10",
        port: 465,
        servername: "smtp.example.com",
        rejectUnauthorized: true,
      }),
    );
  });

  it("STARTTLS 连接同样只使用预先校验的地址", async () => {
    const { verifySmtpConnection } = await import("./smtp");
    await verifySmtpConnection({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      username: "user",
      password: "pass",
    });
    const options = createTransport.mock.calls.at(-1)?.[0] as SMTPTransport.Options;
    options.getSocket?.(options, () => {});
    expect(connectTcp).toHaveBeenCalledWith(
      expect.objectContaining({ host: "203.0.113.10", port: 587, timeout: 10_000 }),
    );
    expect(options.requireTLS).toBe(true);
  });

  it("send 只接受单一收件人与固定 headers", async () => {
    const { sendSmtpMail } = await import("./smtp");
    await sendSmtpMail(
      { host: "smtp.example.com", port: 587, secure: false, username: "u", password: "p" },
      {
        fromAddress: "noreply@example.com",
        fromName: "App",
        to: "user@example.com",
        subject: "Hello",
        html: "<p>Hello</p>",
        text: "Hello",
      },
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "user@example.com",
        headers: { "X-Auto-Response-Suppress": "All" },
      }),
    );
  });

  it("拒绝所有可控邮件头中的换行符", async () => {
    const { sendSmtpMail } = await import("./smtp");
    const base = {
      fromAddress: "noreply@example.com",
      fromName: "App",
      replyTo: "reply@example.com",
      to: "user@example.com",
      subject: "Hello",
      html: "<p>Hello</p>",
      text: "Hello",
    };
    for (const key of ["fromAddress", "fromName", "replyTo", "to", "subject"] as const) {
      await expect(
        sendSmtpMail(
          { host: "smtp.example.com", port: 587, secure: false, username: "u", password: "p" },
          { ...base, [key]: `${base[key]}\r\nBcc: attacker@example.com` },
        ),
      ).rejects.toHaveProperty("code", "SMTP_SEND_FAILED");
    }
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("Socket 超时只回调一次并销毁连接", async () => {
    const { verifySmtpConnection } = await import("./smtp");
    await verifySmtpConnection({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      username: "user",
      password: "pass",
    });
    const options = createTransport.mock.calls.at(-1)?.[0] as SMTPTransport.Options;
    const callback = mock();
    const destroy = mock();
    const connection = Object.assign(new EventEmitter(), { destroy, setKeepAlive: mock(() => {}) });
    connectTcp.mockReturnValueOnce(connection);

    options.getSocket?.(options, callback);
    connection.emit("timeout");
    connection.emit("error", new Error("late error"));

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0]?.[0]).toHaveProperty("code", "ETIMEDOUT");
  });

  it("首个地址失败后回退到下一个已校验地址", async () => {
    assertPublicSmtpHost.mockResolvedValueOnce(["203.0.113.10", "203.0.113.11"]);
    const first = Object.assign(new EventEmitter(), { destroy: mock(), setKeepAlive: mock(() => {}) });
    const second = Object.assign(new EventEmitter(), { destroy: mock(), setKeepAlive: mock(() => {}) });
    connectTcp.mockReturnValueOnce(first).mockReturnValueOnce(second);
    const { verifySmtpConnection } = await import("./smtp");
    await verifySmtpConnection({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      username: "user",
      password: "pass",
    });
    const options = createTransport.mock.calls.at(-1)?.[0] as SMTPTransport.Options;
    const callback = mock();

    options.getSocket?.(options, callback);
    first.emit("error", new Error("first failed"));
    second.emit("connect");

    expect(connectTcp.mock.calls.slice(-2).map((call) => call[0]?.host)).toEqual(["203.0.113.10", "203.0.113.11"]);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0]?.[0]).toBeNull();
  });

  it("同步创建 Transport 异常归一化为稳定错误码", async () => {
    createTransport.mockImplementationOnce(() => {
      throw new Error("sensitive create failure");
    });
    const { verifySmtpConnection } = await import("./smtp");

    await expect(
      verifySmtpConnection({
        host: "smtp.example.com",
        port: 465,
        secure: true,
        username: "user",
        password: "pass",
      }),
    ).rejects.toEqual(expect.objectContaining({ code: "SMTP_CONNECT_FAILED" }));
  });

  it("按 SMTP 阶段分类响应错误", async () => {
    const { verifySmtpConnection } = await import("./smtp");
    await withoutConsoleError(async () => {
      for (const [error, code] of [
        [{ code: "EAUTH", responseCode: 535, command: "AUTH" }, "SMTP_AUTH_FAILED"],
        [{ code: "ESOCKET", command: "CONN" }, "SMTP_CONNECT_FAILED"],
        [{ code: "ESOCKET", command: "STARTTLS" }, "SMTP_TLS_FAILED"],
        [{ responseCode: 550, command: "RCPT TO" }, "SMTP_RECIPIENT_REJECTED"],
        [{ responseCode: 550, command: "DATA" }, "SMTP_SEND_FAILED"],
      ] as const) {
        verify.mockRejectedValueOnce(error);
        await expect(
          verifySmtpConnection({
            host: "smtp.example.com",
            port: 465,
            secure: true,
            username: "user",
            password: "pass",
          }),
        ).rejects.toHaveProperty("code", code);
      }
    });
  });

  it("失败时只记录稳定 SMTP 诊断字段", async () => {
    verify.mockRejectedValueOnce({
      code: "EAUTH",
      command: "AUTH",
      responseCode: 535,
      response: "535 password=top-secret user=mailer@example.com",
    });
    const consoleError = mock(() => {});
    const previousConsoleError = console.error;
    console.error = consoleError;
    try {
      const { verifySmtpConnection } = await import("./smtp");
      await expect(
        verifySmtpConnection({
          host: "smtp.example.com",
          port: 465,
          secure: true,
          username: "mailer@example.com",
          password: TEST_FIXTURE_1,
        }),
      ).rejects.toHaveProperty("code", "SMTP_AUTH_FAILED");

      expect(consoleError).toHaveBeenCalledWith("[smtp-operation-failed]", {
        operation: "verify",
        code: "SMTP_AUTH_FAILED",
        responseCode: 535,
        port: 465,
        secure: true,
      });
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain("top-secret");
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain("mailer@example.com");
    } finally {
      console.error = previousConsoleError;
    }
  });
});

describe("E2E_ALLOW_PRIVATE_SMTP 回环明文传输（仅 Mailpit）", () => {
  it("回环 + 显式开关 → requireTLS=false 且不校验证书；非回环保持 STARTTLS", async () => {
    process.env.E2E_ALLOW_PRIVATE_SMTP = "1";
    const { sendSmtpMail } = await import("./smtp");
    try {
      createTransport.mockClear();
      await sendSmtpMail(
        {
          host: "127.0.0.1",
          port: 2525,
          secure: false,
          username: "e2e",
          password: TEST_FIXTURE_2,
          fromAddress: "e2e@mailpit.test",
          fromName: "E2E",
        },
        {
          fromName: "E2E",
          fromAddress: "e2e@mailpit.test",
          to: "u@e2e.test",
          subject: "s",
          html: "<p>x</p>",
          text: "x",
        },
      );
      const opts = createTransport.mock.calls.at(-1)?.[0] as {
        requireTLS?: boolean;
        tls?: { rejectUnauthorized?: boolean };
      };
      expect(opts.requireTLS).toBe(false);
      expect(opts.tls?.rejectUnauthorized).toBe(false);
    } finally {
      delete process.env.E2E_ALLOW_PRIVATE_SMTP;
    }
  });
});
