// 直接执行迁移 SQL
import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("DATABASE_URL not set");
  process.exit(1);
}

let url = DATABASE_URL;
if (!url.includes("sslmode") && !url.includes("ssl")) {
  url += url.includes("?") ? "&" : "?";
  url += "sslmode=require";
}

const sql = postgres(url, { max: 1, connect_timeout: 10 });

async function run() {
  try {
    // 1. 删除 accounts 表的复合主键约束
    console.log("1. Dropping composite PK...");
    await sql.unsafe(
      `ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "accounts_provider_id_account_id_pk"`,
    );
    console.log("   ✅ Done");

    // 2. 创建唯一索引
    console.log("2. Creating unique index...");
    await sql.unsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "accounts_provider_id_account_id_index" ON "accounts" USING btree ("provider_id","account_id")`,
    );
    console.log("   ✅ Done");

    // 3. 验证
    const constraints = await sql.unsafe(`
      SELECT conname, contype 
      FROM pg_constraint 
      WHERE conrelid = 'accounts'::regclass 
      AND contype IN ('p', 'u')
    `);
    console.log("3. Current constraints:", JSON.stringify(constraints));

    const indexes = await sql.unsafe(`
      SELECT indexname 
      FROM pg_indexes 
      WHERE tablename = 'accounts'
    `);
    console.log("4. Current indexes:", JSON.stringify(indexes));

    console.log("\n✅ Migration complete!");
  } catch (e) {
    console.error("Error:", e instanceof Error ? e.message : String(e));
  } finally {
    await sql.end();
    process.exit(0);
  }
}

await run();
