/**
 * Status line (part of pi-shenanigans): one footer line that replaces pi's
 * built-in two-line footer.
 *
 * Layout:
 *   {model} {reasoning} | ctx {percent}% {used}/{window} {auto|manual}
 *     | ↑input ↓output RcacheRead WcacheWrite cache {rate}% last
 *     | {path} ({branch}) • {session name} | $cost
 *
 * The cost uses 4 decimals below $0.10 and 3 above. On a subscription-backed
 * login (for example Claude Pro/Max or Kimi Coding) it gets a "(sub)" label so
 * it is clear the dollar figure is an estimate, not a charge. Extension status lines are
 * appended to the same line when another extension sets them. The whole line
 * is cut with "..." when the terminal is too narrow.
 *
 * After editing this file, run /reload in pi.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { truncateToWidth } from "@earendil-works/pi-tui";
import {
	billingLabel,
	collectSessionUsage,
	formatContext,
	formatCost,
	formatCwdForFooter,
	formatTokenStats,
} from "./format.ts";

/**
 * Read only the credential type per provider from auth.json, never the secret
 * values. Cached briefly so a subscription provider does not read the file on
 * every footer frame.
 */
let credentialTypesCache: { at: number; types: Record<string, string> } | undefined;
function readCredentialTypes(): Record<string, string> {
	const now = Date.now();
	if (credentialTypesCache && now - credentialTypesCache.at < 5000) return credentialTypesCache.types;

	const types: Record<string, string> = {};
	try {
		const parsed: unknown = JSON.parse(readFileSync(join(getAgentDir(), "auth.json"), "utf8"));
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			for (const [providerId, credential] of Object.entries(parsed as Record<string, unknown>)) {
				if (credential && typeof credential === "object") {
					const type = (credential as { type?: unknown }).type;
					if (typeof type === "string") types[providerId] = type;
				}
			}
		}
	} catch {
		// A missing or unreadable auth.json means there is no stored credential to classify.
	}
	credentialTypesCache = { at: now, types };
	return types;
}

/** Remove control characters from text set by other extensions with setStatus(). */
function sanitizeStatusText(text: string): string {
	return text
		.replace(/[\r\n\t]/g, " ")
		.replace(/ +/g, " ")
		.trim();
}

export default function (pi: ExtensionAPI) {
	let activeTui: { requestRender(): void } | undefined;

	const requestRender = () => activeTui?.requestRender();

	pi.on("model_select", () => requestRender());
	pi.on("thinking_level_select", () => requestRender());
	pi.on("session_info_changed", () => requestRender());

	pi.on("session_start", async (_event, ctx) => {
		const home = process.env.HOME || process.env.USERPROFILE;

		ctx.ui.setFooter((tui, theme, footerData) => {
			activeTui = tui;
			const unsubscribe = footerData.onBranchChange(() => tui.requestRender());

			const footer: Component & { dispose(): void } = {
				dispose() {
					unsubscribe();
					if (activeTui === tui) activeTui = undefined;
				},
				invalidate() {},
				render(width: number): string[] {
					const dim = (text: string) => theme.fg("dim", text);
					const separator = dim(" | ");

					const model = ctx.model;
					const modelLabel = model
						? model.reasoning
							? `${model.id} ${ctx.thinkingLevel ?? pi.getThinkingLevel()}`
							: model.id
						: "no-model";

					const usage = ctx.getContextUsage();
					const contextWindow = usage?.contextWindow ?? model?.contextWindow ?? 0;
					const autoCompact = pi.getSettings().compaction?.enabled ?? true;
					const contextLabel = formatContext(
						usage?.tokens ?? null,
						contextWindow,
						usage?.percent ?? null,
						autoCompact,
					);
					const percent = usage?.percent ?? null;
					const contextColor: "dim" | "warning" | "error" =
						percent !== null && percent > 90 ? "error" : percent !== null && percent > 70 ? "warning" : "dim";
					const contextSegment = theme.fg(contextColor, contextLabel);

					const { totals, latestCacheHitRate } = collectSessionUsage(ctx.sessionManager.getEntries());
					const statsSegment = dim(formatTokenStats(totals, latestCacheHitRate));

					const provider = model ? ctx.modelRegistry.getProvider(model.provider) : undefined;
					const oauthIsSubscription = provider?.auth.oauth?.isSubscription === true;
					const storedCredentialType =
						model && oauthIsSubscription && model.provider !== "kimi-coding"
							? readCredentialTypes()[model.provider]
							: undefined;
					const costLabel = model
						? billingLabel(model.provider, oauthIsSubscription, storedCredentialType)
						: undefined;
					const costSegment = dim(costLabel ? `${formatCost(totals.cost)} ${costLabel}` : formatCost(totals.cost));

					const cwd = formatCwdForFooter(ctx.sessionManager.getCwd(), home);
					const branch = footerData.getGitBranch();
					const sessionName = ctx.sessionManager.getSessionName();
					let pathLabel = branch ? `${cwd} (${branch})` : cwd;
					if (sessionName) pathLabel += ` • ${sessionName}`;
					const pathSegment = dim(pathLabel);

					const segments = [dim(modelLabel), contextSegment, statsSegment, pathSegment, costSegment];

					const statuses = Array.from(footerData.getExtensionStatuses().entries())
						.sort(([first], [second]) => first.localeCompare(second))
						.map(([, text]) => sanitizeStatusText(text))
						.filter((text) => text.length > 0);
					if (statuses.length > 0) segments.push(dim(statuses.join(" ")));

					const line = segments.join(separator);
					return [truncateToWidth(line, width, dim("..."))];
				},
			};

			return footer;
		});
	});
}
