"use client";

import { useSyncExternalStore } from "react";

/** 稳定的空订阅（模块级常量，避免每次渲染重建导致 useSyncExternalStore 重复订阅） */
const subscribe = () => () => {};

/**
 * Returns `true` once the component is mounted on the client (hydrated) and
 * `false` while rendering on the server, so client-only reads (e.g.
 * `sessionStorage`) stay safe during SSR.
 *
 * @returns Whether the component has hydrated on the client.
 */
export function useIsHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
