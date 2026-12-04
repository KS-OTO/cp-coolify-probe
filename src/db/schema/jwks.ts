/**
 * better-auth 官方 JWT 插件表（`better-auth/plugins` 的 `jwt()`）。
 *
 * OAuth Provider 依赖 JWT 插件签发 ID Token / JWT 访问令牌，并对外暴露
 * `/api/auth/jwks` 公钥集。插件把生成的密钥对持久化在 `jwks` 表：
 *
 * - `publicKey` / `privateKey`：密钥材料（PEM/JSON，插件自管）
 * - `createdAt`：生成时间（必填）
 * - `expiresAt`：过期时间（可选，轮换宽限期）
 * - `alg` / `crv`：算法与曲线（可选）
 *
 * @remarks
 * - 模型名 `jwks` 必须注册进 drizzle adapter schema map（config.ts / cli.ts），
 *   否则签发 ID Token 时抛「model jwks not found」；
 * - `privateKey` 是敏感列：仅服务端 DB 访问，禁止经任何 API 返回。
 */
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** JWT 签名密钥表（better-auth `jwks` 模型） */
export const jwks = pgTable("jwks", {
  /** 主键（adapter 生成） */
  id: text("id").primaryKey(),
  /** 公钥（插件自管格式） */
  publicKey: text("public_key").notNull(),
  /** 私钥（敏感；插件自管格式） */
  privateKey: text("private_key").notNull(),
  /** 生成时间 */
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** 过期时间（轮换宽限期） */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  /** 签名算法 */
  alg: text("alg"),
  /** 椭圆曲线 */
  crv: text("crv"),
});

/** JWT 密钥行类型 */
export type JwksRow = typeof jwks.$inferSelect;
