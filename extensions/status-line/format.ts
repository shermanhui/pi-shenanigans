/**
 * Pure formatting helpers for the status line footer. Kept free of pi imports
 * so the tests can run with plain Node.
 */

import { isAbsolute, relative, resolve, sep } from "node:path";

export interface TokenTotals {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

export interface UsageLike {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	cost?: { total?: number };
}

export interface SessionEntryLike {
	type: string;
	usage?: UsageLike;
	message?: {
		role: string;
		usage?: UsageLike;
	};
}

export interface SessionUsage {
	totals: TokenTotals & { cost: number };
	latestCacheHitRate: number | undefined;
}

/**
 * Match pi's built-in subscription label where an extension can see it. Kimi
 * Coding is always subscription-backed; other providers only when an OAuth
 * login is stored, not an API key.
 */
export function billingLabel(
	providerId: string,
	oauthIsSubscription: boolean,
	storedCredentialType: string | undefined,
): string | undefined {
	if (providerId === "kimi-coding") return "(sub)";
	if (oauthIsSubscription && storedCredentialType === "oauth") return "(sub)";
	return undefined;
}

/** Compact token count, the same way pi's built-in footer shows them. */
export function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

/** Four decimals keep small sessions readable; three is enough above ten cents. */
export function formatCost(cost: number): string {
	return `$${cost < 0.1 ? cost.toFixed(4) : cost.toFixed(3)}`;
}

/** `ctx 2.0% 20k/1.0M auto`, or `ctx ?/1.0M auto` when the count is unknown. */
export function formatContext(
	tokens: number | null,
	contextWindow: number,
	percent: number | null,
	autoCompact: boolean,
): string {
	const mode = autoCompact ? "auto" : "manual";
	if (contextWindow <= 0) return `ctx ? ${mode}`;
	if (tokens === null || percent === null) return `ctx ?/${formatTokens(contextWindow)} ${mode}`;
	return `ctx ${percent.toFixed(1)}% ${formatTokens(tokens)}/${formatTokens(contextWindow)} ${mode}`;
}

/** Token counts for the session, with the cache hit rate of the latest reply. */
export function formatTokenStats(totals: TokenTotals, latestCacheHitRate?: number): string {
	const parts = [`↑${formatTokens(totals.input)}`, `↓${formatTokens(totals.output)}`];
	if (totals.cacheRead) parts.push(`R${formatTokens(totals.cacheRead)}`);
	if (totals.cacheWrite) parts.push(`W${formatTokens(totals.cacheWrite)}`);
	if (latestCacheHitRate !== undefined) parts.push(`cache ${latestCacheHitRate.toFixed(1)}% last`);
	return parts.join(" ");
}

/**
 * Sum every usage record in the session, the same entries pi's built-in footer
 * counts, and keep the cache hit rate of the latest assistant reply.
 */
export function collectSessionUsage(entries: Iterable<SessionEntryLike>): SessionUsage {
	const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
	let latestCacheHitRate: number | undefined;

	const add = (usage: UsageLike | undefined) => {
		if (!usage) return;
		totals.input += usage.input ?? 0;
		totals.output += usage.output ?? 0;
		totals.cacheRead += usage.cacheRead ?? 0;
		totals.cacheWrite += usage.cacheWrite ?? 0;
		totals.cost += usage.cost?.total ?? 0;
	};

	for (const entry of entries) {
		if (entry.type === "usage") {
			add(entry.usage);
		} else if (entry.type === "message" && entry.message) {
			if (entry.message.role === "assistant") {
				add(entry.message.usage);
				const usage = entry.message.usage;
				const promptTokens = (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0);
				latestCacheHitRate =
					promptTokens > 0 ? ((usage?.cacheRead ?? 0) / promptTokens) * 100 : undefined;
			} else if (entry.message.role === "toolResult") {
				add(entry.message.usage);
			}
		} else if (entry.type === "branch_summary" || entry.type === "compaction") {
			add(entry.usage);
		}
	}

	return { totals, latestCacheHitRate };
}

/** Replace the home folder with `~`, the way pi's built-in footer shows the path. */
export function formatCwdForFooter(cwd: string, home: string | undefined): string {
	if (!home) return cwd;

	const resolvedCwd = resolve(cwd);
	const resolvedHome = resolve(home);
	const relativeToHome = relative(resolvedHome, resolvedCwd);
	const isInsideHome =
		relativeToHome === "" ||
		(relativeToHome !== ".." && !relativeToHome.startsWith(`..${sep}`) && !isAbsolute(relativeToHome));

	if (!isInsideHome) return cwd;
	return relativeToHome === "" ? "~" : `~${sep}${relativeToHome}`;
}
