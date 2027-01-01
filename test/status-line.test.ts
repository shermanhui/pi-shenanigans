import assert from "node:assert/strict";
import { sep } from "node:path";
import { test } from "node:test";
import {
	billingLabel,
	collectSessionUsage,
	formatContext,
	formatCost,
	formatCwdForFooter,
	formatTokens,
	formatTokenStats,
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

test("formatTokenStats shows input, output, cache reads, writes and the latest hit rate", () => {
	const stats = formatTokenStats({ input: 45693, output: 9735, cacheRead: 340736, cacheWrite: 0 }, 97.2117);
	assert.equal(stats, "↑46k ↓9.7k R341k cache 97.2% last");

	assert.equal(formatTokenStats({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }), "↑0 ↓0");
	assert.equal(
		formatTokenStats({ input: 1000, output: 500, cacheRead: 0, cacheWrite: 2048 }),
		"↑1.0k ↓500 W2.0k",
	);
});

test("collectSessionUsage sums every usage record and tracks the latest cache rate", () => {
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
			type: "message",
			message: {
				role: "assistant",
				usage: { input: 500, output: 100, cacheRead: 0, cacheWrite: 0, cost: { total: 0.002 } },
			},
		},
	];

	const result = collectSessionUsage(entries);
	assert.deepEqual(result.totals, { input: 1650, output: 325, cacheRead: 8000, cacheWrite: 500, cost: 0.0173 });
	assert.equal(result.latestCacheHitRate, 0);
});

test("collectSessionUsage keeps the cache rate of the last reply that had prompt tokens", () => {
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

test("billingLabel marks subscription-backed auth only", () => {
	assert.equal(billingLabel("kimi-coding", false, undefined), "(sub)");
	assert.equal(billingLabel("anthropic", true, "oauth"), "(sub)");
	assert.equal(billingLabel("anthropic", true, "api_key"), undefined);
	assert.equal(billingLabel("openrouter", false, "oauth"), undefined);
	assert.equal(billingLabel("anthropic", true, undefined), undefined);
});

test("formatCwdForFooter replaces the home folder with ~", () => {
	assert.equal(formatCwdForFooter("/Users/sherman/Workspace/inventoria", "/Users/sherman"), `~${sep}Workspace${sep}inventoria`);
	assert.equal(formatCwdForFooter("/Users/sherman", "/Users/sherman"), "~");
	assert.equal(formatCwdForFooter("/tmp/project", "/Users/sherman"), "/tmp/project");
	assert.equal(formatCwdForFooter("/tmp/project", undefined), "/tmp/project");
});
