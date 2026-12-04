import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
const url =
  DATABASE_URL.includes("sslmode") || DATABASE_URL.includes("ssl")
    ? DATABASE_URL
    : DATABASE_URL + "?sslmode=require";

const sql = postgres(url, { max: 1, connect_timeout: 10 });

const result = await sql.unsafe(`
  INSERT INTO accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
  VALUES ('test_insert_1', 'test_insert_1', 'credential', 'test_insert_1', 'hash', NOW(), NOW())
  RETURNING id
`);
console.log("Insert OK:", result);

// Clean up
await sql.unsafe(`DELETE FROM accounts WHERE id = 'test_insert_1'`);
console.log("Cleanup done");

await sql.end();
