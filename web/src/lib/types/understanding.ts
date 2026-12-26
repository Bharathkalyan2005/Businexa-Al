export type ColumnUnit =
  | "currency"
  | "count"
  | "percent"
  | "rating"
  | "date"
  | "id"
  | "category"
  | "text";

export type ColumnRole =
  | "metric"
  | "dimension"
  | "date"
  | "identifier"
  | "text"
  | "ignore";

export interface ColumnProfileV2 {
  column_name: string;
  type: string;
  role: ColumnRole;
  unit: ColumnUnit;
  summable: boolean;
  currency_symbol?: string | null;
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  sample_values: (string | number | boolean | null)[];
  display_label?: string;
  description?: string;
  stats?: Record<string, unknown>;
}

export interface DataProfileV2 {
  filename: string;
  row_count: number;
  col_count: number;
  duplicate_count: number;
  quality_score: number;
  columns: ColumnProfileV2[];
  masked_sample_rows: Record<string, unknown>[];
}

export interface ColumnMeaningPlan {
  column_name: string;
  role: ColumnRole;
  unit: ColumnUnit;
  display_label: string;
  description: string;
}

export interface DatasetUnderstanding {
  domain: string;
  domain_label: string;
  entity_name: string;
  entity_name_plural: string;
  is_business_performance: boolean;
  summary_sentence: string;
  report_title: string;
  column_meanings: ColumnMeaningPlan[];
  suggested_questions: string[];
  ai_unavailable: boolean;
}

export interface KpiCardV2 {
  id: string;
  label: string;
  column: string | null;
  agg: string;
  value: number;
  unit: ColumnUnit;
  currency_symbol?: string | null;
  icon: string;
  delta_pct: number | null;
  comparison_label: string | null;
}

export interface ChartSpecV2 {
  id: string;
  title: string;
  description: string;
  chart_type: "bar" | "horizontal_bar" | "line" | "area" | "donut" | "scatter";
  x_key: string;
  y_key: string;
  x_label: string;
  y_label: string;
  y_unit: ColumnUnit;
  currency_symbol?: string | null;
  data: Record<string, unknown>[];
}

export interface HealthScoreComponent {
  name: string;
  score: number;
  weight: string;
  detail: string;
}

export interface HealthScoreV2 {
  score: number;
  label: string;
  how_calculated: string;
  components: HealthScoreComponent[];
}

export interface DashboardSpecV2 {
  version: 2;
  domain: string;
  domain_label: string;
  entity_name: string;
  entity_name_plural: string;
  is_business_performance: boolean;
  summary_sentence: string;
  title: string;
  report_title: string;
  ai_unavailable: boolean;
  row_count: number;
  col_count: number;
  quality_score: number;
  kpi_cards: KpiCardV2[];
  charts: ChartSpecV2[];
  health_score: HealthScoreV2 | null;
  filters: {
    date_column: string | null;
    date_min: string | null;
    date_max: string | null;
    categories: {
      column: string;
      label: string;
      values: string[];
    }[];
  };
  suggested_questions: string[];
  columns: ColumnProfileV2[];
  preview_rows: Record<string, unknown>[];
}
