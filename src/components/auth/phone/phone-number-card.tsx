"use client";

import { useEffect, useState } from "react";

import type { PhoneNumberAuthClient } from "@better-auth-ui/core/plugins/phone-number";
import { useAuth, useSession } from "@better-auth-ui/react";
import {
  useSendPhoneNumberOtp,
  useVerifyPhoneNumber,
} from "@better-auth-ui/react/plugins/phone-number";
import { cn } from "cn";
import { useIntlayer } from "next-intlayer";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** 验证码位数（与服务端 `PHONE_OTP_LENGTH` 同口径） */
const PHONE_CODE_LENGTH = 6;

/** 重发冷却秒数（客户端节流；服务端仍以 better-auth 限流为准） */
const RESEND_COOLDOWN_SECONDS = 60;

/** 字典类型（intlayer 构建产物生成） */
type PhoneContent = ReturnType<typeof useIntlayer<"auth-phone">>;

/** 官方错误码 → 字典键（未识别码回落通用文案，不透传服务端原文） */
const ERROR_KEY_BY_CODE: Readonly<Record<string, keyof PhoneContent>> = {
  INVALID_OTP: "errInvalidCode",
  OTP_EXPIRED: "errExpired",
  OTP_NOT_FOUND: "errExpired",
  TOO_MANY_ATTEMPTS: "errTooManyAttempts",
  INVALID_PHONE_NUMBER: "errInvalidPhone",
  PHONE_NUMBER_EXIST: "errPhoneExists",
  SEND_OTP_NOT_IMPLEMENTED: "errChannelUnavailable",
  SMS_NO_ACTIVE_PROVIDER: "errChannelUnavailable",
};

/** 服务端返回的号码可能带 `+86` 前缀：展示与提交统一为 11 位 */
function toLocalNumber(raw: string): string {
  return raw.replace(/[\s\-()+]/g, "").replace(/^86(?=1\d{10}$)/, "");
}

/** 提交前本地校验（与服务端 phoneNumberValidator 同口径） */
function isLocalMobile(value: string): boolean {
  return /^1[3-9]\d{9}$/.test(value);
}

/** 从会话用户读取已绑定手机号（未注册字段时按未绑定处理） */
function readBoundPhone(user: unknown): string | null {
  if (typeof user !== "object" || user === null || !("phoneNumber" in user)) return null;
  const value: unknown = user.phoneNumber;
  return typeof value === "string" && value.length > 0 ? toLocalNumber(value) : null;
}

/** 从 BetterFetchError 读取官方错误码（`error.error.code` 两跳） */
function readErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("error" in error)) return null;
  const inner: unknown = error.error;
  if (typeof inner !== "object" || inner === null || !("code" in inner)) return null;
  return typeof inner.code === "string" ? inner.code : null;
}

/** 错误 → 本地化文案 */
function errorMessage(content: PhoneContent, error: unknown): string {
  const key = ERROR_KEY_BY_CODE[readErrorCode(error) ?? ""];
  return String(key ? content[key] : content.errGeneric);
}

/** 绑定流程阶段：idle 展示态 / input 输入号码 / code 输入验证码 */
type BindStage = "idle" | "input" | "code";

/**
 * 手机号绑定/换绑表单状态机。
 *
 * 只消费官方端点：`phoneNumber.sendOtp` 发码、`phoneNumber.verify`
 * （`updatePhoneNumber: true`）绑定到当前会话用户——绝不创建新会话。
 *
 * @returns 阶段、表单值、反馈与操作函数
 */
function usePhoneNumberBinding(authClient: PhoneNumberAuthClient) {
  const content = useIntlayer("auth-phone");
  const { data: session } = useSession(authClient);
  const boundNumber = readBoundPhone(session?.user);

  const [stage, setStage] = useState<BindStage>("idle");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [code, setCode] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(
    null,
  );
  const [cooldown, setCooldown] = useState(0);

  const sendOtp = useSendPhoneNumberOtp(authClient);
  const verify = useVerifyPhoneNumber(authClient);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const start = () => {
    setPhoneNumber("");
    setCode("");
    setFeedback(null);
    setStage("input");
  };

  const cancel = () => {
    setStage("idle");
    setCode("");
    setFeedback(null);
  };

  const submitPhone = async () => {
    if (!isLocalMobile(phoneNumber)) {
      setFeedback({ tone: "error", text: String(content.errInvalidPhone) });
      return;
    }
    setFeedback(null);
    try {
      await sendOtp.mutateAsync({ phoneNumber });
      setStage("code");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setFeedback({ tone: "success", text: String(content.codeSent) });
    } catch (error) {
      setFeedback({ tone: "error", text: errorMessage(content, error) });
    }
  };

  const submitCode = async () => {
    if (code.length !== PHONE_CODE_LENGTH) {
      setFeedback({ tone: "error", text: String(content.errInvalidCode) });
      return;
    }
    setFeedback(null);
    try {
      // updatePhoneNumber: true —— 绑定到当前会话用户，不签发新会话
      await verify.mutateAsync({ phoneNumber, code, updatePhoneNumber: true });
      setStage("idle");
      setCode("");
      setPhoneNumber("");
      setFeedback({ tone: "success", text: String(content.bound) });
    } catch (error) {
      setFeedback({ tone: "error", text: errorMessage(content, error) });
    }
  };

  return {
    content,
    boundNumber,
    stage,
    phoneNumber,
    setPhoneNumber,
    code,
    setCode,
    feedback,
    cooldown,
    pending: sendOtp.isPending || verify.isPending,
    start,
    cancel,
    submitPhone,
    submitCode,
  };
}

/** 手机号绑定卡片属性 */
export interface PhoneNumberCardProps {
  className?: string;
}

/**
 * 设置页手机号卡片：展示当前绑定状态，提供绑定/换绑流程（发送验证码 → 校验）。
 *
 * @param props - 组件属性
 * @param props.className - 附加样式类
 * @returns 卡片 JSX
 */
export function PhoneNumberCard({ className }: PhoneNumberCardProps) {
  const { authClient } = useAuth<PhoneNumberAuthClient>();
  const {
    content,
    boundNumber,
    stage,
    phoneNumber,
    setPhoneNumber,
    code,
    setCode,
    feedback,
    cooldown,
    pending,
    start,
    cancel,
    submitPhone,
    submitCode,
  } = usePhoneNumberBinding(authClient);

  const sendLabel =
    cooldown > 0 ? `${String(content.resend)} (${cooldown})` : String(content.sendCode);

  return (
    <Card className={cn("gap-4", className)}>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{content.title}</h3>
          <p className="text-muted-foreground text-sm">{content.description}</p>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">{content.currentLabel}</span>
            <span className="font-mono text-sm">{boundNumber ?? String(content.notBound)}</span>
          </div>
          {boundNumber ? (
            <Badge variant="secondary">{content.verified}</Badge>
          ) : (
            <Badge variant="outline">{content.unverified}</Badge>
          )}
        </div>

        {stage === "idle" ? (
          <Button className="self-start" size="sm" onClick={start}>
            {boundNumber ? content.changePhone : content.bindTitle}
          </Button>
        ) : null}

        {stage !== "idle" ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void (stage === "input" ? submitPhone() : submitCode());
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="phone-number-input">{content.phoneLabel}</Label>
              <div className="flex gap-2">
                <Input
                  id="phone-number-input"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={11}
                  placeholder={String(content.phonePlaceholder)}
                  value={phoneNumber}
                  disabled={stage === "code" || pending}
                  onChange={(event) => setPhoneNumber(toLocalNumber(event.target.value))}
                />
                {stage === "input" ? (
                  <Button type="submit" disabled={pending || cooldown > 0}>
                    {pending ? content.sending : sendLabel}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending || cooldown > 0}
                    onClick={() => void submitPhone()}
                  >
                    {sendLabel}
                  </Button>
                )}
              </div>
            </div>

            {stage === "code" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="phone-code-input">{content.codeLabel}</Label>
                <Input
                  id="phone-code-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={PHONE_CODE_LENGTH}
                  placeholder={String(content.codePlaceholder)}
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                />
              </div>
            ) : null}

            <div className="flex gap-2">
              {stage === "code" ? (
                <Button type="submit" size="sm" disabled={pending}>
                  {pending ? content.verifying : content.verify}
                </Button>
              ) : null}
              <Button type="button" size="sm" variant="ghost" onClick={cancel}>
                {content.cancel}
              </Button>
            </div>
          </form>
        ) : null}

        {feedback ? (
          <p
            role="status"
            className={cn(
              "text-sm",
              feedback.tone === "error" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {feedback.text}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
