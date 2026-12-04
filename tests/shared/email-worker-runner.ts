/**
 * 单次消费 worker 子进程（E2E 专用）：打包 + 运行。
 *
 * 打包原因：生产 worker 渲染 React Email 需要 react-dom/server，而 `server-only`
 * 只能在 react-server 条件下加载为 no-op——同一进程条件互斥。测试侧以 react-server
 * 条件打包（server-only 内联空导出）+ react-dom 外置（运行时普通条件解析），
 * 得到可独立运行的 worker 产物；渲染与 SMTP 均为真实生产代码路径。
 */
import { e2eDatabaseUrl } from "./e2e-env";

const WORKER_BUNDLE = "test-results/e2e-worker/email-worker.mjs";
let workerBundleReady: Promise<void> | null = null;

/** 惰性构建 worker bundle（一次进程内只构建一次）。 */
async function ensureWorkerBundle(): Promise<void> {
  workerBundleReady ??= (async () => {
    const proc = Bun.spawn({
      cmd: [
        process.execPath,
        "build",
        "tests/shared/email-worker-once.ts",
        "--target=bun",
        `--outfile=${WORKER_BUNDLE}`,
        "--conditions=react-server",
        "--external",
        "react-dom/server",
        "--external",
        "react-dom",
      ],
      stdout: "pipe",
      stderr: "pipe",
    });
    const stderr = await new Response(proc.stderr).text();
    const exit = await proc.exited;
    if (exit !== 0) throw new Error(`email worker bundle 构建失败: ${stderr.slice(0, 400)}`);
  })();
  await workerBundleReady;
}

/** 拉起一次 worker 子进程（消费到队列空闲即退出），返回各事件结果。 */
export async function runEmailWorkerOnce(): Promise<string[]> {
  await ensureWorkerBundle();
  const proc = Bun.spawn({
    cmd: [process.execPath, WORKER_BUNDLE],
    env: {
      ...process.env,
      // 子进程静态 import @/db——必须指向白名单 E2E 库
      DATABASE_URL: e2eDatabaseUrl(),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exit = await proc.exited;
  if (exit !== 0) {
    console.warn(`⚠️ email-worker-once 退出码 ${exit}: ${stderr.slice(0, 400)}`);
  }
  try {
    const parsed = JSON.parse(stdout.trim().split("\n").pop() ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
