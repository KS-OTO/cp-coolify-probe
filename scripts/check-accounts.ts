import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
const url =
  DATABASE_URL.includes("sslmode") || DATABASE_URL.includes("ssl")
    ? DATABASE_URL
    : DATABASE_URL + "?sslmode=require";

const sql = postgres(url, { max: 1, connect_timeout: 10 });

// Show column details
const cols = await sql.unsafe(`
  SELECT column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
  WHERE table_name = 'accounts'
  ORDER BY ordinal_position
`);
console.log("=== accounts columns ===");
cols.forEach((c) => console.log(JSON.stringify(c)));

// Show constraints
const constraints = await sql.unsafe(`
  SELECT conname, contype, pg_get_constraintdef(oid) as def
  FROM pg_constraint
  WHERE conrelid = 'accounts'::regclass
`);
console.log("\n=== accounts constraints ===");
constraints.forEach((c) => console.log(JSON.stringify(c)));

await sql.end();
