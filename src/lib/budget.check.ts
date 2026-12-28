import assert from "node:assert/strict";
import {
  budgetProgressClass,
  budgetStatusLabel,
  budgetToneClass,
  clampBudgetPercent,
  collectBudgetAlerts,
  evaluateBudget,
  formatBudgetUsd,
  normalizeBudgetLimit,
} from "./budget.js";

assert.equal(normalizeBudgetLimit("10"), 10);
assert.equal(normalizeBudgetLimit(" 2.5 "), 2.5);
assert.equal(normalizeBudgetLimit(25), 25);
assert.equal(normalizeBudgetLimit(""), null);
assert.equal(normalizeBudgetLimit("0"), null);
assert.equal(normalizeBudgetLimit("-5"), null);
assert.equal(normalizeBudgetLimit("abc"), null);
assert.equal(normalizeBudgetLimit(0), null);
assert.equal(normalizeBudgetLimit(Infinity), null);
assert.equal(normalizeBudgetLimit(null), null);

assert.equal(budgetStatusLabel("unconfigured"), "No budget");
assert.equal(budgetStatusLabel("ok"), "On track");
assert.equal(budgetStatusLabel("warning"), "Near limit");
assert.equal(budgetStatusLabel("exceeded"), "Over budget");

const unconfigured = evaluateBudget(12.5, null);
assert.equal(unconfigured.configured, false);
assert.equal(unconfigured.status, "unconfigured");
assert.equal(unconfigured.limit, null);
assert.equal(unconfigured.spend, 12.5);
assert.equal(unconfigured.remaining, 0);
assert.equal(unconfigured.percent, 0);
assert.equal(unconfigured.tone, "neutral");

const ok = evaluateBudget(50, 100);
assert.equal(ok.configured, true);
assert.equal(ok.status, "ok");
assert.equal(ok.limit, 100);
assert.equal(ok.remaining, 50);
assert.equal(ok.percent, 50);
assert.equal(ok.tone, "ok");
assert.equal(ok.label, "On track");

const warningBoundary = evaluateBudget(80, 100);
assert.equal(warningBoundary.status, "warning");
assert.equal(warningBoundary.remaining, 20);
assert.equal(warningBoundary.percent, 80);

const exceeded = evaluateBudget(125, 100);
assert.equal(exceeded.status, "exceeded");
assert.equal(exceeded.remaining, -25);
assert.equal(exceeded.percent, 125);
assert.equal(exceeded.tone, "exceeded");

const exact = evaluateBudget(100, "100");
assert.equal(exact.status, "exceeded");
assert.equal(exact.remaining, 0);

const negativeSpend = evaluateBudget(-5, 10);
assert.equal(negativeSpend.spend, 0);
assert.equal(negativeSpend.status, "ok");
const nanSpend = evaluateBudget(Number.NaN, 10);
assert.equal(nanSpend.spend, 0);
assert.equal(evaluateBudget(5, 0).status, "unconfigured");

assert.equal(clampBudgetPercent(150), 100);
assert.equal(clampBudgetPercent(-10), 0);
assert.equal(clampBudgetPercent(42), 42);
assert.equal(clampBudgetPercent(Number.NaN), 0);

assert.equal(formatBudgetUsd(10), "$10.00");
assert.equal(formatBudgetUsd(0.1234), "$0.1234");
assert.equal(formatBudgetUsd(0), "$0.00");
assert.equal(formatBudgetUsd(null), "$0.00");
assert.equal(formatBudgetUsd(-2.5), "-$2.50");

assert.ok(budgetProgressClass("exceeded").includes("rose"));
assert.ok(budgetProgressClass("warning").includes("amber"));
assert.ok(budgetProgressClass("ok").includes("emerald"));
assert.ok(budgetProgressClass("unconfigured").includes("neutral"));
assert.ok(budgetToneClass("exceeded").includes("rose"));
assert.ok(budgetToneClass("warning").includes("amber"));
assert.ok(budgetToneClass("ok").includes("emerald"));

assert.deepEqual(
  collectBudgetAlerts({
    daily: evaluateBudget(20, 100),
    monthly: evaluateBudget(20, 100),
  }),
  [],
);
const alerts = collectBudgetAlerts({
  daily: evaluateBudget(85, 100),
  monthly: evaluateBudget(120, 100),
});
assert.equal(alerts.length, 2);
assert.equal(alerts[0].scope, "daily");
assert.equal(alerts[0].status, "warning");
assert.ok(alerts[0].message.includes("Daily budget at 85%"));
assert.equal(alerts[1].scope, "monthly");
assert.equal(alerts[1].status, "exceeded");
assert.ok(alerts[1].message.includes("Monthly budget exceeded"));

console.log("budget.check: ok");
