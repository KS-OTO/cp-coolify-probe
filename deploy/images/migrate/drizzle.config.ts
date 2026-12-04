import { defineConfig } from "drizzle-kit";

/**
 * migrate 镜像专用配置：只声明迁移目录与连接串。
 *
 * 刻意不 import `src/db/schema`——`drizzle-kit migrate` 只回放 `./drizzle` 下的
 * 迁移文件，不需要 schema 入口；带上 schema 会迫使镜像 COPY 整棵业务模块依赖
 * （`@/schemas/*`、`@/lib/*`），一旦 drizzle-kit 升级改为校验 schema 就会在
 * 迁移容器内报模块缺失。schema 变更仍由开发机 `db:generate` 负责。
 */
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set. Provide it via container env.");
}

export default defineConfig({
  dialect: "postgresql",
  out: "./drizzle",
  dbCredentials: { url: databaseUrl },
});
