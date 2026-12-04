/**
 * 错误目录查询（运行期入口）。
 *
 * `ERROR_CATALOG` 是生成物；本模块提供带语义的查询函数，避免调用方直接摸表。
 */

import type { ErrorCatalogEntry } from "./envelope";
import { ERROR_CATALOG, ERROR_CATALOG_SIZE } from "./error-catalog.generated";

export { ERROR_CATALOG, ERROR_CATALOG_SIZE };

/**
 * 按码值查目录（含空号与 draft）。
 *
 * @param code - 机器码 `EC-nn`
 * @returns 条目或 undefined
 */
export function lookupError(code: string): ErrorCatalogEntry | undefined {
  return ERROR_CATALOG[code];
}

/**
 * 查**可作为响应体**的码。
 *
 * 四类不算：空号（`httpStatus: []`，如 EC-71）、`disposition: reserved`
 * （已公告保留不再返回，如 EC-28）、端侧本地码（`clientSideOnly: true`，
 * 如 EC-43/EC-95——服务端返回同码即契约违规），以及目录里根本没有的码。
 * 本函数是唯一判定入口，调用方不得绕过它自行放行 `clientSideOnly` 条目。
 *
 * @param code - 机器码
 * @returns 可返回的条目或 undefined
 */
export function lookupReturnableError(code: string): ErrorCatalogEntry | undefined {
  const entry = lookupError(code);
  if (
    !entry ||
    entry.httpStatus.length === 0 ||
    entry.disposition === "reserved" ||
    entry.clientSideOnly
  ) {
    return undefined;
  }
  return entry;
}
