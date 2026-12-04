/// <reference lib="dom" />

/**
 * 用户故事（issue #37 去重复）：作为后台管理员，我在「外部 OAuth 认证管理」页与
 * 某个认证源的「角色规则」页操作时，两页共用的交互骨架来自同一公共层
 * （src/app/[locale]/admin/oauth-providers/oauth-page-parts.tsx），因此：
 * - 页面状态补丁只更新指定字段，其余字段保持原值（loading 与 saving 互不覆盖）；
 * - 列表取数在挂载时自动触发，且 load 引用未变化时不重复请求；
 * - 列表卡片的加载态文案单一来源，非加载态由调用方内容接管；
 * - 表单对话框外壳统一渲染标题、字段区与底部取消 / 保存（进行中显示「保存中...」并禁用）；
 * - 删除走二次确认：确认后调用删除接口、成功提示并刷新列表，失败（含传输异常）
 *   只提示并保留弹窗，取消则关闭且不发请求。
 */
import { afterEach, describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useState } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

// ─── 依赖 mock（须先于被测模块加载） ────────────────

const toastSuccess = mock((_message: string) => {});
const toastError = mock((_message: string) => {});

mock.module("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "admin-pages"
      ? {
          "admin-pages.loading": "加载中...",
          "admin-pages.cancel": "取消",
          "admin-pages.saving": "保存中...",
          "admin-pages.deleting": "删除中...",
        }
      : {},
}));

// 动态导入：mock.module 必须先于被测模块加载（项目测试约定），静态导入无法满足
const { FormDialogShell, OAuthListCard, useDeleteConfirm, useLoadOnce, useStatusPatch } =
  await import("./oauth-page-parts");

/** 挂载任意元素并返回容器与卸载函数 */
async function render(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(ui);
  });
  return {
    container,
    rerender: async (next: React.ReactElement) => {
      await act(async () => {
        root.render(next);
      });
    },
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 按文案查找按钮 */
function findButton(scope: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(scope.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes(text));
}

/** 表单对话框内容（Dialog 经 portal 挂载在 body） */
function dialog(): HTMLElement {
  const el = document.querySelector<HTMLElement>("[data-slot='dialog-content']");
  if (!el) throw new Error("未找到对话框");
  return el;
}

/** 确认弹窗内容（AlertDialog 经 portal 挂载在 body） */
function alertDialog(): HTMLElement {
  const el = document.querySelector<HTMLElement>("[data-slot='alert-dialog-content']");
  if (!el) throw new Error("未找到确认弹窗");
  return el;
}

/** deferred 桩：用于断言进行中中间态 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// ─── 状态补丁 ───────────────────────────────────────

/** 状态补丁试验台：点击按钮写入 saving，展示 loading/saving 组合 */
function StatusHarness() {
  const [status, updateStatus] = useStatusPatch({ loading: true, saving: false });
  return (
    <div>
      <span>{`loading=${String(status.loading)} saving=${String(status.saving)}`}</span>
      <button type="button" onClick={() => updateStatus({ saving: true })}>
        保存
      </button>
    </div>
  );
}

describe("useStatusPatch（异步状态收敛）", () => {
  it("局部补丁只改指定字段，未涉及字段保持原值", async () => {
    const { container, unmount } = await render(React.createElement(StatusHarness));
    expect(container.textContent).toContain("loading=true saving=false");

    await act(async () => {
      findButton(container, "保存")?.click();
    });
    expect(container.textContent).toContain("loading=true saving=true");
    unmount();
  });
});

// ─── 挂载即取数 ─────────────────────────────────────

/** 取数试验台：load 由外部注入 */
function LoadHarness({ load }: { load: () => void }) {
  useLoadOnce(load);
  return <span>已挂载</span>;
}

describe("useLoadOnce（挂载即取数）", () => {
  it("挂载时触发一次；load 引用变化后重新触发", async () => {
    const first = mock(() => {});
    const { unmount, rerender } = await render(React.createElement(LoadHarness, { load: first }));
    expect(first).toHaveBeenCalledTimes(1);

    // 同一引用：不重复请求
    await rerender(React.createElement(LoadHarness, { load: first }));
    expect(first).toHaveBeenCalledTimes(1);

    // 引用变化：重新请求（如筛选条件变更后 load 重建）
    const second = mock(() => {});
    await rerender(React.createElement(LoadHarness, { load: second }));
    expect(second).toHaveBeenCalledTimes(1);
    unmount();
  });
});

// ─── 列表卡片外壳 ───────────────────────────────────

describe("OAuthListCard（列表卡片加载外壳）", () => {
  it("加载中只渲染通用加载文案，不渲染调用方内容", async () => {
    const { container, unmount } = await render(
      React.createElement(OAuthListCard, {
        loading: true,
        children: React.createElement("table", null, React.createElement("tbody")),
      }),
    );
    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("非加载态渲染调用方内容", async () => {
    const { container, unmount } = await render(
      React.createElement(OAuthListCard, {
        loading: false,
        children: React.createElement("span", null, "规则表格"),
      }),
    );
    expect(container.textContent).toContain("规则表格");
    expect(container.textContent).not.toContain("加载中...");
    unmount();
  });
});

// ─── 表单对话框外壳 ─────────────────────────────────

/** 表单外壳试验台：内部按钮触发保存 */
function FormHarness({ onOpenChange, onSave }: { onOpenChange: (open: boolean) => void; onSave: () => void }) {
  const [saving, setSaving] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setSaving(true)}>
        开始保存
      </button>
      <FormDialogShell
        open
        title="新增角色规则"
        saveLabel="保存"
        saving={saving}
        onOpenChange={onOpenChange}
        onSave={onSave}
      >
        <span>字段区</span>
      </FormDialogShell>
    </div>
  );
}

describe("FormDialogShell（表单对话框外壳）", () => {
  it("渲染标题与字段区，保存触发回调，取消关闭对话框", async () => {
    const onSave = mock(() => {});
    const onOpenChange = mock((_open: boolean) => {});
    const { unmount } = await render(React.createElement(FormHarness, { onOpenChange, onSave }));

    expect(dialog().textContent).toContain("新增角色规则");
    expect(dialog().textContent).toContain("字段区");

    await act(async () => {
      findButton(dialog(), "保存")?.click();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => {
      findButton(dialog(), "取消")?.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("保存进行中：按钮显示「保存中...」并禁用", async () => {
    const { container, unmount } = await render(
      React.createElement(FormHarness, { onOpenChange: () => {}, onSave: () => {} }),
    );

    await act(async () => {
      findButton(container, "开始保存")?.click();
    });
    const savingButton = findButton(dialog(), "保存中...");
    expect(savingButton?.disabled).toBe(true);
    unmount();
  });
});

// ─── 删除二次确认 ───────────────────────────────────

/** 删除行数据 */
interface Row {
  id: string;
  name: string;
}

/** 删除确认试验台：request 选中固定目标 */
function DeleteHarness({
  remove,
  reload,
}: {
  remove: (target: Row) => Promise<{ ok: boolean; error?: { message?: string } }>;
  reload: () => void;
}) {
  const deletion = useDeleteConfirm<Row>({
    remove,
    title: "确定删除？",
    confirmLabel: "删除",
    targetName: (target) => target.name,
    successText: "已删除",
    failureText: "删除失败",
    reload,
  });
  return (
    <div>
      <button type="button" onClick={() => deletion.request({ id: "r1", name: "甲方规则" })}>
        请求删除
      </button>
      {deletion.dialog}
    </div>
  );
}

/** 打开确认弹窗并返回容器 */
async function openConfirm(remove: (target: Row) => Promise<{ ok: boolean; error?: { message?: string } }>) {
  const reload = mock(() => {});
  const handle = await render(React.createElement(DeleteHarness, { remove, reload }));
  await act(async () => {
    findButton(handle.container, "请求删除")?.click();
  });
  return { ...handle, reload };
}

describe("useDeleteConfirm（删除二次确认）", () => {
  it("确认后调用删除接口：成功提示 + 关闭弹窗 + 刷新列表", async () => {
    const remove = mock(async () => ({ ok: true }));
    const { reload, unmount } = await openConfirm(remove);

    expect(alertDialog().textContent).toContain("确定删除？");
    expect(alertDialog().textContent).toContain("甲方规则");

    await act(async () => {
      findButton(alertDialog(), "删除")?.click();
    });

    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0]?.[0]).toEqual({ id: "r1", name: "甲方规则" });
    expect(toastSuccess).toHaveBeenCalledWith("已删除");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });

  it("失败时透出服务端文案、保留弹窗且不刷新", async () => {
    const remove = mock(async () => ({ ok: false, error: { message: "该规则仍被引用" } }));
    const { reload, unmount } = await openConfirm(remove);

    await act(async () => {
      findButton(alertDialog(), "删除")?.click();
    });

    expect(toastError).toHaveBeenCalledWith("该规则仍被引用");
    expect(reload).not.toHaveBeenCalled();
    expect(alertDialog().textContent).toContain("确定删除？");
    unmount();
  });

  it("传输异常与无文案失败均回退兜底文案", async () => {
    const rejected = mock(async () => {
      throw new Error("network down");
    });
    const first = await openConfirm(rejected);
    await act(async () => {
      findButton(alertDialog(), "删除")?.click();
    });
    expect(toastError).toHaveBeenCalledWith("删除失败");
    first.unmount();

    const noMessage = mock(async () => ({ ok: false }));
    const second = await openConfirm(noMessage);
    await act(async () => {
      findButton(alertDialog(), "删除")?.click();
    });
    expect(toastError).toHaveBeenCalledWith("删除失败");
    second.unmount();
  });

  it("取消关闭弹窗且不调用删除接口", async () => {
    const remove = mock(async () => ({ ok: true }));
    const { reload, unmount } = await openConfirm(remove);

    await act(async () => {
      findButton(alertDialog(), "取消")?.click();
    });

    expect(remove).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });

  it("进行中：确认显示「删除中...」、两个按钮均禁用，完成后提示已删除", async () => {
    const pending = deferred<{ ok: boolean }>();
    const remove = mock(() => pending.promise);
    const { unmount } = await openConfirm(remove);

    await act(async () => {
      findButton(alertDialog(), "删除")?.click();
    });

    const busyConfirm = findButton(alertDialog(), "删除中...");
    expect(busyConfirm?.disabled).toBe(true);
    expect(findButton(alertDialog(), "取消")?.disabled).toBe(true);

    await act(async () => {
      pending.resolve({ ok: true });
    });
    expect(toastSuccess).toHaveBeenCalledWith("已删除");
    unmount();
  });
});
