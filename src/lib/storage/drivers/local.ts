/**
 * 本地文件存储驱动：写本地卷，经 `/api/uploads/{key}` 路由公开读取。
 *
 * 开源自部署的零配置默认驱动（不依赖任何外部服务）；生产可用 OpenResty
 * alias 静态直出 `STORAGE_LOCAL_ROOT` 目录以绕过应用路由（见密钥/部署文档）。
 */
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve as resolvePath, sep } from "node:path";

import { errnoCode } from "@/lib/errors";
import { nonEmpty } from "@/lib/text";

import { assertSafeObjectKey } from "../keys";
import type { StorageEnv } from "../registry";
import type { StorageDriver } from "../types";

/**
 * 解析本地存储根目录（绝对路径）。
 *
 * @param env - 环境变量视图
 * @returns 根目录绝对路径（默认 `./data/uploads`）
 */
function resolveLocalRoot(env: StorageEnv): string {
  return resolvePath(nonEmpty(env.STORAGE_LOCAL_ROOT, join(process.cwd(), "data", "uploads")));
}

/**
 * 创建本地文件存储驱动。
 *
 * @param env - 环境变量视图（STORAGE_LOCAL_ROOT / STORAGE_LOCAL_PUBLIC_BASE_URL）
 * @returns local 存储驱动实例
 */
export function createLocalDriver(env: StorageEnv = process.env): StorageDriver {
  const root = resolveLocalRoot(env);
  const publicBase = nonEmpty(env.STORAGE_LOCAL_PUBLIC_BASE_URL, "/api/uploads").replace(
    /\/+$/,
    "",
  );

  /** 解析键到绝对路径并双重校验（字符集 + root 包含性），防路径穿越 */
  async function pathFor(key: string): Promise<string> {
    assertSafeObjectKey(key);
    const absolute = resolvePath(root, key);
    if (absolute !== root && !absolute.startsWith(root + sep)) {
      throw new Error("非法对象键：越出存储根目录");
    }
    return absolute;
  }

  return {
    name: "local",

    async putObject(key, data, _contentType) {
      assertSafeObjectKey(key);
      const absolute = await pathFor(key);
      await mkdir(join(absolute, ".."), { recursive: true });
      // Content-Type 不落盘：/api/uploads 路由按键扩展名判定响应类型
      await writeFile(absolute, data);
    },

    async deleteObject(key) {
      const absolute = await pathFor(key);
      try {
        await unlink(absolute);
      } catch (error) {
        // 对象不存在视为删除成功（幂等）；其余错误上抛
        if (errnoCode(error) !== "ENOENT") throw error;
      }
    },

    publicUrl(key) {
      return `${publicBase}/${key}`;
    },

    presignGet() {
      throw new Error("local 驱动对象为公开读，无需预签名");
    },

    async readObject(key) {
      const absolute = await pathFor(key);
      try {
        return new Uint8Array(await readFile(absolute));
      } catch (error) {
        if (errnoCode(error) === "ENOENT") return null;
        throw error;
      }
    },
  };
}
