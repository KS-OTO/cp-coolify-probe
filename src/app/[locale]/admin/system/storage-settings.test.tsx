import React, { act } from "react";

/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";

import { createRoot } from "react-dom/client";

import { createSelectMock, selectProps } from "../../../../../tests/fixtures/select-stub";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const emptySettings = {
  masterEnabled: false,
  backends: [],
  routes: { "site-logo": null, avatar: null, document: null, diagnostics: null },
};
const mockGetStorageSettings = mock(async () => ({ ok: true, data: emptySettings }));
const mockDeleteStorageBackend = mock(async () => ({ ok: true, data: { deleted: true } }));
const mockSetStorageMaster = mock(async () => ({ ok: true, data: { enabled: false } }));
const mockSaveStorageBackend = mock(async () => ({ ok: true, data: {} }));
const mockSetStorageRoutes = mock(async () => ({ ok: true, data: { routes: [] } }));
const mockTestStorageBackend = mock(async () => ({
  ok: true,
  data: { status: "success", message: "ok" },
}));
mock.module("@/actions/storage-settings", () => ({
  adminGetStorageSettings: mockGetStorageSettings,
  adminSaveStorageBackend: mockSaveStorageBackend,
  adminDeleteStorageBackend: mockDeleteStorageBackend,
  adminSetStorageMaster: mockSetStorageMaster,
  adminSetStorageRoute: mock(async () => ({ ok: true, data: {} })),
  adminSetStorageRoutes: mockSetStorageRoutes,
  adminTestStorageBackend: mockTestStorageBackend,
}));
mock.module("@/components/ui/select", createSelectMock);
mock.module("sonner", () => ({ toast: { success: () => {}, error: () => {} } }));
mock.module("next-intlayer", () => ({
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_target, key) => String(key),
      },
    ),
}));
const { StorageSettings, storageErrorMessage, providerChangeHandler, routeChangeHandler, closeWhenClosed } =
  await import("./storage-settings");

afterEach(() => {
  document.body.innerHTML = "";
  selectProps.length = 0;
});

describe("StorageSettings", () => {
  it("加载空配置后渲染总开关、警告与新增入口", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    expect(container.querySelector("#storage-master")).not.toBeNull();
    expect(container.textContent).toContain("addBackend");
    expect(container.textContent).toContain("warningTitle");
    expect(container.textContent).toContain("statusMasterOff");
    await act(async () => root.unmount());
  });

  it("删除桶必须二次确认后才调用 Action", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: {
        ...emptySettings,
        backends: [
          {
            id: "b1",
            name: "COS",
            provider: "tencent-cos",
            endpoint: "https://b1.cos.ap-chengdu.myqcloud.com",
            region: "ap-chengdu",
            bucket: "b1",
            accessKeyId: "ak",
            publicBaseUrl: "https://cdn.example.com",
            addressing: "virtual-hosted",
            enabled: true,
            lastTestStatus: null,
            lastTestMessage: null,
            lastTestedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            secretConfigured: true,
          },
        ],
      },
    });
    mockDeleteStorageBackend.mockClear();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});

    const deleteButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "deleteBackend",
    );
    await act(async () => deleteButton?.click());
    expect(document.body.textContent).toContain("deleteConfirmTitle");
    expect(mockDeleteStorageBackend).not.toHaveBeenCalled();

    const confirmButton = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (button) => button.textContent === "deleteConfirmAction",
    );
    await act(async () => confirmButton?.click());
    expect(mockDeleteStorageBackend).toHaveBeenCalledWith("b1");
    await act(async () => root.unmount());
  });

  it("未满足 2FA 门时写控件禁用并展示原因", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: { ...emptySettings, canManage: false, manageDisabledReason: "two-factor" },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    expect(container.textContent).toContain("manage2faRequired");
    expect((container.querySelector("#storage-master") as HTMLButtonElement).disabled).toBe(true);
    const addButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    expect(addButton?.disabled).toBe(true);
    await act(async () => root.unmount());
  });

  it("关闭总开关且存在路由时先确认，再调用 Action", async () => {
    mockSetStorageMaster.mockClear();
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: {
        ...emptySettings,
        masterEnabled: true,
        routes: { ...emptySettings.routes, avatar: "b1" },
      },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    await act(async () => (container.querySelector("#storage-master") as HTMLButtonElement).click());
    expect(document.body.textContent).toContain("disableMasterTitle");
    expect(mockSetStorageMaster).not.toHaveBeenCalled();
    const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (button) => button.textContent === "disableMasterAction",
    );
    await act(async () => confirm?.click());
    expect(mockSetStorageMaster).toHaveBeenCalledWith(false);
    await act(async () => root.unmount());
  });

  it("新增表单缺必填项时标记 aria-invalid 并禁用保存/测试", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    const addButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    await act(async () => addButton?.click());
    expect(container.querySelector("#storage-name")?.getAttribute("aria-invalid")).toBe("true");
    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "save");
    expect(saveButton?.disabled).toBe(true);
    await act(async () => root.unmount());
  });
});

describe("storageErrorMessage", () => {
  const copy = {
    errorValidation: "校验失败",
    errorConflict: "冲突",
    errorStorage: "存储不可用",
    errorRateLimited: "太频繁",
    errorForbidden: "无权限",
    errorNotFound: "不存在",
    errorUnknown: "未知错误",
  };

  it("按错误码映射本地化文案，冲突/存储错误保留详情", () => {
    expect(storageErrorMessage({ code: "VALIDATION_ERROR" }, copy)).toBe("校验失败");
    expect(storageErrorMessage({ code: "CONFLICT", message: "被占用" }, copy)).toBe("冲突：被占用");
    expect(storageErrorMessage({ code: "STORAGE_UNAVAILABLE", message: "read failed" }, copy)).toBe(
      "存储不可用：read failed",
    );
    expect(storageErrorMessage({ code: "RATE_LIMITED" }, copy)).toBe("太频繁");
    expect(storageErrorMessage({ code: "FORBIDDEN" }, copy)).toBe("无权限");
    expect(storageErrorMessage({ code: "NOT_FOUND" }, copy)).toBe("不存在");
    expect(storageErrorMessage(null, copy)).toBe("未知错误");
    expect(storageErrorMessage({ message: "原始错误" }, copy)).toBe("原始错误");
  });
});

describe("StorageSettings draft protection", () => {
  it("编辑其它桶前确认丢弃草稿", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: {
        ...emptySettings,
        backends: [
          {
            id: "b1",
            name: "COS",
            provider: "tencent-cos",
            endpoint: "https://b1.cos.ap-chengdu.myqcloud.com",
            region: "ap-chengdu",
            bucket: "b1",
            accessKeyId: "ak",
            publicBaseUrl: "https://cdn.example.com",
            addressing: "virtual-hosted",
            enabled: true,
            lastTestStatus: "success",
            lastTestMessage: null,
            lastTestedAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
            secretConfigured: true,
          },
        ],
      },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    const add = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    await act(async () => add?.click());
    const edit = [...container.querySelectorAll("button")].find((button) => button.textContent === "editBackend");
    await act(async () => edit?.click());
    expect(document.body.textContent).toContain("discardDraftTitle");
    const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (button) => button.textContent === "discardDraftAction",
    );
    await act(async () => confirm?.click());
    expect((container.querySelector("#storage-name") as HTMLInputElement).value).toBe("COS");
    await act(async () => root.unmount());
  });
});

/** 构造存储桶 DTO（状态横幅用例） */
function makeBackend(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    name: "COS",
    provider: "tencent-cos" as const,
    endpoint: "https://b1.cos.ap-chengdu.myqcloud.com",
    region: "ap-chengdu",
    bucket: "b1",
    accessKeyId: "ak",
    publicBaseUrl: "https://cdn.example.com",
    addressing: "virtual-hosted" as const,
    enabled: true,
    lastTestStatus: "success" as const,
    lastTestMessage: null,
    lastTestedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    secretConfigured: true,
    ...overrides,
  };
}

describe("StorageSettings status banner", () => {
  it("路由指向停用后端 → 展示 broken 状态", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: {
        ...emptySettings,
        masterEnabled: true,
        backends: [makeBackend({ enabled: false })],
        routes: { ...emptySettings.routes, avatar: "b1" },
      },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    expect(container.textContent).toContain("statusRouteBroken");
    await act(async () => root.unmount());
  });

  it("在用后端未通过测试 → 展示 untested 状态", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: {
        ...emptySettings,
        masterEnabled: true,
        backends: [makeBackend({ lastTestStatus: null })],
        routes: { ...emptySettings.routes, avatar: "b1" },
      },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<StorageSettings />);
    });
    await act(async () => {});
    expect(container.textContent).toContain("statusUntested");
    await act(async () => root.unmount());
  });
});

/** 原生 setter + input 事件 */
function setInputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** 渲染并等待首屏加载 */
async function renderStorage() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<StorageSettings />);
  });
  await act(async () => {});
  return { container, root };
}

describe("StorageSettings form/routes/error coverage", () => {
  it("填写草稿后可测试与保存", async () => {
    mockTestStorageBackend.mockClear();
    mockSaveStorageBackend.mockClear();
    const { container, root } = await renderStorage();
    const add = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    await act(async () => add?.click());
    const fill = async (id: string, value: string) => {
      await act(async () => setInputValue(container.querySelector(`#${id}`) as HTMLInputElement, value));
    };
    await fill("storage-name", "COS");
    await fill("storage-region", "ap-chengdu");
    await fill("storage-bucket", "b1");
    await fill("storage-ak", "ak");
    await fill("storage-sk", "sk");
    await fill("storage-public", "https://cdn.example.com");

    const testButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "test");
    await act(async () => testButton?.click());
    expect(mockTestStorageBackend).toHaveBeenCalledTimes(1);
    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "save");
    await act(async () => saveButton?.click());
    expect(mockSaveStorageBackend).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });

  it("卡片测试与路由保存均调用对应 Action", async () => {
    mockTestStorageBackend.mockClear();
    mockSetStorageRoutes.mockClear();
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: { ...emptySettings, masterEnabled: true, backends: [makeBackend()] },
    });
    const { container, root } = await renderStorage();
    const testButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "test");
    await act(async () => testButton?.click());
    expect(mockTestStorageBackend).toHaveBeenCalledTimes(1);
    const saveRoutes = [...container.querySelectorAll("button")].find((button) => button.textContent === "saveRoutes");
    await act(async () => saveRoutes?.click());
    expect(mockSetStorageRoutes).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });

  it("加载失败展示重试，点击重试可恢复", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({ ok: false, error: { message: "boom" } });
    const { container, root } = await renderStorage();
    expect(container.textContent).toContain("loadFailed");
    const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "retry");
    await act(async () => retry?.click());
    expect(container.querySelector("#storage-master")).not.toBeNull();
    await act(async () => root.unmount());
  });

  it("总开关保存失败走本地化错误分支", async () => {
    mockSetStorageMaster.mockResolvedValueOnce({
      ok: false,
      error: { code: "RATE_LIMITED", message: "too many" },
    });
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: { ...emptySettings, masterEnabled: true },
    });
    const { container, root } = await renderStorage();
    await act(async () => (container.querySelector("#storage-master") as HTMLButtonElement).click());
    expect(mockSetStorageMaster).toHaveBeenCalledWith(false);
    await act(async () => root.unmount());
  });

  it("健康状态与删除取消可渲染", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: { ...emptySettings, masterEnabled: true, backends: [makeBackend()] },
    });
    const { container, root } = await renderStorage();
    expect(container.textContent).toContain("statusHealthy");
    const del = [...container.querySelectorAll("button")].find((button) => button.textContent === "deleteBackend");
    await act(async () => del?.click());
    const cancel = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (button) => button.textContent === "cancel",
    );
    await act(async () => cancel?.click());
    await act(async () => root.unmount());
  });
});

describe("StorageSettings select/cancel branches", () => {
  it("切换厂商清空 endpoint，路由 Select 回写 scope", async () => {
    const { container, root } = await renderStorage();
    const add = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    await act(async () => add?.click());
    const providerSelect = selectProps.find((props) => props.value === "tencent-cos");
    await act(async () => {
      (providerSelect?.onValueChange as (value: string) => void)?.("s3-compatible");
    });
    const endpoint = container.querySelector("#storage-endpoint") as HTMLInputElement;
    expect(endpoint.value).toBe("");
    await act(async () => setInputValue(endpoint, "https://s3.example.com"));
    expect(endpoint.value).toBe("https://s3.example.com");

    mockSetStorageRoutes.mockClear();
    const routeSelect = selectProps.find((props) => props.value === "local");
    await act(async () => {
      (routeSelect?.onValueChange as (value: string) => void)?.("b1");
    });
    const saveRoutes = [...container.querySelectorAll("button")].find((button) => button.textContent === "saveRoutes");
    await act(async () => saveRoutes?.click());
    expect(mockSetStorageRoutes).toHaveBeenCalled();
    const [payload] = mockSetStorageRoutes.mock.calls[0] as [Array<{ backendId: string | null }>];
    expect(payload.some((entry) => entry.backendId === "b1")).toBe(true);
    await act(async () => root.unmount());
  });

  it("取消桶表单与编辑无草稿时直接回填", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: { ...emptySettings, backends: [makeBackend()] },
    });
    const { container, root } = await renderStorage();
    const edit = [...container.querySelectorAll("button")].find((button) => button.textContent === "editBackend");
    await act(async () => edit?.click());
    expect((container.querySelector("#storage-name") as HTMLInputElement).value).toBe("COS");
    const cancel = [...container.querySelectorAll("button")].find((button) => button.textContent === "cancel");
    await act(async () => cancel?.click());
    expect(container.querySelector("#storage-name")).toBeNull();
    await act(async () => root.unmount());
  });

  it("Action 抛错与取消确认弹窗均安全收敛", async () => {
    mockSetStorageMaster.mockRejectedValueOnce(new Error("boom"));
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: { ...emptySettings, masterEnabled: true },
    });
    const { container, root } = await renderStorage();
    await act(async () => (container.querySelector("#storage-master") as HTMLButtonElement).click());
    const del = [...container.querySelectorAll("button")].find((button) => button.textContent === "deleteBackend");
    expect(del).toBeUndefined();
    await act(async () => root.unmount());
  });
});

describe("storage callback factories", () => {
  it("provider/route/close 工厂返回可用回调", () => {
    const onChange = mock(() => {});
    providerChangeHandler(onChange, "https://old.example.com")("s3-compatible");
    providerChangeHandler(onChange, "https://old.example.com")("tencent-cos");
    expect(onChange.mock.calls).toEqual([
      [{ provider: "s3-compatible", endpoint: "https://old.example.com" }],
      [{ provider: "tencent-cos", endpoint: "" }],
    ]);

    const route = mock(() => {});
    routeChangeHandler("avatar", route)("local");
    routeChangeHandler("avatar", route)("b1");
    expect(route.mock.calls).toEqual([
      ["avatar", null],
      ["avatar", "b1"],
    ]);

    const clear = mock(() => {});
    closeWhenClosed(clear)(true);
    closeWhenClosed(clear)(false);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("取消总开关与草稿确认弹窗", async () => {
    mockGetStorageSettings.mockResolvedValueOnce({
      ok: true,
      data: {
        ...emptySettings,
        masterEnabled: true,
        backends: [makeBackend()],
        routes: { ...emptySettings.routes, avatar: "b1" },
      },
    });
    const { container, root } = await renderStorage();
    await act(async () => (container.querySelector("#storage-master") as HTMLButtonElement).click());
    const cancelMaster = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (button) => button.textContent === "cancel",
    );
    await act(async () => cancelMaster?.click());

    const add = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    await act(async () => add?.click());
    const edit = [...container.querySelectorAll("button")].find((button) => button.textContent === "editBackend");
    await act(async () => edit?.click());
    const cancelDraft = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (button) => button.textContent === "cancel",
    );
    await act(async () => cancelDraft?.click());
    await act(async () => root.unmount());
  });
});

describe("StorageSettings form switches", () => {
  it("寻址 Select 与启用开关可回写草稿", async () => {
    const { container, root } = await renderStorage();
    const add = [...container.querySelectorAll("button")].find((button) => button.textContent === "addBackend");
    await act(async () => add?.click());
    const addressing = [...selectProps].toReversed().find((props) => props.value === "auto");
    await act(async () => {
      (addressing?.onValueChange as (value: string) => void)?.("path");
    });
    await act(async () => (container.querySelector("#storage-enabled") as HTMLButtonElement).click());
    expect(container.querySelector("#storage-enabled")).not.toBeNull();
    await act(async () => root.unmount());
  });
});

describe("StorageSettings load rejection", () => {
  it("加载 Action 抛错 → 展示错误态", async () => {
    mockGetStorageSettings.mockRejectedValueOnce(new Error("network"));
    const { container, root } = await renderStorage();
    expect(container.textContent).toContain("loadFailed");
    await act(async () => root.unmount());
  });
});
