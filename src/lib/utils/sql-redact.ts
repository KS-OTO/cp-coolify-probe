/**
 * SQL 日志敏感参数脱敏（dev 环境，SEC-3）。
 *
 * 会话 token、密码哈希、OAuth client_secret、API Key 哈希等凭据材料
 * 不得以明文形式落入日志；命中敏感列的绑定参数替换为 `[REDACTED]`。
 */

/**
 * 敏感列名集合（INSERT 列清单匹配用小写比较）。
 */
const SENSITIVE_COLUMN_NAMES = new Set([
  "token",
  "password",
  "client_secret",
  "key_hash",
  "access_token",
  "refresh_token",
  "id_token",
  "secret",
]);

/**
 * 敏感列名匹配（含 $N 占位符关联）。
 *
 * 匹配形如 `"token" = $1` / `"password" = $2` / `client_secret = $3` 的片段，
 * 捕获占位符序号用于定位对应绑定参数。
 */
const SENSITIVE_COLUMN_PATTERN =
  /"?(?:token|password|client_secret|key_hash|access_token|refresh_token|id_token|secret)"?\s*(?:=)\s*\$(\d+)/gi;

/**
 * INSERT 语句列清单-VALUES 占位符映射匹配。
 *
 * 匹配形如 `insert into "users" ("id","email","password",...) values ($1,$2,$3,...)`
 * 的片段，按列名位置对应 VALUES 占位符序号（SEC-3 注册路径脱敏）。
 */
const INSERT_PATTERN = /insert\s+into\s+["\w.]+\s*\(([^)]*)\)\s*values\s*\(([^)]*)\)/gi;

/**
 * 对 INSERT 语句的敏感列绑定参数打码。
 *
 * @param query - 原始 SQL
 * @param redacted - 待打码的参数数组（原地修改）
 */
function redactInsertParams(query: string, redacted: unknown[]): void {
  for (const match of query.matchAll(INSERT_PATTERN)) {
    // 模式保证捕获组存在（INSERT_PATTERN 含两个必选括号组）
    const columns = match[1]!
      .split(",")
      .map((col) => col.trim().replace(/^"|"$/g, "").toLowerCase());
    const placeholders = [...match[2]!.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
    columns.forEach((column, index) => {
      const placeholder = placeholders[index];
      if (
        placeholder !== undefined &&
        placeholder >= 1 &&
        placeholder <= redacted.length &&
        SENSITIVE_COLUMN_NAMES.has(column)
      ) {
        redacted[placeholder - 1] = "[REDACTED]";
      }
    });
  }
}

/**
 * 对 SQL 绑定参数做敏感列脱敏。
 *
 * 覆盖两类形态：`列名 = $N`（SELECT/UPDATE/WHERE）与
 * `INSERT INTO ... (列清单) VALUES ($N...)`（按列位置映射）。
 *
 * @param query - 原始 SQL（含 $N 占位符）
 * @param params - 绑定参数
 * @returns 脱敏后的参数副本（原数组不变）
 */
export function redactSensitiveParams(query: string, params: unknown[]): unknown[] {
  const redacted = [...params];
  for (const match of query.matchAll(SENSITIVE_COLUMN_PATTERN)) {
    const index = Number(match[1]);
    if (index >= 1 && index <= redacted.length) {
      redacted[index - 1] = "[REDACTED]";
    }
  }
  redactInsertParams(query, redacted);
  return redacted;
}
