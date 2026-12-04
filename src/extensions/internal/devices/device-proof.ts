/**
 * `deviceProof` 验签与防重放（C-13；`docs/contracts/signing/SPEC.md`）。
 *
 * 顺序固定：**签名 → 时间窗 → nonce 去重**。无效签名不消耗 nonce，
 * 避免攻击者用垃圾签名提前占位真实请求。nonce 表为进程内 Map
 * （P2 迁 Redis 后替换实现，不改调用方）。
 */
import { ORPCError } from "@orpc/server";

import { buildProofString, type ProofPurpose, verifyDeviceProof } from "@/lib/contract/proof";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/** `deviceProof` 时间窗（C-13：±300s） */
export const PROOF_CLOCK_SKEW_MS = 300_000;
/** nonce 去重 TTL（大于时间窗即可阻断重放） */
const NONCE_TTL_MS = 600_000;
/** nonce 表上限（防内存无界） */
const NONCE_MAX_ENTRIES = 10_000;

/** 已用 nonce：key = `purpose\nnonce`，value = 过期时刻（ms） */
const usedNonces = new Map<string, number>();

/** 签名失败时可用的契约错误码 */
export type ProofInvalidCode =
  | typeof DEVICE_ERROR_CODES.unauthorized
  | typeof DEVICE_ERROR_CODES.forbidden
  | typeof DEVICE_ERROR_CODES.proofInvalid;

/** proof 校验入参 */
export interface ProofGuardInput {
  /** HTTP 方法（已大写） */
  method: string;
  /** 契约路径（含 `/api/v1` 前缀与实参） */
  path: string;
  /** 用途（C-13） */
  purpose: ProofPurpose;
  /** 稳定 body */
  body: string;
  /** 验签公钥（SPKI base64） */
  publicKeySpki: string;
  /** 端侧证明 */
  proof: { nonce: string; timestamp: string; signature: string };
  /** 签名失败时的错误码（换钥场景收敛为 403） */
  invalidCode: ProofInvalidCode;
}

/**
 * 解析 proof 时间戳（Unix 秒/毫秒数字串或 RFC3339）。
 *
 * @param raw - 原始时间戳
 * @returns 毫秒时间戳
 * @throws {@link ORPCError} `EC-04`（proof 时间戳不可解析）
 */
function parseProofTimestamp(raw: string): number {
  const numeric = /^\d{10,}$/.test(raw) ? Number(raw) : Date.parse(raw);
  if (!Number.isFinite(numeric)) {
    throw new ORPCError(DEVICE_ERROR_CODES.unauthorized, {
      message: deviceErrors[DEVICE_ERROR_CODES.unauthorized].message,
    });
  }
  // 允许 10 位 Unix 秒（< 1e12 视为秒）
  return numeric < 1e12 ? numeric * 1000 : numeric;
}

/**
 * 校验 `deviceProof`。
 *
 * @param input - 校验入参
 * @throws {@link ORPCError} `EC-04`（签名/时间窗）/ `EC-29`（换钥签名）/ `EC-59`（同意写入签名）/
 * `EC-98`（重放）
 */
export function assertProof(input: ProofGuardInput): void {
  const message = buildProofString({
    method: input.method,
    path: input.path,
    purpose: input.purpose,
    body: input.body,
    nonce: input.proof.nonce,
    timestamp: input.proof.timestamp,
  });
  if (!verifyDeviceProof(input.publicKeySpki, message, input.proof.signature)) {
    throw new ORPCError(input.invalidCode, { message: deviceErrors[input.invalidCode].message });
  }

  const now = Date.now();
  if (Math.abs(now - parseProofTimestamp(input.proof.timestamp)) > PROOF_CLOCK_SKEW_MS) {
    throw new ORPCError(DEVICE_ERROR_CODES.unauthorized, {
      message: "deviceProof 时间戳越界",
    });
  }

  const nonceKey = `${input.purpose}\n${input.proof.nonce}`;
  const expiresAt = usedNonces.get(nonceKey);
  if (expiresAt !== undefined && expiresAt > now) {
    throw new ORPCError(DEVICE_ERROR_CODES.replay, {
      message: deviceErrors[DEVICE_ERROR_CODES.replay].message,
    });
  }
  usedNonces.set(nonceKey, now + NONCE_TTL_MS);
  if (usedNonces.size > NONCE_MAX_ENTRIES) {
    const oldest = usedNonces.keys().next();
    if (!oldest.done) usedNonces.delete(oldest.value);
  }
}

/** 清空 nonce 表（仅测试使用） */
export function resetProofNonces(): void {
  usedNonces.clear();
}
