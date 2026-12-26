import { AlertCircle, ArrowUpRight, Lightbulb, Sparkles, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface InsightItem {
  id?: string;
  insightText: string;
  category: "growth" | "profitability" | "anomaly" | "product" | string;
}

interface InsightsCardsProps {
  insights: InsightItem[];
  accentColor?: string;
}

const categoryIcons = {
  growth: TrendingUp,
  profitability: ArrowUpRight,
  anomaly: AlertCircle,
  product: Sparkles,
};

export function InsightsCards({ insights, accentColor }: InsightsCardsProps) {
  if (!insights || insights.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">Insights</CardTitle>
          <CardDescription>Verified observations grounded in your data</CardDescription>
        </CardHeader>
        <CardContent className="py-6 text-center text-sm text-muted-foreground">
          No insights generated yet. Upload data to get automated findings.
        </CardContent>
      </Card>
    );
  }

  const effectiveAccent = accentColor || "#4F46E5";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold">Insights</CardTitle>
            <CardDescription>Verified observations grounded in your data</CardDescription>
          </div>
          <div
            className="flex size-7 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${effectiveAccent}20`, color: effectiveAccent }}
          >
            <Lightbulb className="size-4" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {insights.map((item, idx) => {
          const category = (item.category || "growth") as keyof typeof categoryIcons;
          const Icon = categoryIcons[category] || TrendingUp;

          return (
            <div
              key={item.id || idx}
              className="flex items-start gap-3 rounded-lg border border-border/60 bg-muted/20 p-4 transition-colors hover:bg-muted/40"
              style={{
                borderLeftWidth: "4px",
                borderLeftColor: effectiveAccent,
              }}
            >
              <div
                className="mt-0.5 rounded-md p-1.5"
                style={{
                  backgroundColor: `${effectiveAccent}15`,
                  color: effectiveAccent,
                  borderColor: `${effectiveAccent}30`,
                }}
              >
                <Icon className="size-4" />
              </div>
              <div className="space-y-1">
                <span
                  className="inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                  style={{
                    backgroundColor: `${effectiveAccent}15`,
                    color: effectiveAccent,
                  }}
                >
                  {category}
                </span>
                <p className="text-sm font-medium leading-relaxed text-foreground">
                  {item.insightText}
                </p>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
