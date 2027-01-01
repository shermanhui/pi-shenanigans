/**
 * Pure formatting helpers for the status line footer. Kept free of pi imports
 * so the tests can run with plain Node. formatTokens, formatCwdForFooter and
 * sanitizeStatusText copy the matching helpers in pi's built-in footer so the
 * two footers format the same values.
 */

import { isAbsolute, relative, resolve, sep } from "node:path";

export const FOOTER_SEPARATOR = " | ";
export const FOOTER_SEPARATOR_WIDTH = FOOTER_SEPARATOR.length;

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

export type ContextColor = "dim" | "warning" | "error";

export type OptionalFooterSegment = "stats" | "path";

/**
 * Match pi's built-in subscription label using the same checks as
 * ModelRegistry.isUsingSubscription. Kimi Coding is always subscription-backed;
 * other providers only when the current credential is an OAuth login backed by
 * a subscription.
 */
export function billingLabel(
	providerId: string,
	usingOAuth: boolean,
	oauthIsSubscription: boolean,
): string | undefined {
	if (providerId === "kimi-coding") return "(sub)";
	if (usingOAuth && oauthIsSubscription) return "(sub)";
	return undefined;
}

/** Same warning and error thresholds as pi's built-in footer. */
export function contextColor(percent: number | null): ContextColor {
	if (percent !== null && percent > 90) return "error";
	if (percent !== null && percent > 70) return "warning";
	return "dim";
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

/**
 * Token counts for the session, with the cache hit rate of the latest reply.
 * The rate stays hidden until the session has used the prompt cache, matching
 * pi's built-in footer.
 */
export function formatTokenStats(totals: TokenTotals, latestCacheHitRate?: number): string {
	const parts = [`↑${formatTokens(totals.input)}`, `↓${formatTokens(totals.output)}`];
	if (totals.cacheRead) parts.push(`R${formatTokens(totals.cacheRead)}`);
	if (totals.cacheWrite) parts.push(`W${formatTokens(totals.cacheWrite)}`);
	const usedCache = totals.cacheRead > 0 || totals.cacheWrite > 0;
	if (latestCacheHitRate !== undefined && usedCache) parts.push(`cache ${latestCacheHitRate.toFixed(1)}% last`);
	return parts.join(" ");
}

/**
 * Pick which optional footer parts fit beside the required model, context and
 * cost parts. Token counts have priority over the path; the required parts are
 * never dropped here.
 */
export function chooseOptionalSegments(
	requiredWidth: number,
	optionalWidths: { stats: number; path: number },
	width: number,
): OptionalFooterSegment[] {
	const fits = (stats: boolean, path: boolean): boolean => {
		const segmentCount = 3 + (stats ? 1 : 0) + (path ? 1 : 0);
		const total =
			requiredWidth +
			(stats ? optionalWidths.stats : 0) +
			(path ? optionalWidths.path : 0) +
			FOOTER_SEPARATOR_WIDTH * (segmentCount - 1);
		return total <= width;
	};
	const hasStats = optionalWidths.stats > 0;
	const hasPath = optionalWidths.path > 0;
	if (hasStats && hasPath && fits(true, true)) return ["stats", "path"];
	if (hasStats && fits(true, false)) return ["stats"];
	if (hasPath && fits(false, true)) return ["path"];
	return [];
}

export interface FooterWidths {
	model: number;
	context: number;
	stats: number;
	path: number;
	cost: number;
	statuses: number;
}

export interface FooterLayout {
	includeModel: boolean;
	/** Visible width available for the model label, smaller than its full width when it must be cut. */
	modelWidth: number;
	included: OptionalFooterSegment[];
	/** Visible width available for statuses from other extensions, 0 when there is no room. */
	statusWidth: number;
	/** Visible width of the main line before statuses. */
	mainWidth: number;
}

/**
 * Fit the footer into the terminal width: model, context and cost are kept,
 * token counts have priority over the path, and the model is shortened only
 * when the required parts do not fit.
 */
export function planFooterLayout(width: number, widths: FooterWidths): FooterLayout {
	const requiredWidth = widths.model + widths.context + widths.cost;
	const requiredFits = requiredWidth + FOOTER_SEPARATOR_WIDTH * 2 <= width;
	let includeModel = true;
	let modelWidth = widths.model;
	let included: OptionalFooterSegment[] = [];

	if (requiredFits) {
		included = chooseOptionalSegments(requiredWidth, { stats: widths.stats, path: widths.path }, width);
	} else {
		const availableForModel = width - widths.context - widths.cost - FOOTER_SEPARATOR_WIDTH * 2;
		if (availableForModel >= 4) {
			modelWidth = availableForModel;
		} else {
			includeModel = false;
			modelWidth = 0;
		}
	}

	const segmentCount = (includeModel ? 1 : 0) + 1 + included.length + 1;
	const optionalWidth = included.reduce(
		(sum, segment) => sum + (segment === "stats" ? widths.stats : widths.path),
		0,
	);
	const mainWidth =
		(includeModel ? modelWidth : 0) +
		widths.context +
		optionalWidth +
		widths.cost +
		FOOTER_SEPARATOR_WIDTH * (segmentCount - 1);
	const remainingForStatuses = width - mainWidth - FOOTER_SEPARATOR_WIDTH;
	const statusWidth = widths.statuses > 0 && remainingForStatuses > 0 ? remainingForStatuses : 0;

	return { includeModel, modelWidth, included, statusWidth, mainWidth };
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
				latestCacheHitRate = promptTokens > 0 ? ((usage?.cacheRead ?? 0) / promptTokens) * 100 : undefined;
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

/** Path, git branch and session name, in the same order as pi's footer. */
export function formatPathLabel(cwd: string, branch: string | null, sessionName: string | undefined): string {
	let label = branch ? `${cwd} (${branch})` : cwd;
	if (sessionName) label += ` • ${sessionName}`;
	return label;
}

/** Replace newlines, tabs and extra spaces in text set by other extensions with setStatus(). */
export function sanitizeStatusText(text: string): string {
	return text
		.replace(/[\r\n\t]/g, " ")
		.replace(/ +/g, " ")
		.trim();
}
