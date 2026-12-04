import { check } from "k6";
/**
 * 数据面心跳压测（P3-05 验收：500 VU × 1 分钟，p95 ≤ 300ms，错误率 < 0.1%）。
 *
 * 运行（k6 需单独安装；本仓库不内置二进制）：
 *   DATA_PLANE_URL=http://127.0.0.1:3001 DEVICE_TOKEN=dst_xxx k6 run tests/perf/heartbeat.js
 *
 * 说明：心跳为设备令牌通道，令牌须提前通过邀请激活取得（`dst_` 前缀）；
 * 服务端限流 12 次/分钟/设备——压测须使用**专用设备**并临时放宽（`E2E_DISABLE_RATE_LIMIT`
 * 仅非生产生效），否则 429 会污染错误率指标。
 */
import http from "k6/http";

const BASE_URL = __ENV.DATA_PLANE_URL || "http://127.0.0.1:3001";
const DEVICE_TOKEN = __ENV.DEVICE_TOKEN || "";

export const options = {
  scenarios: {
    heartbeat: {
      executor: "constant-vus",
      vus: Number(__ENV.VUS || 500),
      duration: __ENV.DURATION || "60s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.001"],
    "http_req_duration{endpoint:heartbeat}": ["p(95)<300"],
  },
};

/** 每次迭代上报一次心跳（体为空对象；服务端按令牌识别设备） */
export default function heartbeat() {
  const res = http.post(`${BASE_URL}/api/v1/devices/self/heartbeat`, JSON.stringify({}), {
    headers: {
      "content-type": "application/json",
      "x-api-version": "2",
      ...(DEVICE_TOKEN ? { authorization: `Bearer ${DEVICE_TOKEN}` } : {}),
    },
    tags: { endpoint: "heartbeat" },
  });
  check(res, { "heartbeat 200": (r) => r.status === 200 });
}
