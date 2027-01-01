import assert from "node:assert/strict";
import { sep } from "node:path";
import { test } from "node:test";
import {
	billingLabel,
	chooseOptionalSegments,
	collectSessionUsage,
	contextColor,
	formatContext,
	formatCost,
	formatCwdForFooter,
	formatPathLabel,
	formatTokens,
	formatTokenStats,
	planFooterLayout,
	sanitizeStatusText,
} from "../extensions/status-line/format.ts";

test("formatTokens matches pi's compact token counts", () => {
	assert.equal(formatTokens(0), "0");
	assert.equal(formatTokens(999), "999");
	assert.equal(formatTokens(1000), "1.0k");
	assert.equal(formatTokens(1500), "1.5k");
	assert.equal(formatTokens(15000), "15k");
	assert.equal(formatTokens(148000), "148k");
	assert.equal(formatTokens(1000000), "1.0M");
	assert.equal(formatTokens(15000000), "15M");
});

test("formatCost shows four decimals below ten cents and three above", () => {
	assert.equal(formatCost(0), "$0.0000");
	assert.equal(formatCost(0.010826533), "$0.0108");
	assert.equal(formatCost(0.0999), "$0.0999");
	assert.equal(formatCost(0.1), "$0.100");
	assert.equal(formatCost(0.547497), "$0.547");
});

test("formatContext shows percent, used tokens, window and compaction mode", () => {
	assert.equal(formatContext(20000, 1000000, 2.0, true), "ctx 2.0% 20k/1.0M auto");
	assert.equal(formatContext(20000, 1000000, 2.0, false), "ctx 2.0% 20k/1.0M manual");
	assert.equal(formatContext(null, 1000000, null, true), "ctx ?/1.0M auto");
	assert.equal(formatContext(0, 0, null, true), "ctx ? auto");
});

test("contextColor uses warning above 70 and error above 90", () => {
	assert.equal(contextColor(null), "dim");
	assert.equal(contextColor(0), "dim");
	assert.equal(contextColor(70), "dim");
	assert.equal(contextColor(70.1), "warning");
	assert.equal(contextColor(90), "warning");
	assert.equal(contextColor(90.1), "error");
	assert.equal(contextColor(100), "error");
});

test("formatTokenStats shows input, output, cache reads, writes and the latest hit rate", () => {
	const stats = formatTokenStats({ input: 45693, output: 9735, cacheRead: 340736, cacheWrite: 0 }, 97.2117);
	assert.equal(stats, "↑46k ↓9.7k R341k cache 97.2% last");

	assert.equal(formatTokenStats({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }), "↑0 ↓0");
	assert.equal(
		formatTokenStats({ input: 1000, output: 500, cacheRead: 0, cacheWrite: 2048 }),
		"↑1.0k ↓500 W2.0k",
	);
});

test("formatTokenStats hides the cache rate until the session has used the cache", () => {
	assert.equal(formatTokenStats({ input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 }, 88.8), "↑1.0k ↓500");
});

test("chooseOptionalSegments keeps required parts and prefers tokens over the path", () => {
	const equal = { stats: 10, path: 10 };
	assert.deepEqual(chooseOptionalSegments(30, equal, 70), ["stats", "path"]);
	assert.deepEqual(chooseOptionalSegments(30, equal, 60), ["stats"]);
	assert.deepEqual(chooseOptionalSegments(30, equal, 45), []);

	// A short path can still fit when the longer token stats do not.
	assert.deepEqual(chooseOptionalSegments(30, { stats: 20, path: 5 }, 44), ["path"]);
	assert.deepEqual(chooseOptionalSegments(30, { stats: 10, path: 0 }, 50), ["stats"]);
	assert.deepEqual(chooseOptionalSegments(30, { stats: 0, path: 0 }, 100), []);
});

test("planFooterLayout chooses optional parts by width", () => {
	const widths = { model: 30, context: 20, stats: 10, path: 10, cost: 8, statuses: 0 };

	assert.deepEqual(planFooterLayout(200, widths), {
		includeModel: true,
		modelWidth: 30,
		included: ["stats", "path"],
		statusWidth: 0,
		mainWidth: 90,
	});
	assert.deepEqual(planFooterLayout(85, widths), {
		includeModel: true,
		modelWidth: 30,
		included: ["stats"],
		statusWidth: 0,
		mainWidth: 77,
	});
	assert.deepEqual(planFooterLayout(75, widths), {
		includeModel: true,
		modelWidth: 30,
		included: [],
		statusWidth: 0,
		mainWidth: 64,
	});
});

test("planFooterLayout shrinks or drops the model only when required parts do not fit", () => {
	const widths = { model: 30, context: 20, stats: 10, path: 10, cost: 8, statuses: 0 };
	assert.deepEqual(planFooterLayout(60, widths), {
		includeModel: true,
		modelWidth: 26,
		included: [],
		statusWidth: 0,
		mainWidth: 60,
	});
	assert.deepEqual(planFooterLayout(30, widths), {
		includeModel: false,
		modelWidth: 0,
		included: [],
		statusWidth: 0,
		mainWidth: 31,
	});
});

test("planFooterLayout keeps a short path when longer token stats do not fit", () => {
	const layout = planFooterLayout(44, {
		model: 10,
		context: 10,
		stats: 20,
		path: 5,
		cost: 10,
		statuses: 0,
	});
	assert.deepEqual(layout.included, ["path"]);
	assert.equal(layout.mainWidth, 44);
});

test("planFooterLayout gives statuses leftover room only", () => {
	const widths = { model: 10, context: 10, stats: 0, path: 0, cost: 5, statuses: 4 };
	assert.equal(planFooterLayout(60, widths).statusWidth, 26);
	assert.equal(planFooterLayout(33, widths).statusWidth, 0);
});

test("collectSessionUsage sums every usage record", () => {
	const entries = [
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 1000, output: 200, cacheRead: 8000, cacheWrite: 0, cost: { total: 0.01 } },
			},
		},
		{ type: "message", message: { role: "user" } },
		{
			type: "usage",
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 500, cost: { total: 0.005 } },
		},
		{
			type: "message",
			message: {
				role: "toolResult",
				usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0.0001 } },
			},
		},
		{
			type: "compaction",
			usage: { input: 50, output: 25, cacheRead: 0, cacheWrite: 0, cost: { total: 0.0002 } },
		},
		{
			type: "branch_summary",
			usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: 0.0001 } },
		},
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 500, output: 100, cacheRead: 0, cacheWrite: 0, cost: { total: 0.002 } },
			},
		},
	];

	const result = collectSessionUsage(entries);
	assert.deepEqual(
		{
			input: result.totals.input,
			output: result.totals.output,
			cacheRead: result.totals.cacheRead,
			cacheWrite: result.totals.cacheWrite,
		},
		{ input: 1660, output: 330, cacheRead: 8000, cacheWrite: 500 },
	);
	assert.ok(Math.abs(result.totals.cost - 0.0174) < 1e-12);
	assert.equal(result.latestCacheHitRate, 0);
});

test("collectSessionUsage computes the cache rate of the final assistant reply", () => {
	const entries = [
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 1000, output: 200, cacheRead: 8000, cacheWrite: 0, cost: { total: 0.01 } },
			},
		},
	];
	const result = collectSessionUsage(entries);
	assert.ok(result.latestCacheHitRate !== undefined);
	assert.ok(Math.abs(result.latestCacheHitRate - 88.888888) < 0.001);
});

test("collectSessionUsage clears the cache rate when the final reply had no prompt tokens", () => {
	const entries = [
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 1000, output: 200, cacheRead: 8000, cacheWrite: 0, cost: { total: 0.01 } },
			},
		},
		{
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
			},
		},
	];
	const result = collectSessionUsage(entries);
	assert.equal(result.latestCacheHitRate, undefined);
});

test("billingLabel marks subscription-backed auth only", () => {
	assert.equal(billingLabel("kimi-coding", false, false), "(sub)");
	assert.equal(billingLabel("anthropic", true, true), "(sub)");
	assert.equal(billingLabel("anthropic", false, true), undefined);
	assert.equal(billingLabel("anthropic", true, false), undefined);
	assert.equal(billingLabel("openrouter", true, false), undefined);
});

test("formatCwdForFooter replaces the home folder with ~", () => {
	assert.equal(
		formatCwdForFooter("/Users/sherman/Workspace/inventoria", "/Users/sherman"),
		`~${sep}Workspace${sep}inventoria`,
	);
	assert.equal(formatCwdForFooter("/Users/sherman", "/Users/sherman"), "~");
	assert.equal(formatCwdForFooter("/tmp/project", "/Users/sherman"), "/tmp/project");
	assert.equal(formatCwdForFooter("/tmp/project", undefined), "/tmp/project");
});

test("formatPathLabel adds the branch and session name", () => {
	assert.equal(formatPathLabel("~/Workspace/inventoria", "main", undefined), "~/Workspace/inventoria (main)");
	assert.equal(formatPathLabel("~/Workspace/inventoria", null, "Groceries"), "~/Workspace/inventoria • Groceries");
	assert.equal(
		formatPathLabel("~/Workspace/inventoria", "main", "Groceries"),
		"~/Workspace/inventoria (main) • Groceries",
	);
	assert.equal(formatPathLabel("~/Workspace/inventoria", null, undefined), "~/Workspace/inventoria");
});

test("sanitizeStatusText normalizes newlines, tabs and extra spaces", () => {
	assert.equal(sanitizeStatusText(" a\r\nb\t\tc  d "), "a b c d");
});
