import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

const toastErrorMock = mock((_message: string) => {});

mock.module("sonner", () => ({ toast: { error: toastErrorMock } }));

// mock.module 必须先于被测模块加载生效，故此处动态 import（静态 import 会提前解析 sonner）。
// 同上：@orpc/client 仅在用例中构造 ORPCError，需在 sonner mock 之后加载。
const { ORPCError } = await import("@orpc/client");
const { toastError } = await import("./toast-error");

describe("toastError", () => {
  beforeEach(() => {
    toastErrorMock.mockClear();
  });

  afterEach(() => {
    toastErrorMock.mockClear();
  });

  it("ORPCError 使用其 message", () => {
    toastError(new ORPCError("BAD_REQUEST", { message: "邮箱已被占用" }), "操作失败");
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
    expect(toastErrorMock).toHaveBeenLastCalledWith("邮箱已被占用");
  });

  it("普通 Error 使用其 message", () => {
    toastError(new Error("网络连接超时"), "操作失败");
    expect(toastErrorMock).toHaveBeenLastCalledWith("网络连接超时");
  });

  it("字符串原样提示（去除首尾空白）", () => {
    toastError("  名称重复  ", "操作失败");
    expect(toastErrorMock).toHaveBeenLastCalledWith("名称重复");
  });

  it("未知错误退回兜底文案", () => {
    toastError({ code: 500 }, "操作失败");
    expect(toastErrorMock).toHaveBeenLastCalledWith("操作失败");
    toastError(undefined, "操作失败");
    expect(toastErrorMock).toHaveBeenLastCalledWith("操作失败");
    expect(toastErrorMock).toHaveBeenCalledTimes(2);
  });

  it("空 message / 空字符串退回兜底文案（不泄露堆栈）", () => {
    toastError(new Error("   "), "操作失败");
    expect(toastErrorMock).toHaveBeenLastCalledWith("操作失败");
    toastError("", "操作失败");
    expect(toastErrorMock).toHaveBeenLastCalledWith("操作失败");
  });
});
