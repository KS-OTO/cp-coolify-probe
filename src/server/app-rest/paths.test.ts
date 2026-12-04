/**
 * App REST 路径判定（P3-05）：版本闸门豁免与数据面归属。
 */
import { describe, expect, it } from "bun:test";

import {
  APP_REST_ALLOWED_METHODS,
  APP_REST_DOCS_PATH_PREFIX,
  DATA_PLANE_OWNED_PATHS,
  HEARTBEAT_PATH,
  isDataPlaneOwned,
  requiresApiVersion,
} from "./paths";

describe("requiresApiVersion（C-05：仅 /v1/**，文档豁免）", () => {
  it("业务路径需要版本头", () => {
    expect(requiresApiVersion("/api/v1/rules")).toBe(true);
    expect(requiresApiVersion(HEARTBEAT_PATH)).toBe(true);
  });

  it("文档路径与子路径豁免（UI 与 spec.json）", () => {
    expect(requiresApiVersion(APP_REST_DOCS_PATH_PREFIX)).toBe(false);
    expect(requiresApiVersion(`${APP_REST_DOCS_PATH_PREFIX}/spec.json`)).toBe(false);
  });

  it("前缀相似但不同路径不豁免", () => {
    expect(requiresApiVersion(`${APP_REST_DOCS_PATH_PREFIX}x`)).toBe(true);
  });
});

describe("isDataPlaneOwned（约束⑦：迁出路径 Next 侧 404）", () => {
  it("未声明 DATA_PLANE_TAKEOVER → 全部由 Next 服务", () => {
    expect(isDataPlaneOwned(HEARTBEAT_PATH, {})).toBe(false);
  });

  it("声明 heartbeat（含空格/大小写）→ 心跳路径归属数据面", () => {
    expect(isDataPlaneOwned(HEARTBEAT_PATH, { DATA_PLANE_TAKEOVER: " HeartBeat " })).toBe(true);
    expect(isDataPlaneOwned(HEARTBEAT_PATH, { DATA_PLANE_TAKEOVER: "heartbeat,metrics" })).toBe(true);
  });

  it("声明 heartbeat 但不影响其它路径", () => {
    expect(isDataPlaneOwned("/api/v1/devices", { DATA_PLANE_TAKEOVER: "heartbeat" })).toBe(false);
  });

  it("未支持的取值不触发迁出（防止配置拼错即断流）", () => {
    expect(isDataPlaneOwned(HEARTBEAT_PATH, { DATA_PLANE_TAKEOVER: "metrics" })).toBe(false);
  });
});

describe("常量", () => {
  it("白名单仅含心跳；方法表含 HEAD 与 OPTIONS", () => {
    expect(DATA_PLANE_OWNED_PATHS).toEqual([HEARTBEAT_PATH]);
    expect(APP_REST_ALLOWED_METHODS).toBe("GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
  });
});
