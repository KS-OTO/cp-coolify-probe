"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import type {
  DeviceAuthorizationAuthClient,
  DeviceAuthorizationLocalization,
} from "@better-auth-ui/core/plugins/device-authorization";
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react";
import {
  useApproveDevice,
  useDenyDevice,
  useVerifyDeviceCode,
} from "@better-auth-ui/react/plugins/device-authorization";
import { cn } from "cn";
import { useIntlayer } from "next-intlayer";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DEVICE_AUTHORIZATION_USER_CODE_LENGTH } from "@/lib/auth/device-authorization-config";
import { deviceAuthorizationPlugin } from "@/lib/auth/device-authorization-plugin";

export type DeviceApprovalProps = {
  className?: string | undefined;
  /** 服务端从 `?user_code=` 读出的预填短码 */
  initialUserCode?: string | undefined;
};

/** 页面状态机：输入 → 审批 → 终态（官方 `/device` 状态机镜像） */
type Phase = "input" | "review" | "approved" | "denied";

/** 已认领请求的展示信息（来自 GET /device 响应） */
type DeviceReviewInfo = {
  userCode: string;
  clientId: string | undefined;
  scope: string | undefined;
};

/** 审批页自增文案字典（intlayer `auth-device`） */
type DeviceCopy = Record<string, string>;

/** 归一化用户输入：仅保留字母数字、统一大写、截断到服务端短码长度 */
function normalizeUserCode(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, DEVICE_AUTHORIZATION_USER_CODE_LENGTH);
}

/**
 * 从 better-fetch 抛出的错误里提取服务端错误码。
 *
 * `BetterFetchError.error` 为响应体对象，body 形如
 * `{ error: "expired_token", error_description: "..." }`；兼容少数端点的
 * `{ code }` 形态与纯字符串消息。
 */
function readErrorCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  if ("error" in error) {
    const body = error.error;
    if (typeof body === "string") return body;
    if (body && typeof body === "object") {
      if ("error" in body && typeof body.error === "string") return body.error;
      if ("code" in body && typeof body.code === "string") return body.code;
    }
  }
  if ("message" in error && typeof error.message === "string") return error.message;
  return "";
}

/** 校验阶段错误：过期 / 无权限 / 网络失败 / 无效短码 */
function resolveVerifyError(code: string, copy: DeviceCopy, invalidMessage: string): string {
  if (code.includes("expired")) return copy.expiredCode ?? invalidMessage;
  if (code.includes("denied") || code.includes("unauthorized") || code.includes("forbidden")) {
    return copy.notAuthorized ?? invalidMessage;
  }
  return code.length > 0 ? invalidMessage : (copy.verifyCodeFailed ?? invalidMessage);
}

/** 审批/拒绝阶段错误：过期 / 无权限 / 已处理 / 通用失败 */
function resolveActionError(code: string, copy: DeviceCopy, failureMessage: string): string {
  if (code.includes("expired")) return copy.expiredCode ?? failureMessage;
  if (code.includes("denied") || code.includes("unauthorized") || code.includes("forbidden")) {
    return copy.notAuthorized ?? failureMessage;
  }
  if (code.includes("invalid_request") || code.includes("processed")) {
    return copy.alreadyProcessed ?? failureMessage;
  }
  return failureMessage;
}

/** 设备授权流程状态与副作用（组件渲染只消费返回值） */
function useDeviceAuthorizationFlow(
  client: DeviceAuthorizationAuthClient,
  initialUserCode: string | undefined,
) {
  const validate = useVerifyDeviceCode(client);
  const approve = useApproveDevice(client);
  const deny = useDenyDevice(client);
  const [code, setCode] = useState(() => normalizeUserCode(initialUserCode ?? ""));
  const [phase, setPhase] = useState<Phase>("input");
  const [review, setReview] = useState<DeviceReviewInfo | null>(null);
  const [verifyError, setVerifyError] = useState("");
  const [actionError, setActionError] = useState("");

  // 直接命中插件视图（未经页面守卫）时，从 URL 读取官方 `?user_code=` 预填
  useEffect(() => {
    if (initialUserCode) return;
    const fromUrl = new URLSearchParams(window.location.search).get("user_code");
    if (fromUrl) setCode(normalizeUserCode(fromUrl));
  }, [initialUserCode]);

  const updateCode = (value: string) => setCode(normalizeUserCode(value));

  const submitCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (code.length === 0) return;
    setVerifyError("");
    try {
      const result = await validate.mutateAsync({ query: { user_code: code } });
      const status = typeof result.status === "string" ? result.status : "pending";
      setReview({
        userCode: typeof result.user_code === "string" ? result.user_code : code,
        clientId: typeof result.client_id === "string" ? result.client_id : undefined,
        scope: typeof result.scope === "string" ? result.scope : undefined,
      });
      setPhase(status === "approved" ? "approved" : status === "denied" ? "denied" : "review");
    } catch (error) {
      setVerifyError(readErrorCode(error));
    }
  };

  const approveDevice = async () => {
    if (!review) return;
    setActionError("");
    try {
      await approve.mutateAsync({ userCode: review.userCode });
      setPhase("approved");
    } catch (error) {
      setActionError(readErrorCode(error));
    }
  };

  const denyDevice = async () => {
    if (!review) return;
    setActionError("");
    try {
      await deny.mutateAsync({ userCode: review.userCode });
      setPhase("denied");
    } catch (error) {
      setActionError(readErrorCode(error));
    }
  };

  return {
    code,
    updateCode,
    phase,
    review,
    verifyError,
    actionError,
    isVerifying: validate.isPending,
    isApproving: approve.isPending,
    isDenying: deny.isPending,
    submitCode,
    approveDevice,
    denyDevice,
  };
}

/** 短码输入表单 */
function DeviceCodeForm({
  code,
  updateCode,
  submitCode,
  isVerifying,
  error,
  localization,
}: {
  code: string;
  updateCode: (value: string) => void;
  submitCode: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  isVerifying: boolean;
  error: string;
  localization: DeviceAuthorizationLocalization;
}) {
  return (
    <form className="flex flex-col gap-4" onSubmit={submitCode}>
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      ) : null}
      <Field>
        <FieldLabel htmlFor="device-user-code">{localization.deviceCode}</FieldLabel>
        <Input
          id="device-user-code"
          name="user_code"
          value={code}
          onChange={(event) => updateCode(event.target.value)}
          autoComplete="one-time-code"
          spellCheck={false}
          maxLength={DEVICE_AUTHORIZATION_USER_CODE_LENGTH}
          inputMode="text"
          placeholder="ABCD2345"
          className="font-mono tracking-widest uppercase"
        />
      </Field>
      <Button
        type="submit"
        disabled={code.length !== DEVICE_AUTHORIZATION_USER_CODE_LENGTH || isVerifying}
      >
        {isVerifying ? <Spinner data-icon="inline-start" /> : null}
        {localization.continue}
      </Button>
    </form>
  );
}

/** 已认领请求的审批面板（client_id / scope / 状态 + approve/deny） */
function DeviceReviewPanel({
  review,
  email,
  error,
  isApproving,
  isDenying,
  onApprove,
  onDeny,
  localization,
  copy,
}: {
  review: DeviceReviewInfo;
  email: string;
  error: string;
  isApproving: boolean;
  isDenying: boolean;
  onApprove: () => Promise<void>;
  onDeny: () => Promise<void>;
  localization: DeviceAuthorizationLocalization;
  copy: DeviceCopy;
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm font-medium">{localization.approveDevice}</p>
      <p className="text-sm text-muted-foreground">{localization.approveDeviceDescription}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{copy.statusLabel}</dt>
        <dd>
          <Badge variant="secondary">{copy.statusPending}</Badge>
        </dd>
        <dt className="text-muted-foreground">{localization.signedInAs}</dt>
        <dd className="break-all">{email}</dd>
        <dt className="text-muted-foreground">{copy.clientIdLabel}</dt>
        <dd className="break-all font-mono text-xs">{review.clientId ?? copy.clientIdUnknown}</dd>
        <dt className="text-muted-foreground">{copy.scopeLabel}</dt>
        <dd className="break-all font-mono text-xs">{review.scope ?? copy.scopeEmpty}</dd>
      </dl>
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      ) : null}
      <div className="flex gap-2">
        <Button onClick={onApprove} disabled={isApproving || isDenying}>
          {isApproving ? <Spinner data-icon="inline-start" /> : null}
          {localization.approve}
        </Button>
        <Button variant="outline" onClick={onDeny} disabled={isApproving || isDenying}>
          {isDenying ? <Spinner data-icon="inline-start" /> : null}
          {localization.deny}
        </Button>
      </div>
    </div>
  );
}

/** 终态面板（已批准 / 已拒绝） */
function DeviceResultPanel({
  approved,
  localization,
}: {
  approved: boolean;
  localization: DeviceAuthorizationLocalization;
}) {
  return (
    <Alert>
      <AlertTitle>{approved ? localization.deviceApproved : localization.deviceDenied}</AlertTitle>
      <AlertDescription>
        {approved ? localization.deviceApprovedDescription : localization.deviceDeniedDescription}
      </AlertDescription>
    </Alert>
  );
}

/** 未登录引导（页面守卫兜底；正常路径由 page 重定向登录） */
function DeviceLoginPrompt({ copy, signInLink }: { copy: DeviceCopy; signInLink: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">{copy.loginRequiredTitle}</p>
      <FieldDescription>{copy.loginRequiredDescription}</FieldDescription>
      {signInLink}
    </div>
  );
}

/**
 * 设备授权审批视图（官方 deviceAuthorization 插件的站内视图）。
 *
 * 流程：读取 `?user_code=` 预填 → `GET /device` 认领（登录态下绑定 userId）
 * → 展示 client_id / scope / 状态 → approve / deny → 终态。
 * 所有网络错误按服务端错误码本地化（过期 / 已处理 / 无权限 / 无效短码）。
 *
 * @param props - 组件属性
 * @param props.className - 追加类名
 * @param props.initialUserCode - 服务端读取的预填短码
 * @returns 审批卡片
 */
export function DeviceApproval({ className, initialUserCode }: DeviceApprovalProps) {
  const { authClient, basePaths, localization, viewPaths, Link } = useAuth();
  const { localization: deviceLocalization } = useAuthPlugin(deviceAuthorizationPlugin);
  const copy = useIntlayer("auth-device") as unknown as DeviceCopy;
  const client = authClient as DeviceAuthorizationAuthClient;
  const session = useSession(client);
  const flow = useDeviceAuthorizationFlow(client, initialUserCode);

  const signedOut = !session.isPending && !session.data;
  const email = session.data?.user.email ?? "";
  const signInLink = (
    <Button asChild variant="outline">
      <Link href={`${basePaths.auth}/${viewPaths.auth.signIn}`}>{localization.auth.signIn}</Link>
    </Button>
  );

  let body: ReactNode;
  if (signedOut) {
    body = <DeviceLoginPrompt copy={copy} signInLink={signInLink} />;
  } else if (flow.phase === "approved" || flow.phase === "denied") {
    body = (
      <DeviceResultPanel approved={flow.phase === "approved"} localization={deviceLocalization} />
    );
  } else if (flow.phase === "review" && flow.review) {
    body = (
      <DeviceReviewPanel
        review={flow.review}
        email={email}
        error={
          flow.actionError
            ? resolveActionError(flow.actionError, copy, copy.approveFailed ?? "")
            : ""
        }
        isApproving={flow.isApproving}
        isDenying={flow.isDenying}
        onApprove={flow.approveDevice}
        onDeny={flow.denyDevice}
        localization={deviceLocalization}
        copy={copy}
      />
    );
  } else {
    body = (
      <DeviceCodeForm
        code={flow.code}
        updateCode={flow.updateCode}
        submitCode={flow.submitCode}
        isVerifying={flow.isVerifying}
        error={
          flow.verifyError
            ? resolveVerifyError(flow.verifyError, copy, deviceLocalization.invalidDeviceCode)
            : ""
        }
        localization={deviceLocalization}
      />
    );
  }

  return (
    <Card className={cn("w-full max-w-sm", className)}>
      <CardHeader>
        <CardTitle className="text-xl font-semibold">
          {deviceLocalization.deviceAuthorization}
        </CardTitle>
        <CardDescription>{deviceLocalization.deviceAuthorizationDescription}</CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
