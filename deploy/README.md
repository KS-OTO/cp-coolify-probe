# 生产部署基线（cp#181 P5）

镜像入口：`web` / `api`（同 standalone 产物）/ `auth`（仅 `/api/auth/*`）/
`email-worker` / `billing-worker` / `migrate`。

## 发布顺序

1. `docker compose --profile tools run --rm migrate`（先备份，见 `.cnb/deploy-remote.sh`）。
2. 滚动替换 `auth` → `api`/`web` → `billing-worker`/`email-worker`。
3. 探活：`auth:3100/healthz`、`web:3000/api/health`。

## 网关路由

| 路径                                       | 上游        |
| ------------------------------------------ | ----------- |
| `/api/auth/*`                              | `auth:3100` |
| `/api/v1/*`、`/api/rpc/*`、`/openapi.json` | `api:3000`  |
| 其余                                       | `web:3000`  |

## 数据库边界

当前 `auth` 与业务共用 `DATABASE_URL`（`users` 被业务外键引用）。物理拆分为
独立 identity Postgres 需要先完成 users 投影/逻辑复制，单独迁移窗口执行；
本基线不伪装已完成跨库外键。

## 回滚

1. 切回上一组镜像 tag。
2. 迁移按 `drizzle/rollback/0045–0051` 逆序执行（只在确认无新写入时）。
3. 探活与登录冒烟通过后再恢复流量。
