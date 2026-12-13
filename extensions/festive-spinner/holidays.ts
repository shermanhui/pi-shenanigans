/**
 * Holiday calendar for the festive spinner.
 *
 * Each holiday has a window (when its verbs mix in) and a core (the day(s) of
 * the holiday itself, when its verbs show every time). Dates are local
 * calendar days, handled as "day numbers" (days since 1970-01-01) so that
 * adding and subtracting days is plain arithmetic.
 *
 * Lunar and religious holidays move every year. Easter and Thanksgiving are
 * computed. The rest come from LUNAR_TABLE below, which covers 2026-2036.
 * Observed dates can differ by a day by region or moon sighting; the windows
 * are wide enough that this rarely matters. Extend the table before 2037.
 */

import type { EffectName } from "./effects.ts";

export type Rgb = [number, number, number];

export interface Palette {
	/** Base colors, cycled across the characters of the verb. */
	colors: Rgb[];
	/** The color the shimmer band brightens toward. */
	glow: Rgb;
}

export type ThanksgivingRegion = "ca" | "us";

export interface Span {
	start: number;
	end: number;
}

export interface HolidayWindow {
	window: Span;
	core: Span;
}

export interface Holiday {
	id: string;
	name: string;
	defaultOn: boolean;
	palette: Palette;
	/** How the verb animates (see effects.ts). */
	effect: EffectName;
	verbs: string[];
	/** Windows for a given year. A window may spill into the next or previous year. */
	windows(year: number, region: ThanksgivingRegion): HolidayWindow[];
}

// ---------------------------------------------------------------------------
// Day-number helpers
// ---------------------------------------------------------------------------

const MS_PER_DAY = 86_400_000;

export function dayNumber(year: number, month: number, day: number): number {
	return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function dayNumberOf(date: Date): number {
	return dayNumber(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function formatDay(n: number): string {
	return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Parses "YYYY-MM-DD" into a day number, or undefined. */
export function parseDay(text: string): number | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
	if (!m) return undefined;
	const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const n = dayNumber(y, mo, d);
	return formatDay(n) === text.trim() ? n : undefined;
}

function yearOf(n: number): number {
	return new Date(n * MS_PER_DAY).getUTCFullYear();
}

/** The nth given weekday (0 = Sunday) of a month, as a day number. */
function nthWeekday(year: number, month: number, weekday: number, nth: number): number {
	const first = dayNumber(year, month, 1);
	const firstWeekday = new Date(first * MS_PER_DAY).getUTCDay();
	return first + ((weekday - firstWeekday + 7) % 7) + (nth - 1) * 7;
}

/** Easter Sunday (Gregorian), by the anonymous computus. */
function easter(year: number): number {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31);
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return dayNumber(year, month, day);
}

function fixed(month: number, day: number, before: number, after: number) {
	return (year: number): HolidayWindow[] => {
		const d = dayNumber(year, month, day);
		return [{ window: { start: d - before, end: d + after }, core: { start: d, end: d } }];
	};
}

function around(d: number, before: number, after: number, coreDays = 1): HolidayWindow {
	return { window: { start: d - before, end: d + after }, core: { start: d, end: d + coreDays - 1 } };
}

// ---------------------------------------------------------------------------
// Moving dates, 2026-2036. [month, day] per year.
// ---------------------------------------------------------------------------

type MD = [number, number];

const LUNAR_TABLE: Record<string, Record<number, MD[]>> = {
	// Lunar New Year's Day (first day of the first lunar month).
	"lunar-new-year": {
		2026: [[2, 17]], 2027: [[2, 6]], 2028: [[1, 26]], 2029: [[2, 13]], 2030: [[2, 3]], 2031: [[1, 23]],
		2032: [[2, 11]], 2033: [[1, 31]], 2034: [[2, 19]], 2035: [[2, 8]], 2036: [[1, 28]],
	},
	// Mid-Autumn Festival (15th day of the 8th lunar month).
	"mid-autumn": {
		2026: [[9, 25]], 2027: [[9, 15]], 2028: [[10, 3]], 2029: [[9, 22]], 2030: [[9, 12]], 2031: [[10, 1]],
		2032: [[9, 19]], 2033: [[9, 8]], 2034: [[9, 27]], 2035: [[9, 16]], 2036: [[10, 4]],
	},
	// Diwali (main day, Lakshmi Puja).
	diwali: {
		2026: [[11, 8]], 2027: [[10, 29]], 2028: [[10, 17]], 2029: [[11, 5]], 2030: [[10, 26]], 2031: [[11, 14]],
		2032: [[11, 2]], 2033: [[10, 22]], 2034: [[11, 10]], 2035: [[10, 30]], 2036: [[10, 19]],
	},
	// Hanukkah: the evening the first candle is lit.
	hanukkah: {
		2026: [[12, 4]], 2027: [[12, 24]], 2028: [[12, 12]], 2029: [[12, 1]], 2030: [[12, 20]], 2031: [[12, 9]],
		2032: [[11, 27]], 2033: [[12, 16]], 2034: [[12, 6]], 2035: [[12, 25]], 2036: [[12, 13]],
	},
	// Eid al-Fitr. 2033 has two.
	"eid-al-fitr": {
		2026: [[3, 20]], 2027: [[3, 10]], 2028: [[2, 27]], 2029: [[2, 14]], 2030: [[2, 5]], 2031: [[1, 24]],
		2032: [[1, 14]], 2033: [[1, 2], [12, 23]], 2034: [[12, 12]], 2035: [[12, 1]], 2036: [[11, 20]],
	},
};

/** The years LUNAR_TABLE covers, for the /verbs status warning. */
export const TABLE_YEARS = { first: 2026, last: 2036 };

function fromTable(id: string, before: number, after: number, coreDays = 1) {
	return (year: number): HolidayWindow[] =>
		(LUNAR_TABLE[id]?.[year] ?? []).map(([m, d]) => around(dayNumber(year, m, d), before, after, coreDays));
}

// ---------------------------------------------------------------------------
// The holidays
// ---------------------------------------------------------------------------

const WHITE: Rgb = [255, 255, 255];

export const HOLIDAYS: Holiday[] = [
	// ----- On by default (North American) -----
	{
		id: "new-year",
		name: "New Year's",
		defaultOn: true,
		effect: "sparkle",
		palette: { colors: [[255, 200, 60], [200, 200, 215]], glow: [255, 250, 220] },
		verbs: ["Countdowning", "Confettiing", "Resolutioning", "Auld-Lang-Syning", "Champagne-popping", "Noisemaking", "Ball-dropping"],
		windows: (y) => [{ window: { start: dayNumber(y, 12, 31), end: dayNumber(y + 1, 1, 2) }, core: { start: dayNumber(y, 12, 31), end: dayNumber(y + 1, 1, 1) } }],
	},
	{
		id: "valentines",
		name: "Valentine's Day",
		defaultOn: true,
		effect: "heartbeat",
		palette: { colors: [[255, 105, 150], [220, 40, 70]], glow: [255, 210, 225] },
		verbs: ["Swooning", "Serenading", "Cupid-ing", "Smooching", "Rose-petaling", "Heart-doodling", "Lovestruck-ing"],
		windows: fixed(2, 14, 4, 0),
	},
	{
		id: "pi-day",
		name: "Pi Day",
		defaultOn: true,
		effect: "flow",
		palette: { colors: [[130, 180, 255], [255, 170, 90]], glow: WHITE },
		verbs: ["Circumferencing", "Irrationalizing", "Pie-baking", "Radiusing", "Digit-reciting", "Diametering"],
		windows: fixed(3, 14, 0, 0),
	},
	{
		id: "st-patricks",
		name: "St. Patrick's Day",
		defaultOn: true,
		effect: "rainbow-gold",
		palette: { colors: [[60, 180, 75], [120, 220, 100]], glow: [230, 255, 200] },
		verbs: ["Leprechauning", "Shamrocking", "Rainbow-chasing", "Gold-potting", "Jigging", "Clover-hunting"],
		windows: fixed(3, 17, 3, 0),
	},
	{
		id: "april-fools",
		name: "April Fools'",
		defaultOn: true,
		effect: "glitch",
		palette: { colors: [[255, 90, 90], [255, 200, 60], [90, 210, 120], [90, 160, 255], [190, 120, 255]], glow: WHITE },
		verbs: ["Pranking", "Hoodwinking", "Tomfooling", "Whoopee-cushioning", "Leg-pulling", "Bamboozling", "Gotcha-ing"],
		windows: fixed(4, 1, 0, 0),
	},
	{
		id: "halloween",
		name: "Halloween",
		defaultOn: true,
		effect: "flicker",
		palette: { colors: [[255, 140, 0], [150, 80, 220]], glow: [255, 225, 160] },
		verbs: ["Haunting", "Cauldron-stirring", "Trick-or-treating", "Spooking", "Pumpkin-carving", "Cobwebbing", "Ghosting", "Broomsticking"],
		windows: (y) => [{ window: { start: dayNumber(y, 10, 1), end: dayNumber(y, 10, 31) }, core: { start: dayNumber(y, 10, 31), end: dayNumber(y, 10, 31) } }],
	},
	{
		id: "thanksgiving",
		name: "Thanksgiving",
		defaultOn: true,
		effect: "flow",
		palette: { colors: [[210, 120, 40], [180, 80, 40], [230, 180, 60]], glow: [255, 230, 170] },
		verbs: ["Gobbling", "Basting", "Gravy-ladling", "Pie-slicing", "Stuffing", "Cranberrying", "Leftover-plotting"],
		windows: (y, region) => {
			// Canada: second Monday of October. US: fourth Thursday of November.
			const d = region === "ca" ? nthWeekday(y, 10, 1, 2) : nthWeekday(y, 11, 4, 4);
			return [around(d, 5, 0)];
		},
	},
	{
		id: "christmas",
		name: "Christmas season",
		defaultOn: true,
		effect: "lights",
		// Bulb colors, repeating along the string.
		palette: { colors: [[230, 45, 45], [40, 180, 80], [255, 200, 40], [60, 130, 255]], glow: [255, 240, 200] },
		verbs: ["Jingling", "Sleigh-riding", "Tinsel-draping", "Gift-wrapping", "Eggnogging", "Caroling", "Chimney-squeezing", "Stocking-stuffing", "Snowball-lobbing"],
		// All of December through Boxing Day.
		windows: (y) => [{ window: { start: dayNumber(y, 12, 1), end: dayNumber(y, 12, 26) }, core: { start: dayNumber(y, 12, 24), end: dayNumber(y, 12, 25) } }],
	},

	// ----- Opt in -----
	{
		id: "lunar-new-year",
		name: "Lunar New Year",
		defaultOn: false,
		effect: "firecrackers",
		palette: { colors: [[230, 40, 40], [255, 200, 50]], glow: [255, 240, 180] },
		verbs: ["Red-envelope-ing", "Dumpling-folding", "Firecrackering", "Lion-dancing", "Lantern-hanging", "Fortune-wishing", "Tangerine-gifting"],
		// A week before through the Lantern Festival (day 15).
		windows: fromTable("lunar-new-year", 7, 14),
	},
	{
		id: "mid-autumn",
		name: "Mid-Autumn Festival",
		defaultOn: false,
		effect: "moon-glow",
		palette: { colors: [[255, 200, 90], [240, 170, 60]], glow: [255, 250, 225] },
		verbs: ["Mooncake-munching", "Lantern-lighting", "Moon-gazing", "Pomelo-peeling", "Riddle-solving"],
		windows: fromTable("mid-autumn", 5, 0),
	},
	{
		id: "diwali",
		name: "Diwali",
		defaultOn: false,
		effect: "diyas",
		palette: { colors: [[255, 160, 40], [255, 90, 120], [255, 215, 0]], glow: [255, 245, 200] },
		verbs: ["Diya-lighting", "Rangoli-drawing", "Sparkling", "Mithai-sharing", "Lamp-glowing"],
		windows: fromTable("diwali", 3, 2),
	},
	{
		id: "hanukkah",
		name: "Hanukkah",
		defaultOn: false,
		effect: "menorah",
		palette: { colors: [[70, 130, 230], [210, 215, 225]], glow: WHITE },
		verbs: ["Dreidel-spinning", "Latke-frying", "Menorah-lighting", "Gelt-unwrapping", "Sufganiyah-sugaring"],
		// All eight nights.
		windows: fromTable("hanukkah", 0, 8),
	},
	{
		id: "eid-al-fitr",
		name: "Eid al-Fitr",
		defaultOn: false,
		effect: "lanterns",
		palette: { colors: [[40, 170, 130], [230, 200, 90]], glow: [240, 255, 240] },
		verbs: ["Feasting", "Sweet-sharing", "Moon-sighting", "Date-nibbling", "Visit-making"],
		// The last days of Ramadan through a few days after.
		windows: fromTable("eid-al-fitr", 3, 3),
	},
	{
		id: "easter",
		name: "Easter",
		defaultOn: false,
		effect: "flow",
		palette: { colors: [[255, 179, 186], [186, 225, 255], [255, 255, 186], [218, 186, 255]], glow: WHITE },
		verbs: ["Egg-hunting", "Bunny-hopping", "Chocolate-nibbling", "Basket-weaving", "Egg-dyeing"],
		// Good Friday through Easter Monday.
		windows: (y) => [around(easter(y), 2, 1)],
	},
	{
		id: "star-wars",
		name: "Star Wars Day",
		defaultOn: false,
		effect: "lightsaber",
		// Lightsaber colors; each verb picks one.
		palette: { colors: [[80, 160, 255], [90, 230, 90], [235, 50, 50], [180, 90, 255]], glow: WHITE },
		verbs: ["Force-feeling", "Lightsabering", "Hyperspacing", "Droid-repairing", "Parsec-counting"],
		windows: fixed(5, 4, 0, 0),
	},
];

export interface ActiveHoliday {
	holiday: Holiday;
	/** True on the holiday itself, not just in its window. */
	isCore: boolean;
}

/** The enabled holidays whose window contains the given day. */
export function activeHolidays(day: number, enabled: Set<string>, region: ThanksgivingRegion): ActiveHoliday[] {
	const year = yearOf(day);
	const result: ActiveHoliday[] = [];
	for (const holiday of HOLIDAYS) {
		if (!enabled.has(holiday.id)) continue;
		let match: ActiveHoliday | undefined;
		// Look at neighbouring years too, for windows that cross New Year.
		for (const y of [year - 1, year, year + 1]) {
			for (const w of holiday.windows(y, region)) {
				if (day < w.window.start || day > w.window.end) continue;
				const isCore = day >= w.core.start && day <= w.core.end;
				if (!match || isCore) match = { holiday, isCore };
			}
		}
		if (match) result.push(match);
	}
	return result;
}

/** This year's windows for a holiday, as text, for /verbs list. */
export function describeWindows(holiday: Holiday, year: number, region: ThanksgivingRegion): string {
	const ws = holiday.windows(year, region);
	if (ws.length === 0) return "no dates for this year";
	return ws.map((w) => `${formatDay(w.window.start)} → ${formatDay(w.window.end)}`).join(", ");
}
