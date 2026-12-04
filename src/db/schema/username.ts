/**
 * better-auth `username` 插件在 `users` 表上的列扩展
 *
 * 官方插件 schema（`better-auth/dist/plugins/username/schema.mjs`）在 `user`
 * 模型上声明两个字段，本项目分别落为物理列：
 *
 * - `username`：唯一但可空。写入前按 `usernameNormalization`（默认小写）归一，
 *   登录/查重一律按此列匹配；`unique` 与插件 `unique: true` 对齐，
 *   保证并发注册同名时由数据库兜底拒绝。
 * - `displayUsername`：可空，保留用户输入时的原始大小写（仅展示用）。
 *
 * 列定义独立成文件（而非直接内联进 `users.ts`）是为了让「插件新增列」与
 * better-auth 核心四表字段有明确分界：上游插件增删字段时只需改本文件。
 * `users.ts` 以展开方式并入本对象，`schema.users` 已在 `config.ts` 的
 * `authAdapterSchema.user` 注册，新增列被 drizzle adapter 自动识别，
 * 无需再改 adapter 映射。
 */
import { text } from "drizzle-orm/pg-core";

/**
 * `username` 插件要求的 `users` 扩展列。
 *
 * @remarks 必须是列构建器（非已建表列）：由 `users.ts` 在 `pgTable` 定义内展开。
 */
export const usernameColumns = {
  /** 归一化登录名（小写；未设置 username 的存量用户为 null） */
  username: text("username").unique(),
  /** 展示用登录名（保留用户输入大小写；未设置为 null） */
  displayUsername: text("display_username"),
};

/**
 * 行类型经 drizzle 推导：`User` / `NewUser`（`users.ts`）已含
 * `username: string | null` 与 `displayUsername: string | null`，无需另建类型。
 */
