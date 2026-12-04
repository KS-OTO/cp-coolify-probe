#!/bin/sh
# 槽位远程部署脚本（XY3 上经 `ssh ... bash -s < 本文件` 执行）
# 环境变量（SSH 前缀注入）：
#   SLOT_ID=d1|d2|d3  SLOT_PORT=3012..  SLOT_DOMAIN=appcp-cn-deving-0N.api.18bit.cn
#   SLOT_DB=open_template_dN  SLOT_USER=cp_dN
#   WEB_IMAGE / WORKER_IMAGE / MIGRATE_IMAGE（制品库全引用）
# 职责：停旧容器（释放 DB 连接）→ 库重建（干净 schema）→ 槽位 .env 生成
#       → compose up（模板参数化）→ 迁移 → seed admin → 健康等待
set -e
PGC=1Panel-postgresql-MmSh
PGSU=user_fncSx5
DEPLOY_DIR=/opt/cp/agents/$SLOT_ID
SLOT_SECRET=$(openssl rand -hex 32)
SLOT_ADMIN_EMAIL=admin@18bit.cn
SLOT_ADMIN_PASS=$(openssl rand -hex 12)

# 0. 停旧容器（释放 DB 连接池——否则 DROP DATABASE 报 being accessed）
docker stop "cp-$SLOT_ID-app" "cp-$SLOT_ID-email-worker" 2>/dev/null || true
docker rm -f "cp-$SLOT_ID-app" "cp-$SLOT_ID-email-worker" 2>/dev/null || true

# 1. 库重建（终止残留连接后 DROP/CREATE）
docker exec $PGC psql -U $PGSU -d postgres -q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$SLOT_DB'" || true
docker exec $PGC psql -U $PGSU -d postgres -q -c "DROP DATABASE IF EXISTS $SLOT_DB"
docker exec $PGC psql -U $PGSU -d postgres -q -c "DROP ROLE IF EXISTS $SLOT_USER"
SLOT_PASS=$(openssl rand -hex 16)
docker exec $PGC psql -U $PGSU -d postgres -q -c "CREATE ROLE $SLOT_USER LOGIN PASSWORD '$SLOT_PASS'"
docker exec $PGC psql -U $PGSU -d postgres -q -c "CREATE DATABASE $SLOT_DB OWNER $SLOT_USER"

# 2. 槽位 .env（继承 deving 的 SMTP/CASDOOR/存储等，覆盖槽位专属变量）
mkdir -p $DEPLOY_DIR
grep -vE '^(DATABASE_URL|BETTER_AUTH_SECRET|BETTER_AUTH_URL|NEXT_PUBLIC_APP_URL|NEXT_PUBLIC_SITE_URL|NEXT_PUBLIC_TENCENT_RUM_APP_ID|ADMIN_EMAIL|ADMIN_PASSWORD|E2E_[^=]*|CI)=' /opt/cp/deving/.env > $DEPLOY_DIR/.env
# 游标加密主密钥（app-accounts 等分页 DAL 启动即校验）：源 .env 缺失时一次性生成，
# 避免槽位继承到「未配置」导致 /admin/app-accounts 列表 500。
grep -q '^CURSOR_SECRET=' $DEPLOY_DIR/.env || echo "CURSOR_SECRET=$(openssl rand -base64 48 | tr -d '\n')" >> $DEPLOY_DIR/.env
cat >> $DEPLOY_DIR/.env <<ENVEOF
DATABASE_URL=postgres://$SLOT_USER:$SLOT_PASS@$PGC:5432/$SLOT_DB
BETTER_AUTH_SECRET=$SLOT_SECRET
BETTER_AUTH_URL=https://$SLOT_DOMAIN
NEXT_PUBLIC_APP_URL=https://$SLOT_DOMAIN
NEXT_PUBLIC_SITE_URL=https://$SLOT_DOMAIN
NEXT_PUBLIC_TENCENT_RUM_APP_ID=3onK2hL4JqRkO46aQ0
NEXT_PUBLIC_TENCENT_RUM_REGION=zh
# 槽位临时环境：容器内 /app 只读（root 所有），local 存储需可写目录；
# 槽位每次部署重建库/容器，头像等对象无需持久化（随容器销毁）
STORAGE_LOCAL_ROOT=/tmp/uploads
ADMIN_EMAIL=$SLOT_ADMIN_EMAIL
ADMIN_PASSWORD=$SLOT_ADMIN_PASS
ENVEOF
chmod 600 $DEPLOY_DIR/.env

# 3. 容器（模板参数化渲染）
cd $DEPLOY_DIR
export WEB_IMAGE WORKER_IMAGE MIGRATE_IMAGE SLOT_ID SLOT_PORT
docker compose --project-name cp-$SLOT_ID --project-directory $DEPLOY_DIR -f /opt/cp/agents/compose-template.yml up -d

# 4. 迁移（一次性容器，经 1panel-network 容器名直连）
docker run --rm --network 1panel-network -e CI=true -e DATABASE_URL="postgres://$SLOT_USER:$SLOT_PASS@$PGC:5432/$SLOT_DB" $MIGRATE_IMAGE

# 4b. 认证邮件通道：
#     - 设置 SLOT_SMTP_HOST / SLOT_SMTP_USER / SLOT_SMTP_PASSWORD / SLOT_SMTP_FROM
#       （可选 PORT/SECURE）时写入真实 SMTP；有人工注册验收的槽位应走这条。
#     - 否则默认装 Mailpit（SLOT_USE_MAILPIT=1）供自动化测试；Mailpit 是私网
#       主机，真实注册的人工邮箱会因 SSRF 防护得到 SMTP_DNS_FAILED，绝不能
#       把“注册成功”误判为“验证邮件已发出”。
#     - SLOT_USE_MAILPIT=0 可禁用兜底，让缺失真实 SMTP 直接暴露为警告。
if ! docker exec "cp-$SLOT_ID-app" printenv EMAIL_CREDENTIALS_KEY >/dev/null 2>&1; then
  echo "ERROR: 槽位缺少 EMAIL_CREDENTIALS_KEY，拒绝生成无法解密的 SMTP 密文" >&2
  exit 1
fi
SLOT_SMTP_PORT="${SLOT_SMTP_PORT:-465}"
if [ -n "${SLOT_SMTP_SECURE:-}" ]; then
  SLOT_SMTP_SECURE="$SLOT_SMTP_SECURE"
elif [ "$SLOT_SMTP_PORT" = "465" ]; then
  SLOT_SMTP_SECURE=true
else
  SLOT_SMTP_SECURE=false
fi
SMTP_CIPHER=$(docker exec -e PLAIN_PASSWORD="${SLOT_SMTP_PASSWORD:-mailpit}" "cp-$SLOT_ID-app" bun -e '
const key = Buffer.from(process.env.EMAIL_CREDENTIALS_KEY ?? "", "base64");
const ctx = "email-provider:smtp-mailpit:password";
const iv = crypto.getRandomValues(new Uint8Array(12));
const k = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
const ct = await crypto.subtle.encrypt(
  { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(ctx) },
  k,
  new TextEncoder().encode(process.env.PLAIN_PASSWORD ?? "mailpit"),
);
console.log(`v2.${Buffer.from(iv).toString("base64url")}.${Buffer.from(ct).toString("base64url")}`);
')
if [ -n "${SLOT_SMTP_HOST:-}" ]; then
  docker exec $PGC psql -U $PGSU -d $SLOT_DB -q -c \
    "INSERT INTO email_providers (id,source_id,name,host,port,secure,username,password_encrypted,from_address,from_name,enabled) VALUES ('smtp-mailpit','better_auth','${SLOT_SMTP_NAME:-Aliyun Mail}','${SLOT_SMTP_HOST}',${SLOT_SMTP_PORT},${SLOT_SMTP_SECURE},'${SLOT_SMTP_USER:-}','$SMTP_CIPHER','${SLOT_SMTP_FROM:-}','${SLOT_SMTP_FROM_NAME:-MoatbitX}',true) ON CONFLICT (id) DO UPDATE SET host=EXCLUDED.host,port=EXCLUDED.port,secure=EXCLUDED.secure,username=EXCLUDED.username,password_encrypted=EXCLUDED.password_encrypted,from_address=EXCLUDED.from_address,from_name=EXCLUDED.from_name,enabled=true"
elif [ "${SLOT_USE_MAILPIT:-1}" = "1" ]; then
  docker exec $PGC psql -U $PGSU -d $SLOT_DB -q -c \
    "INSERT INTO email_providers (id,source_id,name,host,port,secure,username,password_encrypted,from_address,from_name,enabled) VALUES ('smtp-mailpit','better_auth','Mailpit','cp-mailpit',1025,false,'mailpit','$SMTP_CIPHER','admin@18bit.cn','Admin',true) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,host=EXCLUDED.host,port=EXCLUDED.port,secure=EXCLUDED.secure,username=EXCLUDED.username,password_encrypted=EXCLUDED.password_encrypted,from_address=EXCLUDED.from_address,from_name=EXCLUDED.from_name,enabled=true"
else
  echo "WARN: 未配置 SLOT_SMTP_HOST 且 SLOT_USE_MAILPIT=0；注册验证邮件将无可用通道" >&2
fi
docker exec $PGC psql -U $PGSU -d $SLOT_DB -q -c \
  "INSERT INTO system_settings (key,value) VALUES ('security.require_email_verification','true') ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value"
docker restart "cp-$SLOT_ID-app" >/dev/null
for i in $(seq 1 30); do
  curl -sf "http://127.0.0.1:$SLOT_PORT/api/health" >/dev/null && break
  sleep 2
done

# 5. seed admin：直接写 users/accounts（不经公开注册，杜绝抢注窗口）。
#    密码哈希在 migrate 镜像内用 better-auth 同款 scrypt 生成。
ADMIN_ID=$(openssl rand -hex 16)
ADMIN_ACCOUNT_ID=$(openssl rand -hex 16)
ADMIN_HASH=$(docker run --rm --entrypoint bun -e ADMIN_PASSWORD="$SLOT_ADMIN_PASS" "$MIGRATE_IMAGE" -e '
import { hashPassword } from "@better-auth/utils/password";
console.log(await hashPassword(process.env.ADMIN_PASSWORD));
')
docker exec $PGC psql -U $PGSU -d $SLOT_DB -v ON_ERROR_STOP=1 -q -c \
  "INSERT INTO users (id,email,name,role,email_verified) VALUES ('$ADMIN_ID','$SLOT_ADMIN_EMAIL','Admin','admin',true)"
docker exec $PGC psql -U $PGSU -d $SLOT_DB -v ON_ERROR_STOP=1 -q -c \
  "INSERT INTO accounts (id,account_id,provider_id,user_id,password) VALUES ('$ADMIN_ACCOUNT_ID','$ADMIN_ID','credential','$ADMIN_ID','$ADMIN_HASH')"

# 6. 健康等待（≤60s）
for i in $(seq 1 20); do
  if curl -sf "http://127.0.0.1:$SLOT_PORT/api/health"; then echo; echo "SLOT_DEPLOY_OK https://$SLOT_DOMAIN"; exit 0; fi
  sleep 3
done
echo "SLOT_HEALTH_FAIL"
exit 1
