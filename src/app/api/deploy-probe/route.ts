/** 临时部署探针（Coolify GitHub 部署验证用，验证后删除）。 */
export function GET(): Response {
  return Response.json({ ok: true, marker: "coolify-gh-probe-dev-v4", sha: process.env.APP_COMMIT_SHA ?? null });
}
