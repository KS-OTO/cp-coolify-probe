import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
const url =
  DATABASE_URL.includes("sslmode") || DATABASE_URL.includes("ssl")
    ? DATABASE_URL
    : DATABASE_URL + "?sslmode=require";

const sql = postgres(url, { max: 1, connect_timeout: 10 });

try {
  // 1. 添加 better-auth 需要的缺失列
  console.log("1. Adding missing columns...");
  await sql.unsafe(`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS id_token text`);
  console.log("   + id_token ✅");
  await sql.unsafe(
    `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS access_token_expires_at timestamp without time zone`,
  );
  console.log("   + access_token_expires_at ✅");
  await sql.unsafe(
    `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS refresh_token_expires_at timestamp without time zone`,
  );
  console.log("   + refresh_token_expires_at ✅");
  await sql.unsafe(`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS scope text`);
  console.log("   + scope ✅");

  // 2. 删除数据库中多余的 expires_at 列（不在 Drizzle schema 中）
  console.log("\n2. Dropping orphan column...");
  await sql.unsafe(`ALTER TABLE accounts DROP COLUMN IF EXISTS expires_at`);
  console.log("   - expires_at ✅");

  // 3. 验证最终结构
  const cols = await sql.unsafe(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_name = 'accounts'
    ORDER BY ordinal_position
  `);
  console.log("\n3. Final accounts columns:");
  cols.forEach((c) => console.log(`   ${c.column_name} (${c.data_type})`));

  console.log("\n✅ Schema alignment complete!");
} catch (e) {
  console.error("Error:", e instanceof Error ? e.message : String(e));
} finally {
  await sql.end();
  process.exit(0);
}
