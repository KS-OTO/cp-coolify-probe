/**
 * 策略快照契约单测（P2-05 / APP API-68）：错误表、鉴权面与输出形状。
 *
 * 路由元信息（method/path/successStatus/tags）在 `contracts.test.ts` 统一断言，
 * 此处只覆盖快照独有的错误契约与 schema 形状。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { SNAPSHOT_ERROR_CODES, snapshotContract, snapshotErrors } from "./snapshot-contracts";

const SNAPSHOT = snapshotContract.getPolicySnapshot;

/** 契约节点上的 oRPC 元信息（schema 在 `inputSchemas`/`outputSchemas`） */
interface NodeInternals {
  "~orpc": {
    inputSchemas: [unknown, ...unknown[]];
    outputSchemas: [unknown, ...unknown[]];
    meta?: unknown;
  };
}

const internals = (SNAPSHOT as unknown as NodeInternals)["~orpc"];

describe("snapshotContract（APP API-68）", () => {
  it("错误码表覆盖 401/403/409/422/429 且无重复状态歧义", () => {
    expect(Object.values(SNAPSHOT_ERROR_CODES).toSorted()).toEqual([
      "EC-03",
      "EC-04",
      "EC-29",
      "EC-55",
      "EC-82",
      "RATE_LIMITED",
    ]);
    const statuses = Object.values(snapshotErrors).map((error) => error.status);
    expect(statuses.toSorted()).toEqual([401, 401, 403, 409, 422, 429]);
  });

  it("仅设备令牌鉴权（账号令牌不可直接拉取）", () => {
    const meta = getOpenAPIMeta(SNAPSHOT) as {
      path?: string;
      method?: string;
      spec?: <T extends object>(current: T) => T & { security: unknown };
    };
    // `security` 由 `spec` 回调在生成期写回（静态字段不被消费）
    expect(meta.spec?.({})).toEqual({ security: [{ deviceTokenAuth: [] }] });
    expect(meta.path).toBe("/api/v1/policies/{policyId}/policy");
    expect(meta.method).toBe("GET");
  });

  it("输入只接受 policyId / include / ifNoneMatch", () => {
    const [input] = internals.inputSchemas;
    const schema = input as { parse: (value: unknown) => unknown };
    expect(schema.parse({ policyId: "pp_01" })).toMatchObject({ policyId: "pp_01" });
    expect(() => schema.parse({ policyId: "pp_01", include: "everything" })).toThrow();
    expect(() => schema.parse({})).toThrow();
  });

  it("输出接受完整快照与 304 精简体（三段皆可选）", () => {
    const [output] = internals.outputSchemas;
    const schema = output as { parse: (value: unknown) => unknown };
    const base = {
      policyRevision: 1,
      etag: 'W/"0123456789abcdef0123456789abcdef"',
      minAppVersion: "2.0.0",
      notModified: false,
      entriesCount: 0,
      entriesRevision: 0,
      mergeSpecVersion: "1",
      generatedAt: "2026-11-21T00:00:00.000Z",
      selectionSnapshotAt: "2026-11-21T00:00:00.000Z",
    };

    expect(schema.parse(base)).toMatchObject({ policyRevision: 1 });
    expect(
      schema.parse({
        ...base,
        notModified: true,
        networkPolicy: {
          resolutionMode: "system",
          dnsMode: null,
          upstreams: [],
          upstreamMode: "load_balance",
          timeoutMs: 5000,
          bootstrapDns: [],
          fallbackUpstreams: [],
          blockMode: "nxdomain",
          blockCustomIps: [],
        },
      }),
    ).toMatchObject({ notModified: true });
    expect(() => schema.parse({ ...base, notModified: "yes" })).toThrow();
  });
});
