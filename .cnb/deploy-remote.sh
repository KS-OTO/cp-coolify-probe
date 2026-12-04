#!/bin/sh
# 通用远程部署脚本（在目标服务器上经 `ssh ... bash -s < 本文件` 执行）
# 环境变量（SSH 命令前缀注入）：
#   WEB_IMAGE / WORKER_IMAGE / MIGRATE_IMAGE —— 制品库镜像全引用
#   DEPLOY_DIR  —— compose 目录（含 docker-compose.cnb.yml + .env）
#   HEALTH_URL  —— 部署后健康检查端点
# 纪律：flock 互斥 → 拉取 → 单点 migrate → 滚动替换 → 健康检查（失败即流水线红）
set -e
flock /opt/cp/agents/.deploy.lock bash -c "
  docker pull \"\$WEB_IMAGE\" >/dev/null
  docker pull \"\$WORKER_IMAGE\" >/dev/null
  docker pull \"\$MIGRATE_IMAGE\" >/dev/null
  for ref in \"\${AUTH_IMAGE:-}\" \"\${BILLING_WORKER_IMAGE:-}\"; do
    if [ -n \"\$ref\" ]; then docker pull \"\$ref\" >/dev/null; fi
  done
  for ref in \"\$WEB_IMAGE\" \"\$WORKER_IMAGE\" \"\$MIGRATE_IMAGE\" \"\${AUTH_IMAGE:-}\" \"\${BILLING_WORKER_IMAGE:-}\"; do
    [ -n \"\$ref\" ] || continue
    bytes=\$(docker image inspect -f '{{.Size}}' \"\$ref\" 2>/dev/null || echo 0)
    mb=\$(( bytes / 1048576 ))
    echo \"image \$ref = \${mb}MB\"
    if [ \"\$mb\" -gt 400 ]; then echo \"FAIL: \$ref 超 400MB 红线\"; exit 1; fi
  done
  cd \"\$DEPLOY_DIR\"
  # 游标加密主密钥（分页 DAL 启动即校验）：缺失则一次性生成，保证 deving/dev 基线可翻页。
  grep -q '^CURSOR_SECRET=' .env || echo \"CURSOR_SECRET=\$(openssl rand -base64 48 | tr -d '\n')\" >> .env
  STOP_BEFORE_MIGRATE=\${STOP_BEFORE_MIGRATE:-web}
  if [ -n \"\$STOP_BEFORE_MIGRATE\" ]; then
    docker compose -f docker-compose.cnb.yml stop \$STOP_BEFORE_MIGRATE || true
  fi
  if [ \"\${BACKUP_BEFORE_MIGRATE:-1}\" = \"1\" ]; then
    mkdir -p \"\$DEPLOY_DIR/backups\"
    pg_dump \"\$DATABASE_URL\" > \"\$DEPLOY_DIR/backups/predeploy-\$(date +%s).sql\"
    ls -1t \"\$DEPLOY_DIR/backups\"/predeploy-*.sql | tail -n +6 | xargs -r rm -f
  fi
  docker compose -f docker-compose.cnb.yml --profile tools run --rm migrate
  export WEB_IMAGE WORKER_IMAGE MIGRATE_IMAGE AUTH_IMAGE BILLING_WORKER_IMAGE
  docker compose -f docker-compose.cnb.yml up -d
"
# 健康等待：容器 recreate 后首次响应可能 >8s（实测 dev 镜像冷启动约 10–20s），改为 60×2s 轮询
HEALTH_OK=0
for i in $(seq 1 60); do
  if curl -sf "$HEALTH_URL" >/dev/null 2>&1; then HEALTH_OK=1; break; fi
  sleep 2
done
if [ "$HEALTH_OK" -ne 1 ]; then
  echo "HEALTH_FAIL $HEALTH_URL"
  exit 1
fi
curl -sf "$HEALTH_URL"
echo
echo DEPLOY_OK
