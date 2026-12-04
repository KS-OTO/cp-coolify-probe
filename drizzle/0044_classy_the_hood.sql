-- 0044：一设备仅一条 active 关联（P1-7）
--
-- 语义：`device_account_links` 中「未结束」的关联（`ended_at IS NULL`）按设备唯一。
-- 关闭关联（leave/remove）必写 `ended_at`（`src/data/devices.ts` 的
-- `closeAccountLink`），故未结束行与 `status = 'active'` 等价；历史行不参与
-- 唯一性，关联史完整保留。
--
-- 存量重复先收敛：每个设备只保留 `joined_at` 最新一条未结束关联，其余置
-- `removed` 并补 `ended_at`。不收敛则唯一索引创建失败，一个历史脏行就会阻塞
-- 整条部署链。
UPDATE "device_account_links" AS doomed
SET "status" = 'removed', "ended_at" = now()
WHERE doomed."ended_at" IS NULL
	AND doomed."link_id" <> (
		SELECT DISTINCT ON (kept."device_id") kept."link_id"
		FROM "device_account_links" AS kept
		WHERE kept."device_id" = doomed."device_id" AND kept."ended_at" IS NULL
		ORDER BY kept."device_id", kept."joined_at" DESC, kept."link_id"
	);--> statement-breakpoint
CREATE UNIQUE INDEX "device_account_links_active_device_uq" ON "device_account_links" USING btree ("device_id") WHERE "device_account_links"."ended_at" is null;
