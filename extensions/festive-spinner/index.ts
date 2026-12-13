/**
 * Festive spinner (part of pi-shenanigans): working verbs + turn timer, with
 * holiday verbs and animated effects.
 *
 * While pi works, the working row shows a rotating whimsical verb and a live
 * timer, e.g. "Razzmatazzing… (14s)". The verb is animated. While the model
 * streams its reasoning, it shows "Thinking…" instead. When pi is fully done,
 * a line like "✻ Worked for 1m 23s" is added to the chat (shown to you, never
 * sent to the model).
 *
 * Around holidays, holiday verbs mix in (about half the time during the
 * holiday's window, every time on the day itself) with the holiday's own
 * colors and effect: Christmas lights, Halloween candle flicker, and so on.
 * See holidays.ts for the calendar and effects.ts for the effects.
 *
 * Settings: the "spinner" section of ~/.pi/agent/shenanigans.json
 *   { "spinner": {
 *     "thanksgiving": "ca" | "us",       // which Thanksgiving to use
 *     "optIn": ["lunar-new-year"],        // turn on opt-in holidays
 *     "optOut": ["pi-day"],               // turn off default holidays
 *     "shimmer": true,                    // animate the verb at all
 *     "effects": { "christmas": "flow" }, // override a holiday's (or "everyday") effect
 *     "extraVerbs": ["Yak-shaving"]       // add your own everyday verbs
 *   } }
 *
 * Commands:
 *   /verbs                     what's active today, and your settings
 *   /verbs list                every holiday, its dates this year, on or off
 *   /verbs preview 2027-02-06  pretend it's that date (until /verbs preview off)
 *   /verbs demo                play every effect live above the editor
 *   /verbs demo christmas      play one holiday's effect (a holiday id or effect name)
 *   /verbs demo stop           stop the demo
 *
 * After editing these files or the settings file, run /reload in pi.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { colorToRgb, Text } from "@earendil-works/pi-tui";
import { EFFECTS, type EffectName, type Frame, isEffectName, renderEffect, type ShimmerStyle, stillFrame } from "./effects.ts";
import {
	type ActiveHoliday,
	activeHolidays,
	dayNumberOf,
	describeWindows,
	formatDay,
	HOLIDAYS,
	type Palette,
	parseDay,
	type Rgb,
	TABLE_YEARS,
	type ThanksgivingRegion,
} from "./holidays.ts";

const VERBS = [
	"Razzmatazzing",
	"Noodling",
	"Percolating",
	"Tinkering",
	"Conjuring",
	"Whittling",
	"Brewing",
	"Moseying",
	"Fiddling",
	"Spelunking",
	"Untangling",
	"Marinating",
	"Hullabalooing",
	"Doodling",
	"Kerfuffling",
	"Gallivanting",
	"Rummaging",
	"Simmering",
	"Bamboozling",
	"Wrangling",
	"Finagling",
	"Pondering",
	"Shenaniganing",
	"Zigzagging",
];

/** How often the verb changes, in milliseconds. */
const VERB_ROTATE_MS = 4000;
/** Animation frame interval. */
const FRAME_MS = 50;
/** Refresh interval when animation is off (just the timer). */
const TICK_MS = 1000;
/** Chance of a holiday verb inside a holiday's window (on the day itself it's always). */
const HOLIDAY_MIX = 0.5;
/** How long each holiday plays in /verbs demo. */
const DEMO_EACH_MS = 4000;

const ENTRY_TYPE = "shenanigans:turn-time";
/** The entry type used before the rename, still rendered so older sessions show their times. */
const LEGACY_ENTRY_TYPE = "working-verbs:turn-time";
const DEMO_WIDGET = "shenanigans:spinner-demo";
const SETTINGS_PATH = join(getAgentDir(), "shenanigans.json");
const EVERYDAY = "everyday";

interface Settings {
	thanksgiving: ThanksgivingRegion;
	optIn: string[];
	optOut: string[];
	shimmer: boolean;
	effects: Record<string, EffectName>;
	extraVerbs: string[];
}

function stringArray(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function loadSettings(): { settings: Settings; problems: string[] } {
	const problems: string[] = [];
	let raw: Record<string, unknown> = {};
	try {
		const file = JSON.parse(readFileSync(SETTINGS_PATH, "utf8"));
		if (file && typeof file.spinner === "object" && file.spinner) raw = file.spinner;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
			problems.push(`couldn't read ${SETTINGS_PATH}: ${(error as Error).message}`);
		}
	}
	const known = new Set(HOLIDAYS.map((h) => h.id));
	const effects: Record<string, EffectName> = {};
	if (raw.effects && typeof raw.effects === "object") {
		for (const [id, name] of Object.entries(raw.effects as Record<string, unknown>)) {
			if (id !== EVERYDAY && !known.has(id)) problems.push(`effects: unknown holiday "${id}"`);
			else if (typeof name !== "string" || !isEffectName(name)) problems.push(`effects: unknown effect "${String(name)}" for ${id}`);
			else effects[id] = name;
		}
	}
	const settings: Settings = {
		thanksgiving: raw.thanksgiving === "ca" ? "ca" : "us",
		optIn: stringArray(raw.optIn),
		optOut: stringArray(raw.optOut),
		shimmer: raw.shimmer !== false,
		effects,
		extraVerbs: stringArray(raw.extraVerbs),
	};
	for (const id of [...settings.optIn, ...settings.optOut]) {
		if (!known.has(id)) problems.push(`unknown holiday "${id}" (see /verbs list)`);
	}
	return { settings, problems };
}

function enabledIds(settings: Settings): Set<string> {
	const ids = new Set(HOLIDAYS.filter((h) => h.defaultOn).map((h) => h.id));
	for (const id of settings.optIn) ids.add(id);
	for (const id of settings.optOut) ids.delete(id);
	return ids;
}

function formatDuration(ms: number): string {
	const total = Math.max(0, Math.round(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	if (h > 0) return `${h}h ${m}m ${s}s`;
	if (m > 0) return `${m}m ${s}s`;
	return `${s}s`;
}

function pick<T>(items: T[]): T | undefined {
	return items[Math.floor(Math.random() * items.length)];
}

/** What's being animated: a verb, and which holiday it came from (undefined = everyday). */
interface Choice {
	verb: string;
	holidayId: string | undefined;
}

export default function (pi: ExtensionAPI) {
	let { settings, problems } = loadSettings();
	let previewDay: number | undefined;

	let startedAt: number | undefined;
	let choice: Choice = { verb: "Working", holidayId: undefined };
	let lastVerbChange = 0;
	let verbSeed = 0;
	let thinking = false;
	let timer: ReturnType<typeof setInterval> | undefined;
	let demoTimer: ReturnType<typeof setInterval> | undefined;
	let ui: ExtensionContext["ui"] | undefined;

	const today = () => previewDay ?? dayNumberOf(new Date());
	const holidaysToday = () => activeHolidays(today(), enabledIds(settings), settings.thanksgiving);

	const style = (): ShimmerStyle => ({
		mode: ui?.theme.getColorMode() ?? "truecolor",
		light: ui?.theme.appearance === "light",
	});

	/** The everyday palette: the theme's accent color, flowing into a lighter tint of itself. */
	const accentPalette = (): Palette => {
		let accent: Rgb = [138, 190, 183];
		if (ui) {
			const { r, g, b } = colorToRgb(ui.theme.colors.accent);
			accent = [r, g, b];
		}
		return { colors: [accent], glow: [255, 255, 255] };
	};

	/** The palette and effect for a holiday id, or the everyday ones. */
	const lookOf = (holidayId: string | undefined): { palette: Palette; effect: EffectName } => {
		const holiday = HOLIDAYS.find((h) => h.id === holidayId);
		if (!holiday) return { palette: accentPalette(), effect: settings.effects[EVERYDAY] ?? "flow" };
		return { palette: holiday.palette, effect: settings.effects[holiday.id] ?? holiday.effect };
	};

	const animate = (text: string, holidayId: string | undefined, frame: Frame): string => {
		const { palette, effect } = lookOf(holidayId);
		return renderEffect(settings.shimmer ? effect : "flow", text, palette, settings.shimmer ? frame : stillFrame(frame.style));
	};

	const chooseVerb = (previous?: string): Choice => {
		const active = holidaysToday();
		const holidayVerbs: Choice[] = active.flatMap((a) => a.holiday.verbs.map((verb) => ({ verb, holidayId: a.holiday.id })));
		const everyday: Choice[] = [...VERBS, ...settings.extraVerbs].map((verb) => ({ verb, holidayId: undefined }));
		const useHoliday = holidayVerbs.length > 0 && (active.some((a) => a.isCore) || Math.random() < HOLIDAY_MIX);
		const pool = useHoliday ? holidayVerbs : everyday;
		for (let tries = 0; tries < 5; tries++) {
			const next = pick(pool);
			if (next && next.verb !== previous) return next;
		}
		return pick(pool) ?? { verb: "Working", holidayId: undefined };
	};

	const render = () => {
		if (!ui || startedAt === undefined) return;
		const now = Date.now();
		if (!thinking && now - lastVerbChange >= VERB_ROTATE_MS) {
			choice = chooseVerb(choice.verb);
			lastVerbChange = now;
			verbSeed = Math.random();
		}
		const frame: Frame = { elapsedMs: now - startedAt, verbMs: now - lastVerbChange, verbSeed, style: style() };
		const label = thinking ? animate("Thinking…", undefined, frame) : animate(`${choice.verb}…`, choice.holidayId, frame);
		ui.setWorkingMessage(`${label} ${ui.theme.fg("dim", `(${formatDuration(now - startedAt)})`)}`);
	};

	const stop = () => {
		if (timer) clearInterval(timer);
		timer = undefined;
		startedAt = undefined;
		thinking = false;
		ui?.setWorkingMessage();
	};

	const stopDemo = () => {
		if (demoTimer) clearInterval(demoTimer);
		demoTimer = undefined;
		ui?.setWidget(DEMO_WIDGET, undefined);
	};

	for (const type of [ENTRY_TYPE, LEGACY_ENTRY_TYPE]) {
		pi.registerEntryRenderer<{ ms: number }>(type, (entry, _options, theme) => {
			return new Text(theme.fg("dim", `✻ Worked for ${formatDuration(entry.data?.ms ?? 0)}`), 1, 0);
		});
	}

	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;
		ui = ctx.ui;
		for (const problem of problems) ctx.ui.notify(`festive-spinner: ${problem}`, "warning");
	});

	// agent_start can fire more than once per prompt (retries, queued follow-ups),
	// so only the first one starts the clock. agent_settled ends it.
	pi.on("agent_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;
		ui = ctx.ui;
		if (startedAt !== undefined) return;
		startedAt = Date.now();
		choice = chooseVerb(choice.verb);
		lastVerbChange = startedAt;
		verbSeed = Math.random();
		thinking = false;
		render();
		timer = setInterval(render, settings.shimmer ? FRAME_MS : TICK_MS);
	});

	pi.on("message_update", async (event) => {
		const type = event.assistantMessageEvent?.type;
		if (type === "thinking_start" || type === "thinking_delta") {
			if (!thinking) {
				thinking = true;
				render();
			}
		} else if (thinking && type !== undefined) {
			thinking = false;
			lastVerbChange = 0; // pick a fresh verb after thinking
			render();
		}
	});

	pi.on("agent_settled", async () => {
		if (startedAt === undefined) return;
		const ms = Date.now() - startedAt;
		stop();
		pi.appendEntry(ENTRY_TYPE, { ms });
	});

	pi.on("session_shutdown", async () => {
		stop();
		stopDemo();
	});

	// ---------------------------------------------------------------------
	// /verbs
	// ---------------------------------------------------------------------

	const sample = (active: ActiveHoliday): string => {
		const frame = stillFrame(style());
		return active.holiday.verbs
			.slice(0, 4)
			.map((v) => animate(`${v}…`, active.holiday.id, frame))
			.join("  ");
	};

	const describeDay = (day: number): string => {
		const active = activeHolidays(day, enabledIds(settings), settings.thanksgiving);
		const lines = [`${formatDay(day)}${previewDay !== undefined ? " (preview)" : ""}`];
		if (active.length === 0) lines.push("No holidays active, everyday verbs only.");
		for (const a of active) {
			lines.push(`${a.holiday.name}${a.isCore ? " (today!)" : ""}: ${sample(a)}`);
		}
		const year = new Date(day * 86_400_000).getUTCFullYear();
		if (year > TABLE_YEARS.last) {
			lines.push(`Note: lunar holiday dates only go to ${TABLE_YEARS.last}; extend LUNAR_TABLE in holidays.ts.`);
		}
		return lines.join("\n");
	};

	/** Plays effects live in a widget above the editor, one after another. */
	const startDemo = (target: string | undefined): string | undefined => {
		type Item = { title: string; verb: string; holidayId: string | undefined; effect?: EffectName };
		let items: Item[];
		if (!target) {
			items = [
				{ title: "Everyday", verb: "Razzmatazzing…", holidayId: undefined },
				...HOLIDAYS.map((h) => ({ title: h.name, verb: `${h.verbs[0]}…`, holidayId: h.id })),
			];
		} else if (target === EVERYDAY) {
			items = [{ title: "Everyday", verb: "Razzmatazzing…", holidayId: undefined }];
		} else if (HOLIDAYS.some((h) => h.id === target)) {
			const h = HOLIDAYS.find((x) => x.id === target)!;
			items = h.verbs.map((v) => ({ title: h.name, verb: `${v}…`, holidayId: h.id }));
		} else if (isEffectName(target)) {
			// An effect by name: show it with the first holiday that uses it, or the everyday palette.
			const h = HOLIDAYS.find((x) => x.effect === target);
			items = [{ title: `${target} effect`, verb: `${h?.verbs[0] ?? "Razzmatazzing"}…`, holidayId: h?.id, effect: target }];
		} else {
			return `Unknown "${target}". Use a holiday id (see /verbs list), "everyday", or an effect: ${Object.keys(EFFECTS).join(", ")}`;
		}

		stopDemo();
		const start = Date.now();
		const loop = items.length === 1;
		const tick = () => {
			if (!ui) return;
			const t = Date.now() - start;
			const index = Math.floor(t / DEMO_EACH_MS);
			if (!loop && index >= items.length) {
				stopDemo();
				return;
			}
			const item = items[index % items.length]!;
			const itemMs = t % DEMO_EACH_MS;
			const { palette, effect } = lookOf(item.holidayId);
			const used = item.effect ?? effect;
			const frame: Frame = {
				elapsedMs: t,
				// The lightsaber re-ignites every few seconds in a looping demo.
				verbMs: loop ? t % 3000 : itemMs,
				verbSeed: hash01(index + Math.floor(loop ? t / 3000 : 0)),
				style: style(),
			};
			const header = ui.theme.fg(
				"dim",
				`festive-spinner demo · ${item.title} · ${used}` + (loop ? " · /verbs demo stop" : ` · ${index + 1}/${items.length}`),
			);
			ui.setWidget(DEMO_WIDGET, [header, `  ${renderEffect(used, item.verb, palette, frame)} ${ui.theme.fg("dim", "(12s)")}`]);
		};
		tick();
		demoTimer = setInterval(tick, FRAME_MS);
		return undefined;
	};

	pi.registerCommand("verbs", {
		description: "Working verbs: show active holidays, list them, preview a date, or demo the effects",
		handler: async (args, ctx) => {
			ui = ctx.ui;
			({ settings, problems } = loadSettings());
			const [sub, value] = args.trim().split(/\s+/);

			if (sub === "demo") {
				if (value === "stop") {
					stopDemo();
					return;
				}
				const error = startDemo(value);
				if (error) ctx.ui.notify(error, "warning");
				return;
			}

			if (sub === "list") {
				const enabled = enabledIds(settings);
				const year = new Date(today() * 86_400_000).getUTCFullYear();
				const lines = HOLIDAYS.map((h) => {
					const state = enabled.has(h.id) ? "on " : "off";
					const kind = h.defaultOn ? "default" : "opt-in";
					const effect = settings.effects[h.id] ?? h.effect;
					return `[${state}] ${h.id} (${kind}, ${effect}): ${describeWindows(h, year, settings.thanksgiving)}`;
				});
				ctx.ui.notify([`Holidays in ${year}:`, ...lines, `Settings: ${SETTINGS_PATH}`].join("\n"), "info");
				return;
			}

			if (sub === "preview") {
				if (!value || value === "off") {
					previewDay = undefined;
					ctx.ui.notify(`Preview off, back to today.\n${describeDay(today())}`, "info");
					return;
				}
				const day = parseDay(value);
				if (day === undefined) {
					ctx.ui.notify("Usage: /verbs preview YYYY-MM-DD  (or /verbs preview off)", "warning");
					return;
				}
				previewDay = day;
				ctx.ui.notify(`${describeDay(day)}\nSend a prompt to see it live. /verbs preview off to stop.`, "info");
				return;
			}

			const s = settings;
			const overrides = Object.entries(s.effects).map(([id, e]) => `${id}=${e}`);
			const summary = [
				describeDay(today()),
				"",
				`Thanksgiving: ${s.thanksgiving === "ca" ? "Canada" : "US"} · animation: ${s.shimmer ? "on" : "off"}`,
				`Opted in: ${s.optIn.join(", ") || "none"} · opted out: ${s.optOut.join(", ") || "none"}`,
				`Effect overrides: ${overrides.join(", ") || "none"}`,
				...problems.map((p) => `Warning: ${p}`),
				"Commands: /verbs list · /verbs preview YYYY-MM-DD · /verbs demo [holiday|effect|stop]",
			];
			ctx.ui.notify(summary.join("\n"), "info");
		},
	});
}

/** A stable number in [0, 1) for an integer, so the demo's lightsaber color is the same each pass. */
function hash01(n: number): number {
	const x = Math.sin(n * 12.9898) * 43758.5453;
	return x - Math.floor(x);
}
