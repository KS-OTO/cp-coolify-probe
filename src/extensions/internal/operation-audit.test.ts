import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

describe("writeOperationAudit", () => {
  const recordAuditEvent = mock<(input: unknown) => Promise<void>>(async () => {});

  beforeEach(() => {
    recordAuditEvent.mockClear();
    mock.module("@/data/audit-logs", () => ({ recordAuditEvent }));
  });

  afterEach(() => {
    mock.restore();
  });

  it("把审计入参原样交给 recordAuditEvent（动态导入，避开 action 测试的局部替身）", async () => {
    const { writeOperationAudit } = await import("./operation-audit");
    const input = { action: "device.unbind", resource: "device", targetId: "dev_1", actorRole: "admin" };

    await writeOperationAudit(input);

    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledWith(input);
  });
});
