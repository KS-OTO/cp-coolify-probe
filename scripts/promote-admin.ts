import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
const url =
  DATABASE_URL.includes("sslmode") || DATABASE_URL.includes("ssl")
    ? DATABASE_URL
    : DATABASE_URL + "?sslmode=require";

const sql = postgres(url, { max: 1, connect_timeout: 10 });

const result = await sql.unsafe(`
  UPDATE users SET role = 'admin' WHERE email = 'admin@local.dev' RETURNING email, role
`);
console.log("Updated:", result);

await sql.end();
