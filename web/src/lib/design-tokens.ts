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
  type LucideIcon,
} from "lucide-react";

/**
 * Single 5-color harmonious chart palette used in the exact same order everywhere.
 * Green and red are reserved strictly for positive/negative period deltas.
 */
export const CHART_PALETTE = [
  "#4F46E5", // Indigo (Brand)
  "#0EA5E9", // Sky Blue
  "#8B5CF6", // Violet
  "#F59E0B", // Amber
  "#06B6D4", // Cyan
] as const;

export const DELTA_COLORS = {
  positive: {
    text: "text-emerald-600 dark:text-emerald-400",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/20",
  },
  negative: {
    text: "text-rose-600 dark:text-rose-400",
    bg: "bg-rose-500/10",
    border: "border-rose-500/20",
  },
} as const;

const METRIC_ICON_MAP: Record<string, LucideIcon> = {
  dollar: DollarSign,
  currency: DollarSign,
  money: DollarSign,
  revenue: DollarSign,
  salary: DollarSign,
  "trending-up": TrendingUp,
  growth: TrendingUp,
  "shopping-cart": ShoppingCart,
  orders: ShoppingCart,
  sales: ShoppingBag,
  users: Users,
  customers: Users,
  employees: Users,
  headcount: Users,
  package: Package,
  units: Package,
  percent: Percent,
  rate: Percent,
  margin: Percent,
  activity: Activity,
  engagement: Activity,
  star: Star,
  rating: Star,
  score: Award,
  zap: Zap,
  "bar-chart": BarChart2,
  chart: BarChart2,
  hash: Hash,
  count: Hash,
  total: Hash,
  calendar: Calendar,
  date: Calendar,
  tag: Tag,
  category: Tag,
  film: Film,
  movie: Film,
  title: Film,
  globe: Globe,
  country: Globe,
  region: Globe,
  briefcase: Briefcase,
  department: Briefcase,
  heart: Heart,
  patient: Heart,
  clock: Clock,
  duration: Clock,
  layers: Layers,
  check: CheckCircle2,
};

export function getMetricIcon(
  iconKey?: string | null,
  label?: string | null,
  unit?: string | null,
): LucideIcon {
  if (iconKey) {
    const normalized = iconKey.toLowerCase().trim();
    if (METRIC_ICON_MAP[normalized]) return METRIC_ICON_MAP[normalized];
  }

  if (unit) {
    const u = unit.toLowerCase();
    if (u === "currency") return DollarSign;
    if (u === "percent") return Percent;
    if (u === "rating") return Star;
    if (u === "date") return Calendar;
    if (u === "category") return Tag;
    if (u === "count") return Hash;
  }

  if (label) {
    const l = label.toLowerCase();
    if (/(revenue|sales|price|cost|profit|salary|compensation|spend|income|fee)/.test(l))
      return DollarSign;
    if (/(rating|score|stars)/.test(l)) return Star;
    if (/(rate|margin|percent|pct|share|ratio)/.test(l)) return Percent;
    if (/(user|customer|client|employee|staff|headcount|patient|member)/.test(l))
      return Users;
    if (/(title|movie|show|film|episode)/.test(l)) return Film;
    if (/(country|region|location|city)/.test(l)) return Globe;
    if (/(date|time|month|year|period)/.test(l)) return Calendar;
    if (/(order|cart|transaction)/.test(l)) return ShoppingCart;
    if (/(growth|trend)/.test(l)) return TrendingUp;
    if (/(vote|view|click|visit)/.test(l)) return Activity;
    if (/(count|total|number|rows|records)/.test(l)) return Hash;
  }

  return BarChart2;
}
