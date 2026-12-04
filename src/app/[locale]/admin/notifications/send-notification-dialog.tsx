"use client";

import { useState } from "react";
/**
 * 「发送通知」弹窗的 UI 层（字段、受众/级别单选、底部按钮）。
 *
 * 逻辑（校验、受众解析、角色/用户目录加载、提交）在同目录
 * `send-notification-form.ts`，本文件只负责渲染与本地开关状态。
 */

import { Send } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { displayText } from "@/lib/text";

import {
  AUDIENCE_KINDS,
  BODY_MAX,
  LEVELS,
  TITLE_MAX,
  audienceLabel,
  canSubmit,
  isAudienceKind,
  isLevel,
  levelLabel,
  useSendFormController,
  type NotifContent,
  type RoleOption,
  type SendFormController,
  type SendFormState,
  type UserOption,
} from "./send-notification-form";

/** 角色下拉 + 用户搜索（受众为 role/user 时才挂载） */
function AudienceTargetFields({
  form,
  content,
  roles,
  userOptions,
  searching,
  onRoleChange,
  onKeywordChange,
  onUserSelect,
}: {
  form: SendFormState;
  content: NotifContent;
  roles: RoleOption[];
  userOptions: UserOption[];
  searching: boolean;
  onRoleChange: (role: string) => void;
  onKeywordChange: (keyword: string) => void;
  onUserSelect: (user: UserOption) => void;
}) {
  if (form.kind === "all") return null;
  if (form.kind === "role") {
    return (
      <div className="grid gap-2">
        <Label htmlFor="send-notification-role">{content.sendRole}</Label>
        <Select value={form.role} onValueChange={onRoleChange}>
          <SelectTrigger id="send-notification-role" className="w-full">
            <SelectValue placeholder={displayText(content.sendRole)} />
          </SelectTrigger>
          <SelectContent>
            {roles.map((role) => (
              <SelectItem key={role.id} value={role.name}>
                {role.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <Label htmlFor="send-notification-user">{content.sendUser}</Label>
      <Input
        id="send-notification-user"
        aria-label={displayText(content.sendUser)}
        value={form.keyword}
        placeholder={displayText(content.sendUserPlaceholder)}
        onChange={(event) => onKeywordChange(event.target.value)}
      />
      {userOptions.length > 0 ? (
        <ul className="max-h-40 overflow-y-auto rounded-md border">
          {userOptions.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => onUserSelect(user)}
              >
                {user.label}
              </button>
            </li>
          ))}
        </ul>
      ) : form.keyword.trim().length > 0 && !searching ? (
        <p className="text-sm text-muted-foreground">{content.sendUserEmpty}</p>
      ) : null}
    </div>
  );
}

/** 标题 + 正文字段 */
function SendMessageFields({
  content,
  form,
  update,
}: {
  content: NotifContent;
  form: SendFormState;
  update: (patch: Partial<SendFormState>) => void;
}) {
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="send-notification-title">{content.sendTitle}</Label>
        <Input
          id="send-notification-title"
          value={form.title}
          maxLength={TITLE_MAX}
          onChange={(event) => update({ title: event.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="send-notification-body">{content.sendBody}</Label>
        <Textarea
          id="send-notification-body"
          value={form.body}
          maxLength={BODY_MAX}
          rows={5}
          onChange={(event) => update({ body: event.target.value })}
        />
      </div>
    </>
  );
}

/** 受众分组：三选一 + 角色/用户选择 */
function SendAudienceFields({
  content,
  form,
  update,
  roles,
  userOptions,
  searching,
  onUserSelect,
}: {
  content: NotifContent;
  form: SendFormState;
  update: (patch: Partial<SendFormState>) => void;
  roles: RoleOption[];
  userOptions: UserOption[];
  searching: boolean;
  onUserSelect: (user: UserOption) => void;
}) {
  return (
    <>
      <div className="grid gap-2">
        <span className="text-sm font-medium">{content.sendAudience}</span>
        <RadioGroup
          value={form.kind}
          onValueChange={(value) => {
            if (!isAudienceKind(value)) return;
            update({ kind: value, userId: "", keyword: "" });
          }}
        >
          {AUDIENCE_KINDS.map((kind) => (
            <div key={kind} className="flex items-center gap-2">
              <RadioGroupItem value={kind} id={`send-audience-${kind}`} />
              <Label htmlFor={`send-audience-${kind}`}>{audienceLabel(kind, content)}</Label>
            </div>
          ))}
        </RadioGroup>
      </div>
      <AudienceTargetFields
        form={form}
        content={content}
        roles={roles}
        userOptions={userOptions}
        searching={searching}
        onRoleChange={(role) => update({ role })}
        onKeywordChange={(keyword) => update({ keyword, userId: "" })}
        onUserSelect={onUserSelect}
      />
    </>
  );
}

/** 级别分组（三选一） */
function SendLevelFields({
  content,
  level,
  onChange,
}: {
  content: NotifContent;
  level: SendFormState["level"];
  onChange: (level: SendFormState["level"]) => void;
}) {
  return (
    <div className="grid gap-2">
      <span className="text-sm font-medium">{content.sendLevel}</span>
      <RadioGroup
        value={level}
        onValueChange={(value) => {
          if (isLevel(value)) onChange(value);
        }}
      >
        {LEVELS.map((option) => (
          <div key={option} className="flex items-center gap-2">
            <RadioGroupItem value={option} id={`send-level-${option}`} />
            <Label htmlFor={`send-level-${option}`}>{levelLabel(option, content)}</Label>
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}

/** 弹窗主体：说明 + 字段 + 底部按钮 */
function SendDialogBody({
  content,
  controller,
}: {
  content: NotifContent;
  controller: SendFormController;
}) {
  const { form, busy } = controller;
  const visibleUsers = form.keyword.trim().length > 0 ? controller.userOptions : [];

  return (
    <>
      <DialogHeader>
        <DialogTitle>{content.sendNotification}</DialogTitle>
        <DialogDescription>{content.sendDescription}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <SendMessageFields content={content} form={form} update={controller.update} />
        <SendAudienceFields
          content={content}
          form={form}
          update={controller.update}
          roles={controller.roles}
          userOptions={visibleUsers}
          searching={controller.searching}
          onUserSelect={controller.selectUser}
        />
        <SendLevelFields
          content={content}
          level={form.level}
          onChange={(level) => controller.update({ level })}
        />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={controller.cancel} disabled={busy}>
          {content.sendCancel}
        </Button>
        <Button onClick={controller.submit} disabled={busy || !canSubmit(form)}>
          {busy ? <Spinner className="mr-2" /> : null}
          {busy ? content.sendSubmitting : content.sendSubmit}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * 「发送通知」弹窗（受众三选一 + 级别三选一）。
 *
 * - 受众：全体用户 / 指定角色（下拉）/ 指定用户（关键词搜索，300ms 防抖）
 * - 成功后 toast 展示实际接收人数并重置表单；失败保留输入以便重试
 * - 发送动作走 `adminSendNotification`（procedure 侧权限 + 审计 + 分批插入）
 *
 * @param props - 发送成功回调（刷新列表）
 * @returns 触发器按钮 + 发送弹窗
 */
export function SendNotificationDialog({ onSent }: { onSent: () => void }) {
  const content = useIntlayer("admin-notifications");
  const [open, setOpen] = useState(false);
  const controller = useSendFormController({
    open,
    content,
    onSent,
    onClose: () => setOpen(false),
  });

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) controller.reset();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Send className="mr-2 size-4" aria-hidden="true" />
          {content.sendNotification}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <SendDialogBody content={content} controller={controller} />
      </DialogContent>
    </Dialog>
  );
}
