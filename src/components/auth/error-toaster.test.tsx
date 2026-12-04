/// <reference lib="dom" />

/**
 * ErrorToaster 测试（全局 auth 反馈监听）。
 *
 * better-auth-ui 1.7.32 起只监听错误（成功反馈由各表单自行 toast）：
 * - 挂载时注入 queryCache/mutationCache 的 onError 处理器
 * - 认证 query/mutation 错误 → toast.error（后端消息优先，客户端错误回退本地化文案）
 * - meta.errorPresentation 为 inline/silent 时不弹 toast
 * - PASSWORD_COMPROMISED 不弹 toast（由密码字段内联呈现）
 * - EMAIL_NOT_VERIFIED 例外不弹 toast（oneTap prompt 除外）
 * - 卸载时恢复原 onError 处理器
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { defaultAuthLocale } from "@better-auth-ui/core";
import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockToastError = mock(() => {});

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({}),
}));

mock.module("sonner", () => ({
  toast: { error: mockToastError, success: mock(() => {}) },
}));

const localization = defaultAuthLocale.localization;

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: () => ({ localization }),
}));

const { ErrorToaster } = await import("./error-toaster");

function createClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderToaster(queryClient: QueryClient) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(ErrorToaster)));
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

/** 构造 mutation 对象（mutationKey / meta 驱动 onError 分支） */
function mkMutation(key: readonly string[], meta?: Record<string, unknown>) {
  return { options: { mutationKey: key }, meta } as never;
}

const ONE_TAP_PROMPT_KEY = ["auth", "oneTap", "prompt"] as const;

beforeEach(() => {
  mockToastError.mockReset();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ErrorToaster", () => {
  it("挂载后注入 queryCache/mutationCache 的 onError 处理器", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    expect(typeof queryClient.getQueryCache().config.onError).toBe("function");
    expect(typeof queryClient.getMutationCache().config.onError).toBe("function");
    unmount();
  });

  it("认证 query 错误 → toast.error 显示后端消息", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getQueryCache().config.onError!;
    act(() => {
      onError({ error: { code: "UNKNOWN_CODE", message: "查询失败" } }, { queryKey: ["auth", "getSession"] } as never);
    });
    expect(mockToastError).toHaveBeenCalledWith("查询失败");
    unmount();
  });

  it("客户端 query 错误无后端消息 → 回退本地化通用文案", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getQueryCache().config.onError!;
    act(() => {
      onError(new TypeError("Failed to fetch"), { queryKey: ["auth", "getSession"] } as never);
    });
    expect(mockToastError).toHaveBeenCalledWith(localization.errors.generic);
    unmount();
  });

  it("非认证 query 错误 → 不弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getQueryCache().config.onError!;
    act(() => {
      onError({ error: { code: "X", message: "x" } }, { queryKey: ["other"] } as never);
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("query meta 标记 inline → 不弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getQueryCache().config.onError!;
    act(() => {
      onError({ error: { code: "X", message: "x" } }, {
        queryKey: ["auth", "getSession"],
        meta: { errorPresentation: "inline" },
      } as never);
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("EMAIL_NOT_VERIFIED query 错误 → 不弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getQueryCache().config.onError!;
    act(() => {
      onError({ error: { code: "EMAIL_NOT_VERIFIED", message: "verify" } }, {
        queryKey: ["auth", "getSession"],
      } as never);
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("认证 mutation 未知错误 → toast.error（回退后端消息）", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getMutationCache().config.onError!;
    act(() => {
      onError(
        { error: { code: "X", message: "注册失败" }, message: "fallback" },
        {},
        null,
        mkMutation(["auth", "signUp", "email"]),
        undefined,
      );
    });
    expect(mockToastError).toHaveBeenCalledWith("注册失败");
    unmount();
  });

  it("mutation meta 标记 silent → 不弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getMutationCache().config.onError!;
    act(() => {
      onError(
        { error: { code: "X", message: "静默" } },
        {},
        null,
        mkMutation(["auth", "updateUser"], { errorPresentation: "silent" }),
        undefined,
      );
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("PASSWORD_COMPROMISED → 不弹 toast（字段内联呈现）", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getMutationCache().config.onError!;
    act(() => {
      onError(
        { error: { code: "PASSWORD_COMPROMISED", message: "breached" } },
        {},
        null,
        mkMutation(["auth", "signUp", "email"]),
        undefined,
      );
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("mutation EMAIL_NOT_VERIFIED（非 oneTap prompt）→ 不弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getMutationCache().config.onError!;
    act(() => {
      onError(
        { error: { code: "EMAIL_NOT_VERIFIED", message: "verify" }, message: "fallback" },
        {},
        null,
        mkMutation(["auth", "signUp", "email"]),
        undefined,
      );
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("oneTap prompt 的 EMAIL_NOT_VERIFIED → 仍弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getMutationCache().config.onError!;
    act(() => {
      onError(
        { error: { code: "EMAIL_NOT_VERIFIED", message: "仍然需要验证邮箱" } },
        {},
        null,
        mkMutation(ONE_TAP_PROMPT_KEY),
        undefined,
      );
    });
    expect(mockToastError).toHaveBeenCalledWith("仍然需要验证邮箱");
    unmount();
  });

  it("非认证 mutation 错误 → 不弹 toast", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    const onError = queryClient.getMutationCache().config.onError!;
    act(() => {
      onError(
        { error: { code: "X", message: "x" }, message: "fallback" },
        {},
        null,
        mkMutation(["other", "op"]),
        undefined,
      );
    });
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("卸载时恢复原有 onError 处理器", () => {
    const queryClient = createClient();
    const previousQueryOnError = () => {};
    const previousMutationOnError = () => {};
    queryClient.getQueryCache().config.onError = previousQueryOnError;
    queryClient.getMutationCache().config.onError = previousMutationOnError;

    const { unmount } = renderToaster(queryClient);
    expect(queryClient.getQueryCache().config.onError).not.toBe(previousQueryOnError);
    expect(queryClient.getMutationCache().config.onError).not.toBe(previousMutationOnError);

    unmount();
    expect(queryClient.getQueryCache().config.onError).toBe(previousQueryOnError);
    expect(queryClient.getMutationCache().config.onError).toBe(previousMutationOnError);
  });

  it("无原处理器时卸载后删除注入的处理器", () => {
    const queryClient = createClient();
    const { unmount } = renderToaster(queryClient);
    unmount();
    expect(queryClient.getQueryCache().config.onError).toBeUndefined();
    expect(queryClient.getMutationCache().config.onError).toBeUndefined();
  });
});
