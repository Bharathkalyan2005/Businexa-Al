import {
  Activity,
  Award,
  BarChart2,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Film,
  Globe,
  Hash,
  Heart,
  Layers,
  Package,
  Percent,
  ShoppingBag,
  ShoppingCart,
  Star,
  Tag,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";

function resolveIconKey(
  iconKey?: string | null,
  label?: string | null,
  unit?: string | null,
): string {
  if (iconKey) {
    const k = iconKey.toLowerCase().trim();
    if (k) return k;
  }
  if (unit) {
    const u = unit.toLowerCase();
    if (u === "currency") return "dollar";
    if (u === "percent") return "percent";
    if (u === "rating") return "star";
    if (u === "date") return "calendar";
    if (u === "category") return "tag";
    if (u === "count") return "hash";
  }
  if (label) {
    const l = label.toLowerCase();
    if (/(revenue|sales|price|cost|profit|salary|compensation|spend|income|fee)/.test(l))
      return "dollar";
    if (/(rating|score|stars)/.test(l)) return "star";
    if (/(rate|margin|percent|pct|share|ratio)/.test(l)) return "percent";
    if (/(user|customer|client|employee|staff|headcount|patient|member)/.test(l))
      return "users";
    if (/(title|movie|show|film|episode)/.test(l)) return "film";
    if (/(country|region|location|city)/.test(l)) return "globe";
    if (/(date|time|month|year|period)/.test(l)) return "calendar";
    if (/(order|cart|transaction)/.test(l)) return "shopping-cart";
    if (/(growth|trend)/.test(l)) return "trending-up";
    if (/(vote|view|click|visit)/.test(l)) return "activity";
    if (/(count|total|number|rows|records)/.test(l)) return "hash";
  }
  return "bar-chart";
}

export function MetricIcon({
  iconKey,
  label,
  unit,
  className,
  style,
  strokeWidth,
}: {
  iconKey?: string | null;
  label?: string | null;
  unit?: string | null;
  className?: string;
  style?: React.CSSProperties;
  strokeWidth?: number;
}) {
  const key = resolveIconKey(iconKey, label, unit);
  const props = { className, style, strokeWidth };

  switch (key) {
    case "dollar":
    case "currency":
    case "money":
    case "revenue":
    case "salary":
      return <DollarSign {...props} />;
    case "trending-up":
    case "growth":
      return <TrendingUp {...props} />;
    case "shopping-cart":
    case "orders":
      return <ShoppingCart {...props} />;
    case "sales":
      return <ShoppingBag {...props} />;
    case "users":
    case "customers":
    case "employees":
    case "headcount":
      return <Users {...props} />;
    case "package":
    case "units":
      return <Package {...props} />;
    case "percent":
    case "rate":
    case "margin":
      return <Percent {...props} />;
    case "activity":
    case "engagement":
      return <Activity {...props} />;
    case "star":
    case "rating":
      return <Star {...props} />;
    case "score":
      return <Award {...props} />;
    case "zap":
      return <Zap {...props} />;
    case "hash":
    case "count":
    case "total":
      return <Hash {...props} />;
    case "calendar":
    case "date":
      return <Calendar {...props} />;
    case "tag":
    case "category":
      return <Tag {...props} />;
    case "film":
    case "movie":
    case "title":
      return <Film {...props} />;
    case "globe":
    case "country":
    case "region":
      return <Globe {...props} />;
    case "briefcase":
    case "department":
      return <Briefcase {...props} />;
    case "heart":
    case "patient":
      return <Heart {...props} />;
    case "clock":
    case "duration":
      return <Clock {...props} />;
    case "layers":
      return <Layers {...props} />;
    case "check":
      return <CheckCircle2 {...props} />;
    default:
      return <BarChart2 {...props} />;
  }
}
