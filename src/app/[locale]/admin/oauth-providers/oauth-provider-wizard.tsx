"use client";

/**
 * OAuth 提供方 4 步向导对话框。
 *
 * 状态机（步骤 / 校验错误 / 提交错误 / 关闭确认）集中在 useWizardFlow，
 * 组件只负责拼装：步骤指示 + 当前步骤表单 + 页脚 + 未保存确认。
 * 父级仅在打开时挂载本组件，因此每次打开自然是干净的第 1 步。
 */
import { useState, type ReactNode } from "react";

import { Check } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { ConfirmDialog } from "@/components/admin/list-layout";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import {
  findInvalidStep,
  isFormDirty,
  toSaveValues,
  validateStep,
  WIZARD_STEP_COUNT,
  type ProviderForm,
  type WizardStep,
  type WizardStepMessages,
} from "./oauth-provider-form";
import { WizardReviewStep } from "./oauth-wizard-review";
import { WizardBasicStep, WizardCredentialsStep, WizardMappingStep } from "./oauth-wizard-steps";
import { useWizardCopy } from "./use-wizard-messages";

/** 提交结果：失败时返回可展示的错误文案 */
export interface WizardSubmitOutcome {
  /** 失败文案（成功后缺省，向导据此关闭） */
  error?: string;
}

/** 合法步骤序列（运行期收窄用；顺序与 WizardStep 一致） */
const WIZARD_STEP_VALUES = [1, 2, 3, 4] as const satisfies readonly WizardStep[];

/** 数字 → 合法步骤（夹取到 1..WIZARD_STEP_COUNT）。 */
function toWizardStep(value: number): WizardStep {
  return WIZARD_STEP_VALUES[Math.min(Math.max(value, 1), WIZARD_STEP_COUNT) - 1] ?? 1;
}

/** 向导属性 */
export interface OAuthProviderWizardProps {
  /** 是否打开 */
  open: boolean;
  /** 当前表单（父级持有，切步不重置） */
  form: ProviderForm;
  /** 提交中（禁用提交按钮） */
  saving: boolean;
  /** 字段变更 */
  onChange: (patch: Partial<ProviderForm>) => void;
  /** 关闭（未保存确认通过后由本组件调用） */
  onClose: () => void;
  /** 第 4 步提交；返回 error 则停留本步展示 */
  onSubmit: (values: Record<string, unknown>) => Promise<WizardSubmitOutcome>;
}

interface WizardFlowOptions {
  form: ProviderForm;
  messages: WizardStepMessages;
  onChange: (patch: Partial<ProviderForm>) => void;
  onClose: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<WizardSubmitOutcome>;
}

/** 向导状态机：步骤推进、逐级校验、关闭前脏检查 */
function useWizardFlow({ form, messages, onChange, onClose, onSubmit }: WizardFlowOptions) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleChange = (patch: Partial<ProviderForm>) => {
    setStepError(null);
    setSubmitError(null);
    onChange(patch);
  };

  const requestClose = () => {
    if (!isFormDirty(form)) {
      onClose();
      return;
    }
    setConfirmOpen(true);
  };

  const goNext = () => {
    const error = validateStep(step, form, messages);
    if (error) {
      setStepError(error);
      return;
    }
    setStepError(null);
    setStep((current) => toWizardStep(current + 1));
  };

  const goBack = () => {
    setStepError(null);
    setStep((current) => toWizardStep(current - 1));
  };

  const handleSubmit = async () => {
    const invalid = findInvalidStep(form, messages);
    if (invalid) {
      setStep(invalid.step);
      setStepError(invalid.message);
      return;
    }
    setSubmitError(null);
    const outcome = await onSubmit(toSaveValues(form));
    if (outcome.error) setSubmitError(outcome.error);
  };

  return {
    step,
    stepError,
    submitError,
    confirmOpen,
    handleChange,
    requestClose,
    goNext,
    goBack,
    handleSubmit,
    cancelConfirm: () => setConfirmOpen(false),
    confirmDiscard: () => {
      setConfirmOpen(false);
      onClose();
    },
  };
}

interface WizardStepperProps {
  /** 当前步骤 */
  step: WizardStep;
  /** 四步标题 */
  titles: ReactNode[];
}

/** 步骤稳定键（与 {@link WizardStep} 一一对应，避免用数组下标做 key） */
const STEP_KEYS = ["basic", "endpoints", "scopes", "review"] as const;

/** 步骤指示（当前步 aria-current="step"） */
function WizardStepper({ step, titles }: WizardStepperProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <ol className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label={content.stepsLabel}>
      {titles.map((title, index) => {
        const value = toWizardStep(index + 1);
        const active = value === step;
        const done = value < step;
        return (
          <li
            key={STEP_KEYS[index] ?? "step"}
            aria-current={active ? "step" : undefined}
            className="flex items-center gap-2 text-sm"
          >
            <span
              aria-hidden="true"
              className={
                active || done
                  ? "flex size-6 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
                  : "flex size-6 items-center justify-center rounded-full border text-xs font-medium text-muted-foreground"
              }
            >
              {done ? <Check className="size-3.5" /> : value}
            </span>
            <span className={active ? "font-medium" : "text-muted-foreground"}>{title}</span>
          </li>
        );
      })}
    </ol>
  );
}

interface WizardFooterProps {
  /** 当前步骤 */
  step: WizardStep;
  /** 提交中 */
  saving: boolean;
  /** 取消 / 未保存时先确认 */
  onCancel: () => void;
  /** 上一步 */
  onBack: () => void;
  /** 下一步 */
  onNext: () => void;
  /** 第 4 步提交 */
  onSubmit: () => void;
}

/** 向导页脚：取消 / 上一步 / 下一步 / 提交 */
function WizardFooter({
  step,
  saving,
  onCancel,
  onBack,
  onNext,
  onSubmit,
}: WizardFooterProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const shared = useIntlayer("admin-pages");
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel}>
        {shared["admin-pages.cancel"]}
      </Button>
      {step > 1 ? (
        <Button type="button" variant="outline" onClick={onBack}>
          {content.back}
        </Button>
      ) : null}
      {step < WIZARD_STEP_COUNT ? (
        <Button type="button" onClick={onNext}>
          {content.next}
        </Button>
      ) : (
        <Button type="button" onClick={onSubmit} disabled={saving}>
          {saving ? shared["admin-pages.saving"] : content.submit}
        </Button>
      )}
    </DialogFooter>
  );
}
interface WizardStepBodyProps {
  /** 当前步骤 */
  step: WizardStep;
  /** 当前表单 */
  form: ProviderForm;
  /** 字段变更 */
  onChange: (patch: Partial<ProviderForm>) => void;
}

/** 按当前步骤渲染字段组（第 4 步为只读确认） */
function WizardStepBody({ step, form, onChange }: WizardStepBodyProps): ReactNode {
  if (step === 1) return <WizardBasicStep form={form} onChange={onChange} />;
  if (step === 2) return <WizardCredentialsStep form={form} onChange={onChange} />;
  if (step === 3) return <WizardMappingStep form={form} onChange={onChange} />;
  return <WizardReviewStep form={form} onChange={onChange} />;
}

interface WizardErrorsProps {
  /** 当前步校验错误 */
  stepError: string | null;
  /** 提交错误（提交失败停留第 4 步展示） */
  submitError: string | null;
}

/** 校验 / 提交错误提示 */
function WizardErrors({ stepError, submitError }: WizardErrorsProps): ReactNode {
  if (!stepError && !submitError) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>{stepError ?? submitError}</AlertTitle>
    </Alert>
  );
}

/**
 * OAuth 提供方 4 步向导。
 *
 * @param props - 向导属性
 */
export function OAuthProviderWizard({
  open,
  form,
  saving,
  onChange,
  onClose,
  onSubmit,
}: OAuthProviderWizardProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const { messages, stepTitles } = useWizardCopy();
  const flow = useWizardFlow({ form, messages, onChange, onClose, onSubmit });
  const step = flow.step;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) flow.requestClose();
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {form.item ? content.drawerEditTitle : content.drawerNewTitle}
            </DialogTitle>
          </DialogHeader>

          <WizardStepper step={step} titles={stepTitles} />

          <WizardStepBody step={step} form={form} onChange={flow.handleChange} />
          <WizardErrors stepError={flow.stepError} submitError={flow.submitError} />

          <WizardFooter
            step={step}
            saving={saving}
            onCancel={flow.requestClose}
            onBack={flow.goBack}
            onNext={flow.goNext}
            onSubmit={() => void flow.handleSubmit()}
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={flow.confirmOpen}
        title={content.unsavedTitle}
        description={content.unsavedDescription}
        confirmLabel={content.discardChanges}
        onCancel={flow.cancelConfirm}
        onConfirm={flow.confirmDiscard}
      />
    </>
  );
}
