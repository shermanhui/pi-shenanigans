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
 * it is clear the dollar figure is an estimate, not a charge.
 *
 * Token counts have priority over the path on narrow terminals: the line tries
 * both, then the token counts only, then the path only, so the model, context
 * and cost stay visible. Extension status lines are appended on the same line
 * when there is room. The final line is cut with "..." only when even the
 * required parts do not fit.
 *
 * After editing this file, run /reload in pi.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import {
	billingLabel,
	collectSessionUsage,
	contextColor,
	FOOTER_SEPARATOR,
	formatContext,
	formatCost,
	formatCwdForFooter,
	formatPathLabel,
	formatTokenStats,
	planFooterLayout,
	sanitizeStatusText,
} from "./format.ts";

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

			// The footer renders on every frame, so cache the expensive session reads
			// and only recompute when the session moves to a new leaf or model. Session
			// entries are append-only and every append moves the leaf.
			let cachedLeafId: string | null | undefined;
			let cachedSessionUsage: ReturnType<typeof collectSessionUsage> | undefined;
			let cachedContextKey: string | undefined;
			let cachedContextUsage: ReturnType<typeof ctx.getContextUsage> | undefined;
			let cachedAutoCompact: { at: number; value: boolean } | undefined;

			const footer: Component & { dispose(): void } = {
				dispose() {
					unsubscribe();
					if (activeTui === tui) activeTui = undefined;
				},
				invalidate() {},
				render(width: number): string[] {
					const dim = (text: string) => theme.fg("dim", text);

					const model = ctx.model;
					const modelLabel = model
						? model.reasoning
							? `${model.id} ${pi.getThinkingLevel()}`
							: model.id
						: "no-model";

					const sessionManager = ctx.sessionManager;
					const leafId = sessionManager.getLeafId();

					if (cachedSessionUsage === undefined || leafId !== cachedLeafId) {
						cachedSessionUsage = collectSessionUsage(sessionManager.getEntries());
						cachedLeafId = leafId;
					}
					const { totals, latestCacheHitRate } = cachedSessionUsage;

					const contextKey = `${sessionManager.getSessionId()}:${leafId ?? ""}:${model?.provider ?? ""}:${model?.id ?? ""}:${model?.contextWindow ?? 0}`;
					if (contextKey !== cachedContextKey) {
						cachedContextUsage = ctx.getContextUsage();
						cachedContextKey = contextKey;
					}
					const usage = cachedContextUsage;
					const contextWindow = usage?.contextWindow ?? model?.contextWindow ?? 0;

					const now = Date.now();
					if (!cachedAutoCompact || now - cachedAutoCompact.at >= 1000) {
						cachedAutoCompact = { at: now, value: pi.getSettings().compaction?.enabled ?? true };
					}
					const autoCompact = cachedAutoCompact.value;

					const contextLabel = formatContext(
						usage?.tokens ?? null,
						contextWindow,
						usage?.percent ?? null,
						autoCompact,
					);
					const percent = usage?.percent ?? null;

					const statsLabel = formatTokenStats(totals, latestCacheHitRate);

					const provider = model ? ctx.modelRegistry.getProvider(model.provider) : undefined;
					const oauthIsSubscription = provider?.auth.oauth?.isSubscription === true;
					const usingOAuth = model ? ctx.modelRegistry.isUsingOAuth(model) : false;
					const costLabel = model ? billingLabel(model.provider, usingOAuth, oauthIsSubscription) : undefined;
					const costText = costLabel ? `${formatCost(totals.cost)} ${costLabel}` : formatCost(totals.cost);

					const cwd = formatCwdForFooter(sessionManager.getCwd(), home);
					const pathLabel = formatPathLabel(cwd, footerData.getGitBranch(), sessionManager.getSessionName());

					const statuses = Array.from(footerData.getExtensionStatuses().entries())
						.sort(([first], [second]) => first.localeCompare(second))
						.map(([, text]) => sanitizeStatusText(text))
						.filter((text) => text.length > 0);
					const statusesText = statuses.join(" ");

					const layout = planFooterLayout(width, {
						model: visibleWidth(modelLabel),
						context: visibleWidth(contextLabel),
						stats: visibleWidth(statsLabel),
						path: visibleWidth(pathLabel),
						cost: visibleWidth(costText),
						statuses: visibleWidth(statusesText),
					});

					let modelText = "";
					if (layout.includeModel) {
						modelText =
							layout.modelWidth < visibleWidth(modelLabel)
								? truncateToWidth(modelLabel, layout.modelWidth, "...")
								: modelLabel;
					}

					const parts: string[] = [];
					if (modelText.length > 0) parts.push(dim(modelText));
					parts.push(theme.fg(contextColor(percent), contextLabel));
					if (layout.included.includes("stats")) parts.push(dim(statsLabel));
					if (layout.included.includes("path")) parts.push(dim(pathLabel));
					parts.push(dim(costText));
					let line = parts.join(dim(FOOTER_SEPARATOR));

					if (layout.statusWidth > 0) {
						const statusText = truncateToWidth(statusesText, layout.statusWidth, "...");
						if (statusText.length > 0) line += dim(FOOTER_SEPARATOR) + dim(statusText);
					}

					return [truncateToWidth(line, width, dim("..."))];
				},
			};

			return footer;
		});
	});
}
