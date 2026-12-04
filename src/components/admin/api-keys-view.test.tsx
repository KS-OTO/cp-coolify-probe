/// <reference lib="dom" />

/**
 * 用户故事：作为 API Key 的使用者 / 平台管理员，吊销一枚 API Key 前必须二次确认，
 * 且两个入口（个人页 U05 与 管理台 A06）共用同一交互（src/components/admin/api-keys-view.tsx）：
 * - 点击行内「吊销」弹出确认弹窗，标题与说明来自调用方指定的字典命名空间
 *   （个人页 api-keys / 管理台 admin-api-keys），此时尚未发出任何请求；
 * - 确认后调用注入的吊销接口：成功提示、关闭弹窗并刷新列表；
 * - 失败（服务端 ok=false 带 message、无文案、传输异常）只提示并保留弹窗、不刷新；
 * - 取消关闭弹窗且不发请求；进行中两个按钮均禁用并显示「吊销中...」。
 */
import { afterEach, describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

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
  useIntlayer: (key: string) => {
    if (key === "api-keys") {
      return {
        confirmRevokeTitle: "吊销 API Key？",
        confirmRevokeDesc: "吊销后该 Key 将立即失效，且无法恢复。",
        cancel: "取消",
        revoking: "吊销中...",
        actionRevoke: "吊销",
      };
    }
    if (key === "admin-api-keys") {
      return {
        confirmRevokeTitle: "确认吊销此 API Key？",
        confirmRevokeDesc: "吊销后该 Key 将立即失效，且无法恢复。",
        cancel: "取消",
        revoking: "吊销中...",
        actionRevoke: "吊销",
      };
    }
    return {};
  },
}));

// 动态导入：mock.module 必须先于被测模块加载（项目测试约定），静态导入无法满足
const { useApiKeyRevoke } = await import("./api-keys-view");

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

/** 吊销交互试验台：dictionary / revoke 由外部注入 */
function RevokeHarness({
  dictionary,
  revoke,
  reload,
}: {
  dictionary: "admin-api-keys" | "api-keys";
  revoke: (id: string) => Promise<{ ok: boolean; error?: { message?: string } }>;
  reload: () => void;
}) {
  const revocation = useApiKeyRevoke({
    dictionary,
    revoke,
    successText: "已吊销",
    failureText: "吊销失败",
    reload,
  });
  return (
    <div>
      <button type="button" onClick={() => revocation.request({ id: "k1" })}>
        请求吊销
      </button>
      {revocation.dialog}
    </div>
  );
}

/** 打开确认弹窗，返回容器与 reload 桩 */
async function openConfirm(
  revoke: (id: string) => Promise<{ ok: boolean; error?: { message?: string } }>,
  dictionary: "admin-api-keys" | "api-keys" = "api-keys",
) {
  const reload = mock(() => {});
  const handle = await render(React.createElement(RevokeHarness, { dictionary, revoke, reload }));
  await act(async () => {
    findButton(handle.container, "请求吊销")?.click();
  });
  return { ...handle, reload };
}

describe("useApiKeyRevoke（吊销二次确认）", () => {
  it("点击吊销弹出确认弹窗（文案取自个人页字典），此时不发请求", async () => {
    const revoke = mock(async () => ({ ok: true }));
    const { unmount } = await openConfirm(revoke);

    expect(alertDialog().textContent).toContain("吊销 API Key？");
    expect(alertDialog().textContent).toContain("吊销后该 Key 将立即失效，且无法恢复。");
    expect(revoke).not.toHaveBeenCalled();
    unmount();
  });

  it("管理台字典命名空间生效", async () => {
    const revoke = mock(async () => ({ ok: true }));
    const { unmount } = await openConfirm(revoke, "admin-api-keys");

    expect(alertDialog().textContent).toContain("确认吊销此 API Key？");
    unmount();
  });

  it("确认后调用吊销接口：成功提示 + 关闭弹窗 + 刷新列表", async () => {
    const revoke = mock(async () => ({ ok: true }));
    const { reload, unmount } = await openConfirm(revoke);

    await act(async () => {
      findButton(alertDialog(), "吊销")?.click();
    });

    expect(revoke).toHaveBeenCalledWith("k1");
    expect(toastSuccess).toHaveBeenCalledWith("已吊销");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });

  it("失败时透出服务端文案、保留弹窗且不刷新", async () => {
    const revoke = mock(async () => ({ ok: false, error: { message: "API Key 不存在" } }));
    const { reload, unmount } = await openConfirm(revoke);

    await act(async () => {
      findButton(alertDialog(), "吊销")?.click();
    });

    expect(toastError).toHaveBeenCalledWith("API Key 不存在");
    expect(reload).not.toHaveBeenCalled();
    expect(alertDialog().textContent).toContain("吊销 API Key？");
    unmount();
  });

  it("失败无文案与传输异常均回退兜底文案", async () => {
    const noMessage = mock(async () => ({ ok: false }));
    const first = await openConfirm(noMessage);
    await act(async () => {
      findButton(alertDialog(), "吊销")?.click();
    });
    expect(toastError).toHaveBeenCalledWith("吊销失败");
    first.unmount();

    const rejected = mock(async () => {
      throw new Error("network down");
    });
    const second = await openConfirm(rejected);
    await act(async () => {
      findButton(alertDialog(), "吊销")?.click();
    });
    expect(toastError).toHaveBeenCalledWith("吊销失败");
    second.unmount();
  });

  it("取消关闭弹窗且不调用吊销接口", async () => {
    const revoke = mock(async () => ({ ok: true }));
    const { reload, unmount } = await openConfirm(revoke);

    await act(async () => {
      findButton(alertDialog(), "取消")?.click();
    });

    expect(revoke).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });

  it("进行中：确认显示「吊销中...」并禁用（不会重复提交），完成后提示已吊销", async () => {
    const pending = deferred<{ ok: boolean }>();
    const revoke = mock(() => pending.promise);
    const { unmount } = await openConfirm(revoke);

    await act(async () => {
      findButton(alertDialog(), "吊销")?.click();
    });

    const busyConfirm = findButton(alertDialog(), "吊销中...");
    expect(busyConfirm?.disabled).toBe(true);
    await act(async () => {
      busyConfirm?.click();
    });
    expect(revoke).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ ok: true });
    });
    expect(toastSuccess).toHaveBeenCalledWith("已吊销");
    unmount();
  });
});
