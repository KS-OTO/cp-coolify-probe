/// <reference lib="dom" />
/**
 * 兼容入口：共享实现位于 `@/lib/ui/test-utils`（Docker 类型检查不携带 tests/）。
 */
export { click, queryOrThrow, renderComponent, setValue } from "@/lib/ui/test-utils";
