/** 数据库连接测试脚本 */
import postgres from "postgres";

import { displayText } from "@/lib/text";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("DATABASE_URL not set");
  process.exit(1);
}

// 确保 SSL 参数存在（Supabase 需要）
let url = DATABASE_URL;
if (!url.includes("sslmode")) {
  url += url.includes("?") ? "&" : "?";
  url += "sslmode=require";
}

const sql = postgres(url, {
  max: 1,
  connect_timeout: 10,
  idle_timeout: 10,
});

// 15秒超时
const timeout = setTimeout(() => {
  console.log("TIMEOUT: DB connection failed after 15s");
  void sql.end();
  process.exit(1);
}, 15000);

try {
  const r = await sql`SELECT 1 AS test`;
  console.log("OK:", r);
  const tables =
    await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`;
  console.log(
    "Tables:",
    tables.map((row) => displayText(row.table_name)),
  );
  clearTimeout(timeout);
  await sql.end();
  process.exit(0);
} catch (e) {
  console.log("ERR:", e instanceof Error ? e.message : String(e));
  clearTimeout(timeout);
  await sql.end();
  process.exit(1);
}
