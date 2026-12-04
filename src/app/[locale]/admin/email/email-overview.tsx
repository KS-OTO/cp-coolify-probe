"use client";

import { AlertTriangle, CheckCircle2, Mail, Server } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import type { ScenarioRow } from "./catalog-tabs";
import type { ProviderRow, SourceRow } from "./email-management-view";
import type { LogRow } from "./log-panel";
import type { EmailContent } from "./smtp-fields";

interface EmailOverviewProps {
  content: EmailContent;
  providers: ProviderRow[];
  scenarios: ScenarioRow[];
  sources: SourceRow[];
  logs: LogRow[];
  onGoToProviders: () => void;
  onGoToScenarios: () => void;
  onGoToLogs: () => void;
  onSendTest: (providerId: string) => void;
}

/** 邮件模块健康概览：发信通道 / 验证场景 / 最近失败 / 首次配置检查清单。 */
// oxlint-disable-next-line max-lines-per-function -- 四张同构概览卡共享同一数据投影，拆分只会增加 prop 传递
export function EmailOverview(props: EmailOverviewProps) {
  const { content, providers, scenarios, sources, logs } = props;
  const active = providers
    .filter((provider) => provider.gatewayPriority !== null)
    .toSorted((a, b) => (a.gatewayPriority ?? 0) - (b.gatewayPriority ?? 0))[0];
  const verification = scenarios.find((row) => row.scenario.scenarioKey === "email_verification");
  const failures = logs.filter((log) => log.status === "failed" || log.status === "dead").length;
  const sourceReady = sources.some((source) => source.implemented && source.enabled);

  const checks = [
    { ok: sourceReady, label: String(content.overviewCheckSource) },
    { ok: Boolean(active), label: String(content.overviewCheckProvider) },
    { ok: Boolean(verification?.scenario.enabled), label: String(content.overviewCheckScenario) },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Server className="size-4" aria-hidden="true" />
            {content.overviewProvider}
          </CardTitle>
          <CardDescription>{content.overviewProviderDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {active ? (
            <>
              <Badge variant="outline" className="w-fit bg-success/10 text-success">
                {content.overviewProviderActive}
              </Badge>
              <p className="truncate text-sm font-medium">{active.name}</p>
              <p className="font-mono text-xs text-muted-foreground">
                {active.host}:{active.port}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => props.onSendTest(active.id)}
              >
                {content.testEmail}
              </Button>
            </>
          ) : (
            <>
              <Badge variant="outline" className="w-fit bg-warning/10 text-warning">
                {content.overviewProviderMissing}
              </Badge>
              <Button type="button" size="sm" onClick={props.onGoToProviders}>
                {content.overviewConfigureProvider}
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="size-4" aria-hidden="true" />
            {content.overviewScenario}
          </CardTitle>
          <CardDescription>{content.overviewScenarioDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Badge
            variant="outline"
            className={
              verification?.scenario.enabled
                ? "w-fit bg-success/10 text-success"
                : "w-fit bg-warning/10 text-warning"
            }
          >
            {verification?.scenario.enabled
              ? content.overviewScenarioEnabled
              : content.overviewScenarioDisabled}
          </Badge>
          <p className="text-sm text-muted-foreground">
            {verification?.activeTemplate.name ?? content.overviewScenarioMissing}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={props.onGoToScenarios}>
            {content.overviewOpenScenarios}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="size-4" aria-hidden="true" />
            {content.overviewFailures}
          </CardTitle>
          <CardDescription>{content.overviewFailuresDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-2xl font-semibold">{failures}</p>
          <Button type="button" size="sm" variant="outline" onClick={props.onGoToLogs}>
            {content.overviewOpenLogs}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {content.overviewChecklist}
          </CardTitle>
          <CardDescription>{content.overviewChecklistDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {checks.map((check) => (
            <div key={check.label} className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={check.ok ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}
              >
                {check.ok ? content.overviewCheckDone : content.overviewCheckTodo}
              </Badge>
              <span>{check.label}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
