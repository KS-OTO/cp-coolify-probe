/// <reference lib="dom" />

/**
 * useResendCooldown 倒计时 hook 测试。
 *
 * 用户故事：作为用户，我点击"重新发送"后，希望倒计时从 60 秒开始每秒递减、到达 0 时停止，
 * 期间 `isCoolingDown` 保持 true（按钮禁用），避免触发服务端限流。
 *
 * 契约：
 * - 初始值映射：initialSeconds=N → cooldown=N 且 isCoolingDown=true；默认 0 → 不启动定时器
 * - 每秒递减直至 0，期间 isCoolingDown=true；到达 0 后停止（额外 tick 保持 0）
 * - startCooldown() 重置为默认 RESEND_COOLDOWN_SECONDS（60），startCooldown(N) 使用自定义秒数
 * - RESEND_COOLDOWN_SECONDS 常量为 60
 *
 * @remarks 测试注入可控的全局定时器（捕获 setInterval 回调并手动触发），
 * 不依赖真实 1 秒等待，保证测试确定性与速度。
 */
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { RESEND_COOLDOWN_SECONDS, useResendCooldown } from "./use-resend-cooldown";

// ---- 可控定时器：捕获 setInterval 回调，手动 tick ----
type IntervalCallback = () => void;

const originalSetInterval = globalThis.setInterval.bind(globalThis);
const originalClearInterval = globalThis.clearInterval.bind(globalThis);

let capturedInterval: IntervalCallback | null = null;
let scheduledIntervals = 0;

function installControllableTimers() {
  scheduledIntervals = 0;
  capturedInterval = null;
  globalThis.setInterval = ((callback: TimerHandler) => {
    scheduledIntervals += 1;
    capturedInterval = callback as IntervalCallback;
    return scheduledIntervals;
  }) as typeof setInterval;
  globalThis.clearInterval = (() => {}) as typeof clearInterval;
}

function restoreTimers() {
  globalThis.setInterval = originalSetInterval;
  globalThis.clearInterval = originalClearInterval;
}

/** 触发一次 1 秒 tick（若当前已订阅定时器） */
function tick() {
  act(() => {
    capturedInterval?.();
  });
}

function renderHook<T>(use: () => T) {
  let latest: T;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  function Harness() {
    latest = use();
    return null;
  }
  act(() => {
    root.render(React.createElement(Harness));
  });
  return {
    get result() {
      return latest;
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

afterEach(() => {
  restoreTimers();
});

describe("useResendCooldown", () => {
  it("初始值映射：initialSeconds=3 → cooldown=3 且 isCoolingDown=true", () => {
    installControllableTimers();
    const hook = renderHook(() => useResendCooldown(3));
    expect(hook.result.cooldown).toBe(3);
    expect(hook.result.isCoolingDown).toBe(true);
    hook.unmount();
  });

  it("默认 initialSeconds=0 → cooldown=0、isCoolingDown=false，且不启动定时器", () => {
    installControllableTimers();
    const hook = renderHook(() => useResendCooldown());
    expect(hook.result.cooldown).toBe(0);
    expect(hook.result.isCoolingDown).toBe(false);
    expect(scheduledIntervals).toBe(0);
    hook.unmount();
  });

  it("每秒递减直至 0，期间保持 isCoolingDown", () => {
    installControllableTimers();
    const hook = renderHook(() => useResendCooldown(2));
    tick();
    expect(hook.result.cooldown).toBe(1);
    expect(hook.result.isCoolingDown).toBe(true);
    tick();
    expect(hook.result.cooldown).toBe(0);
    expect(hook.result.isCoolingDown).toBe(false);
    hook.unmount();
  });

  it("到达 0 后停止：额外 tick 保持 0", () => {
    installControllableTimers();
    const hook = renderHook(() => useResendCooldown(1));
    tick();
    expect(hook.result.cooldown).toBe(0);
    tick();
    expect(hook.result.cooldown).toBe(0);
    expect(hook.result.isCoolingDown).toBe(false);
    hook.unmount();
  });

  it("startCooldown() 重置为默认 RESEND_COOLDOWN_SECONDS（60）并继续递减", () => {
    installControllableTimers();
    const hook = renderHook(() => useResendCooldown(0));
    act(() => {
      hook.result.startCooldown();
    });
    expect(hook.result.cooldown).toBe(RESEND_COOLDOWN_SECONDS);
    expect(hook.result.isCoolingDown).toBe(true);
    tick();
    expect(hook.result.cooldown).toBe(RESEND_COOLDOWN_SECONDS - 1);
    hook.unmount();
  });

  it("startCooldown(5) 使用自定义秒数", () => {
    installControllableTimers();
    const hook = renderHook(() => useResendCooldown(0));
    act(() => {
      hook.result.startCooldown(5);
    });
    expect(hook.result.cooldown).toBe(5);
    expect(hook.result.isCoolingDown).toBe(true);
    hook.unmount();
  });

  it("RESEND_COOLDOWN_SECONDS 常量为 60", () => {
    expect(RESEND_COOLDOWN_SECONDS).toBe(60);
  });
});
