export type BudgetStatus = "unconfigured" | "ok" | "warning" | "exceeded";

export interface BudgetEvaluation {
  configured: boolean;
  status: BudgetStatus;
  limit: number | null;
  spend: number;
  remaining: number;
  percent: number;
  tone: "neutral" | "ok" | "warning" | "exceeded";
  label: string;
}

export const BUDGET_WARNING_THRESHOLD = 0.8;

export function normalizeBudgetLimit(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function budgetStatusLabel(status: BudgetStatus): string {
  switch (status) {
    case "unconfigured":
      return "No budget";
    case "ok":
      return "On track";
    case "warning":
      return "Near limit";
    case "exceeded":
      return "Over budget";
  }
}

export function evaluateBudget(
  spendValue: unknown,
  limitValue: unknown,
): BudgetEvaluation {
  const spend =
    typeof spendValue === "number" && Number.isFinite(spendValue)
      ? Math.max(0, spendValue)
      : 0;
  const limit = normalizeBudgetLimit(limitValue);
  if (limit === null) {
    return {
      configured: false,
      status: "unconfigured",
      limit: null,
      spend,
      remaining: 0,
      percent: 0,
      tone: "neutral",
      label: budgetStatusLabel("unconfigured"),
    };
  }
  const percent = (spend / limit) * 100;
  const remaining = limit - spend;
  let status: BudgetStatus = "ok";
  if (percent >= 100) status = "exceeded";
  else if (percent >= BUDGET_WARNING_THRESHOLD * 100) status = "warning";
  return {
    configured: true,
    status,
    limit,
    spend,
    remaining,
    percent,
    tone: status,
    label: budgetStatusLabel(status),
  };
}

export function clampBudgetPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, percent));
}

export function formatBudgetUsd(value: number | null | undefined): string {
  const amount =
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  const abs = Math.abs(amount);
  const digits = abs > 0 && abs < 1 ? 4 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

export function budgetProgressClass(status: BudgetStatus): string {
  switch (status) {
    case "exceeded":
      return "bg-rose-500";
    case "warning":
      return "bg-amber-400";
    case "ok":
      return "bg-emerald-500";
    default:
      return "bg-neutral-600";
  }
}

export function budgetToneClass(status: BudgetStatus): string {
  switch (status) {
    case "exceeded":
      return "border-rose-500/30 bg-rose-500/10 text-rose-200";
    case "warning":
      return "border-amber-500/30 bg-amber-500/10 text-amber-200";
    case "ok":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
    default:
      return "border-neutral-700 bg-neutral-800/70 text-neutral-400";
  }
}

export interface BudgetAlert {
  scope: "daily" | "monthly";
  status: "warning" | "exceeded";
  message: string;
}

export function collectBudgetAlerts(input: {
  daily: BudgetEvaluation;
  monthly: BudgetEvaluation;
}): BudgetAlert[] {
  const alerts: BudgetAlert[] = [];
  for (const [scope, evaluation] of [
    ["daily", input.daily],
    ["monthly", input.monthly],
  ] as const) {
    if (evaluation.status !== "warning" && evaluation.status !== "exceeded") {
      continue;
    }
    const label = scope === "daily" ? "Daily" : "Monthly";
    if (evaluation.status === "exceeded") {
      alerts.push({
        scope,
        status: "exceeded",
        message: `${label} budget exceeded: ${formatBudgetUsd(evaluation.spend)} of ${formatBudgetUsd(evaluation.limit)}`,
      });
    } else {
      alerts.push({
        scope,
        status: "warning",
        message: `${label} budget at ${Math.round(evaluation.percent)}%: ${formatBudgetUsd(evaluation.spend)} of ${formatBudgetUsd(evaluation.limit)}`,
      });
    }
  }
  return alerts;
}
