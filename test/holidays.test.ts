import assert from "node:assert/strict";
import { test } from "node:test";
import { activeHolidays, HOLIDAYS, parseDay, type ThanksgivingRegion } from "../extensions/festive-spinner/holidays.ts";

const all = new Set(HOLIDAYS.map((h) => h.id));
const defaults = new Set(HOLIDAYS.filter((h) => h.defaultOn).map((h) => h.id));

/** Active holiday ids on a date, with "*" marking the holiday's own day. */
function active(date: string, enabled: Set<string>, region: ThanksgivingRegion = "ca"): string[] {
	const day = parseDay(date);
	assert.ok(day !== undefined, `bad date ${date}`);
	return activeHolidays(day, enabled, region)
		.map((a) => a.holiday.id + (a.isCore ? "*" : ""))
		.sort();
}

test("Christmas season covers December, with the 24th and 25th as the core", () => {
	assert.deepEqual(active("2026-12-13", defaults), ["christmas"]);
	assert.deepEqual(active("2026-12-25", defaults), ["christmas*"]);
	assert.deepEqual(active("2026-12-27", defaults), []);
});

test("New Year's crosses the year boundary", () => {
	assert.deepEqual(active("2026-12-31", defaults), ["new-year*"]);
	assert.deepEqual(active("2027-01-02", defaults), ["new-year"]);
	assert.deepEqual(active("2027-01-03", defaults), []);
});

test("opt-in holidays stay off unless enabled", () => {
	assert.deepEqual(active("2027-02-06", defaults), []);
	assert.deepEqual(active("2027-02-06", all), ["lunar-new-year*"]);
});

test("Lunar New Year runs through the Lantern Festival", () => {
	assert.deepEqual(active("2027-02-20", all), ["lunar-new-year"]);
	assert.deepEqual(active("2027-02-21", all), []);
});

test("Hanukkah covers eight nights, including across New Year", () => {
	assert.deepEqual(active("2026-12-13", all), ["christmas"]); // 2026 ended Dec 12
	assert.deepEqual(active("2035-12-31", new Set(["hanukkah"])), ["hanukkah"]);
	assert.deepEqual(active("2036-01-02", new Set(["hanukkah"])), ["hanukkah"]);
});

test("Easter runs Good Friday to Easter Monday", () => {
	assert.deepEqual(active("2027-03-26", all), ["easter"]);
	assert.deepEqual(active("2027-03-28", all), ["easter*"]);
});

test("Pi Day and St. Patrick's overlap", () => {
	assert.deepEqual(active("2027-03-14", defaults), ["pi-day*", "st-patricks"]);
});

test("Thanksgiving follows the configured country", () => {
	assert.deepEqual(active("2027-10-11", defaults, "ca"), ["halloween", "thanksgiving*"]);
	assert.deepEqual(active("2027-11-25", defaults, "us"), ["thanksgiving*"]);
	assert.deepEqual(active("2027-11-25", defaults, "ca"), []);
});

test("parseDay rejects impossible dates", () => {
	assert.equal(parseDay("2027-02-30"), undefined);
	assert.equal(parseDay("tomorrow"), undefined);
});
