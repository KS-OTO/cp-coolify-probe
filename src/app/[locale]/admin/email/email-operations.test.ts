/// <reference lib="dom" />

/**
 * 邮件管理操作层（`email-operations.ts`）：
 * - 必填校验先于请求（缺字段不发请求，一次性回报全部缺失项）；
 * - 保存成功后按新建/编辑分支复位表单与弹窗；
 * - 删除不发成功 toast，成功后关闭删除弹窗；失败保留弹窗；
 * - 激活切换按当前状态取反（enabled → null 表示停用）；
 * - 执行器异常收敛为错误提示并清理 busy。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

type OpResult = { ok: boolean; error?: { message: string } };

const mockCreate = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockUpdate = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockDelete = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockSendTest = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockVerifyDraft = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockVerifySaved = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockUpdateScenario = mock(async (): Promise<OpResult> => ({ ok: true }));
const mockUpdateDefaultLocale = mock(async (): Promise<OpResult> => ({ ok: true }));

mock.module("@/actions/email-provider-actions", () => ({
  adminCreateEmailProvider: mockCreate,
  adminUpdateEmailProvider: mockUpdate,
  adminDeleteEmailProvider: mockDelete,
  adminVerifyEmailProvider: mockVerifyDraft,
  adminVerifySavedEmailProvider: mockVerifySaved,
}));
mock.module("@/actions/email", () => ({
  adminCreateEmailProvider: mockCreate,
  adminUpdateEmailProvider: mockUpdate,
  adminDeleteEmailProvider: mockDelete,
  adminSendTestEmail: mockSendTest,
  adminVerifyEmailProvider: mockVerifyDraft,
  adminVerifySavedEmailProvider: mockVerifySaved,
  adminUpdateEmailScenario: mockUpdateScenario,
  adminUpdateEmailDefaultLocale: mockUpdateDefaultLocale,
}));

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

const {
  EMPTY_SMTP,
  NO_DIALOG_TARGET,
  closeEditDialog,
  deleteProviderOperation,
  openEditDialog,
  saveEmailProvider,
  updateDefaultLocaleOperation,
  validateSmtpForm,
} = await import("./email-operations");

/** 字典桩：所有键都返回 `{ value }`（intlayer 节点形状） */
function stubContent(): never {
  return new Proxy({}, { get: (_target, key) => ({ value: String(key) }) }) as never;
}

const PROVIDER = {
  id: "prov_1",
  name: "主发信",
  host: "smtp.example.com",
  port: 465,
  secure: true,
  username: "u",
  password: "",
  fromAddress: "no-reply@example.com",
  fromName: "CP",
  replyTo: null,
  maxRetries: 5,
  enabled: true,
  sourceId: "better_auth",
} as never;

/** 构造操作上下文（记录 setter 调用） */
function makeCtx(options: { loadOk?: boolean } = {}) {
  const content = stubContent();
  const updates: unknown[] = [];
  const errors: unknown[] = [];
  const statuses: unknown[] = [];
  const createForm = mock(() => {});
  const editForm = mock(() => {});
  const ctx = {
    content,
    load: mock(async () => options.loadOk ?? true),
    updateStatus: (patch: unknown) => {
      statuses.push(patch);
    },
    updateDialog: (patch: unknown) => {
      updates.push(patch);
    },
    setCreateForm: createForm,
    setEditForm: editForm,
    setFormErrors: (next: unknown) => {
      errors.push(next);
    },
  };
  return { ctx: ctx as never, updates, errors, statuses, createForm, editForm };
}

/** 必填齐备的表单（各用例复用） */
const FILLED_FORM = {
  ...EMPTY_SMTP,
  name: "主发信",
  host: "smtp.example.com",
  username: "u",
  fromAddress: "no-reply@example.com",
  fromName: "CP",
};

beforeEach(() => {
  mockCreate.mockClear();
  mockUpdate.mockClear();
  mockDelete.mockClear();
  mockUpdateDefaultLocale.mockReset();
  mockUpdateDefaultLocale.mockResolvedValue({ ok: true });
  mockToastSuccess.mockClear();
  mockToastError.mockClear();
});

describe("validateSmtpForm", () => {
  it("缺四类必填字段时一次性回报", () => {
    const errors = validateSmtpForm(EMPTY_SMTP, stubContent());
    expect(Object.keys(errors).toSorted()).toEqual(["fromAddress", "fromName", "host", "name", "username"]);
  });

  it("必填齐备时无错误", () => {
    const errors = validateSmtpForm(FILLED_FORM, stubContent());
    expect(errors).toEqual({});
  });
});

describe("saveEmailProvider", () => {
  it("校验失败：不发请求，回报表单错误", async () => {
    const { ctx, errors } = makeCtx();
    const ok = await saveEmailProvider(NO_DIALOG_TARGET, EMPTY_SMTP, EMPTY_SMTP, ctx);
    expect(ok).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(errors).toHaveLength(1);
  });

  it("新建成功：调用 create 并复位表单", async () => {
    const { ctx, createForm, editForm } = makeCtx();
    const ok = await saveEmailProvider(NO_DIALOG_TARGET, FILLED_FORM, EMPTY_SMTP, ctx);
    expect(ok).toBe(true);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(createForm).toHaveBeenCalledWith(EMPTY_SMTP);
    expect(editForm).not.toHaveBeenCalled();
  });

  it("编辑成功：用编辑表单调用 update 并关闭弹窗", async () => {
    const { ctx, updates, editForm } = makeCtx();
    const ok = await saveEmailProvider(
      { edit: PROVIDER, create: false, active: null, delete: null },
      EMPTY_SMTP,
      FILLED_FORM,
      ctx,
    );
    expect(ok).toBe(true);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(editForm).toHaveBeenCalledWith(EMPTY_SMTP);
    expect(updates).toContainEqual({ edit: null });
  });

  it("列表刷新失败：返回 false 并提示错误", async () => {
    const { ctx } = makeCtx({ loadOk: false });
    const ok = await saveEmailProvider(NO_DIALOG_TARGET, FILLED_FORM, EMPTY_SMTP, ctx);
    expect(ok).toBe(false);
    expect(mockToastError).toHaveBeenCalledTimes(1);
  });
});

describe("deleteProviderOperation", () => {
  it("成功：关闭删除弹窗且不弹成功 toast", async () => {
    const { ctx, updates } = makeCtx();
    const ok = await deleteProviderOperation("prov_1", ctx);
    expect(ok).toBe(true);
    expect(mockDelete).toHaveBeenCalledWith("prov_1");
    expect(updates).toContainEqual({ delete: null });
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it("失败：保留弹窗并提示错误", async () => {
    mockDelete.mockImplementationOnce(async () => ({ ok: false, error: { message: "被引用" } }));
    const { ctx, updates } = makeCtx();
    const ok = await deleteProviderOperation("prov_1", ctx);
    expect(ok).toBe(false);
    expect(updates).not.toContainEqual({ delete: null });
    expect(mockToastError).toHaveBeenCalledTimes(1);
  });

  it("异常（抛错）：收敛为错误提示，busy 复位", async () => {
    mockDelete.mockImplementationOnce(async () => {
      throw new Error("network");
    });
    const { ctx, statuses } = makeCtx();
    const ok = await deleteProviderOperation("prov_1", ctx);
    expect(ok).toBe(false);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toEqual({ busy: null });
  });
});

describe("updateDefaultLocaleOperation", () => {
  it("成功：提交语言并提示已保存", async () => {
    const { ctx } = makeCtx();
    const ok = await updateDefaultLocaleOperation("zh-HK", ctx);

    expect(ok).toBe(true);
    expect(mockUpdateDefaultLocale).toHaveBeenCalledWith("zh-HK");
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
  });

  it("失败：提示错误且返回 false", async () => {
    mockUpdateDefaultLocale.mockResolvedValueOnce({ ok: false, error: { message: "保存失败" } });
    const { ctx } = makeCtx();

    expect(await updateDefaultLocaleOperation("en", ctx)).toBe(false);
    expect(mockToastError).toHaveBeenCalledWith("保存失败");
  });
});

describe("编辑弹窗", () => {
  it("打开：回填 provider 字段且密码留空", () => {
    const { ctx, updates, editForm } = makeCtx();
    openEditDialog(PROVIDER, ctx);
    expect(updates).toContainEqual({ edit: PROVIDER });
    expect(editForm).toHaveBeenCalledWith(
      expect.objectContaining({ name: "主发信", host: "smtp.example.com", password: "" }),
    );
  });

  it("关闭：清空弹窗与表单", () => {
    const { ctx, updates, editForm } = makeCtx();
    closeEditDialog(ctx);
    expect(updates).toContainEqual({ edit: null });
    expect(editForm).toHaveBeenCalledWith(EMPTY_SMTP);
  });
});
