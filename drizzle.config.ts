import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set. Check your .env.local file.");
}

export default defineConfig({
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url },
  // strict：迁移含数据丢失语句时需 TTY 确认；CI（GitHub Actions）无 TTY 会静默退出，
  // 故 CI 环境关闭确认（全新空库无可丢失数据），本地/生产保留防护
  strict: !process.env.CI,
  verbose: true,
  schemaFilter: ["public"],
  tablesFilter: ["!_drizzle_migrations"],
});
