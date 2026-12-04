"use client";

import { useState } from "react";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ADMIN_DEFAULT_BAN_REASON } from "@/lib/auth/admin-constants";

/** 可选封禁时长（天；`0` = 永久） */
const BAN_DURATION_DAYS = [0, 1, 7, 30, 90, 365] as const;

/** 封禁入参（`banExpiresIn` 秒，永久的 undefined——不传即永久） */
export interface BanSubmitInput {
  banReason: string;
  banExpiresIn?: number;
}

/**
 * 封禁账号弹窗（原因 + 时长）。
 *
 * @remarks
 * 原因默认填入 `ADMIN_DEFAULT_BAN_REASON`（与服务端 `admin({ defaultBanReason })`
 * 同源常量），上限 256 字与契约 `banReason` 校验一致；时长按天选择，提交时
 * 换算为秒（契约 `banExpiresIn` 上限 365 天），`0` 天不传该字段 = 永久封禁。
 *
 * @param props - 开关、忙碌态、提交回调
 * @returns 封禁弹窗
 */
// oxlint-disable-next-line max-lines-per-function -- 封禁表单 JSX（原因/时长/说明）
export function BanUserDialog({
  open,
  busy,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: BanSubmitInput) => void;
}): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  const [reason, setReason] = useState(ADMIN_DEFAULT_BAN_REASON);
  const [days, setDays] = useState<string>("0");

  const submit = () => {
    const parsedDays = Number.parseInt(days, 10);
    const trimmed = reason.trim();
    onSubmit({
      banReason: trimmed.length > 0 ? trimmed : ADMIN_DEFAULT_BAN_REASON,
      ...(parsedDays > 0 ? { banExpiresIn: parsedDays * 86_400 } : {}),
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        void (!next && !busy && onOpenChange(false));
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{String(content.banAction)}</DialogTitle>
          <DialogDescription>{String(content.banConfirmDesc)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="ban-reason">{String(content.banReasonLabel)}</Label>
          <Input
            id="ban-reason"
            type="text"
            maxLength={256}
            value={reason}
            placeholder={String(content.banReasonPlaceholder)}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ban-duration">{String(content.banDurationLabel)}</Label>
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger id="ban-duration" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BAN_DURATION_DAYS.map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {value === 0
                    ? String(content.banDurationPermanent)
                    : String(content.banDurationDays).replace("{days}", String(value))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {String(content.cancel)}
          </Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={submit}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {String(content.confirm)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
