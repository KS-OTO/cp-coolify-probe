"use client";

import { useRouter } from "next/navigation";

import { useSession } from "@better-auth-ui/react";
import { getLocalizedUrl } from "intlayer";
import { Boxes, Globe, KeyRound, ShieldCheck, Zap } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth/client";

/**
 * 公开首页内容区（P01，client）。
 *
 * 从首页 Server 容器接收数据后渲染；认证 CTA 走 better-auth-ui session。
 */
export function HomeHero() {
  const router = useRouter();
  const { locale } = useLocale();
  const { data: session } = useSession(authClient);
  const content = useIntlayer("home");

  const go = (path: string) => router.push(getLocalizedUrl(path, locale));

  const features = [
    { icon: Globe, label: content.featureI18n, description: content.featureI18nDesc },
    { icon: Zap, label: content.featureBun, description: content.featureBunDesc },
    { icon: ShieldCheck, label: content.featureAuth, description: content.featureAuthDesc },
    { icon: KeyRound, label: content.featureApi, description: content.featureApiDesc },
  ];

  const handleCTA = () => {
    if (session?.user) go("/dashboard");
    else go("/auth/sign-up");
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col items-center gap-8 py-12 text-center">
      <div className="space-y-4">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary/10">
          <Boxes className="size-7 text-primary" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">
          {content.title}
        </h1>
        <p className="mx-auto max-w-xl text-base text-muted-foreground">{content.description}</p>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
        {features.map((feature) => {
          const Icon = feature.icon;
          return (
            <Card key={feature.label} className="text-left">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Icon className="size-5 text-primary" aria-hidden="true" />
                  <CardTitle className="text-sm font-semibold">{feature.label}</CardTitle>
                </div>
                <CardDescription>{feature.description}</CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button size="lg" onClick={handleCTA}>
          {content.ctaPrimary}
        </Button>
        <Button size="lg" variant="outline" onClick={() => go("/auth/sign-in")}>
          {content.ctaSecondary}
        </Button>
      </div>
    </div>
  );
}
