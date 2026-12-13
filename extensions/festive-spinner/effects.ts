/**
 * Animated text effects for the working verb.
 *
 * Every effect is a function from (text, palette, frame) to a colored string.
 * It decides one color per character for the current frame. The frame carries
 * the time since the turn started (`elapsedMs`) and since the current verb
 * appeared (`verbMs`), so effects are pure: the same inputs always give the
 * same picture. Randomness comes from hash(), which is deterministic, so a
 * "random" twinkle stays put for its time slot instead of changing every frame.
 *
 * Readability rule: brightness never drops below half. Only color and glow move.
 */

import { type Color, foregroundAnsi, mixColors, rgbColor, type TerminalColorMode } from "@earendil-works/pi-tui";
import type { Palette, Rgb } from "./holidays.ts";

export interface ShimmerStyle {
	mode: TerminalColorMode;
	/** True on light terminal themes: dimming fades toward white, glowing deepens toward black. */
	light: boolean;
}

export interface Frame {
	/** Milliseconds since the turn started. Drives continuous motion. */
	elapsedMs: number;
	/** Milliseconds since the current verb appeared. Drives one-off intros (the lightsaber's ignition). */
	verbMs: number;
	/** A number in [0, 1) that is fixed for the current verb. */
	verbSeed: number;
	style: ShimmerStyle;
}

type Effect = (text: string, palette: Palette, frame: Frame) => string;

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

const BLACK = rgbColor(0, 0, 0);
const WHITE = rgbColor(255, 255, 255);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (x: number) => {
	const t = clamp01(x);
	return t * t * (3 - 2 * t);
};

function c([r, g, b]: Rgb): Color {
	return rgbColor(r, g, b);
}

function mix(a: Color, b: Color, amount: number): Color {
	return mixColors(a, b, clamp01(amount), "srgb");
}

/** Brightness: 1 is the full color, 0 is half-bright (never lower, so text stays readable). */
function level(color: Color, brightness: number, style: ShimmerStyle): Color {
	return mix(color, style.light ? WHITE : BLACK, (1 - clamp01(brightness)) * 0.5);
}

/** Glow: 0 is the color itself, 1 is a hot highlight (toward white, or toward black on light themes). */
function glow(color: Color, amount: number, style: ShimmerStyle): Color {
	return style.light ? mix(color, BLACK, amount * 0.4) : mix(color, WHITE, amount * 0.75);
}

/** Deterministic pseudo-random number in [0, 1) for a pair of integers. */
function hash(a: number, b = 0): number {
	let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

/** Smooth random wobble in [0, 1] for one character, changing about once per `periodMs`. */
function noise(index: number, timeMs: number, periodMs: number): number {
	const k = timeMs / periodMs;
	const k0 = Math.floor(k);
	const s = smoothstep(k - k0);
	return hash(index, k0) * (1 - s) + hash(index, k0 + 1) * s;
}

/** Bell curve: 1 at x = 0, falling off with `width`. */
function bump(x: number, width: number): number {
	return Math.exp(-((x / width) ** 2));
}

/** Colors each character with colorAt(index, count). */
function paintChars(text: string, style: ShimmerStyle, colorAt: (i: number, n: number) => Color): string {
	const chars = [...text];
	let out = "";
	chars.forEach((ch, i) => {
		out += foregroundAnsi(colorAt(i, chars.length), style.mode) + ch;
	});
	return `${out}\x1b[39m`;
}

/**
 * The colors of a palette laid out as a repeating gradient, `charsPerColor`
 * wide per color, with each color followed by its highlight so neighbors never
 * blend through a muddy middle. `offset` shifts the gradient along the text.
 */
function gradient(palette: Palette, style: ShimmerStyle) {
	const glowColor = c(palette.glow);
	const stops = palette.colors.flatMap((rgb) => {
		const base = c(rgb);
		return [base, style.light ? mix(base, BLACK, 0.35) : mix(base, glowColor, 0.65)];
	});
	return (index: number, offset: number, charsPerColor = 4): Color => {
		const cycle = stops.length * charsPerColor;
		const position = (((index - offset) % cycle) + cycle) % cycle;
		const band = Math.floor(position / charsPerColor);
		const t = smoothstep(position / charsPerColor - band);
		return mix(stops[band] as Color, stops[(band + 1) % stops.length] as Color, t);
	};
}

const RAINBOW: Rgb[] = [
	[255, 80, 80],
	[255, 160, 50],
	[255, 230, 60],
	[90, 210, 110],
	[70, 160, 255],
	[170, 110, 255],
];
const GOLD: Rgb = [255, 200, 40];

// ---------------------------------------------------------------------------
// The effects
// ---------------------------------------------------------------------------

/** Everyday, Thanksgiving, Pi Day, Easter: the palette flows left to right. */
const flow: Effect = (text, palette, f) => {
	const at = gradient(palette, f.style);
	const offset = (f.elapsedMs / 1000) * 10;
	return paintChars(text, f.style, (i) => at(i, offset));
};

/** Christmas: a string of bulbs that twinkle on their own, flash now and then, and run a chase. */
const lights: Effect = (text, palette, f) => {
	const t = f.elapsedMs;
	const glowColor = c(palette.glow);
	// Every 7 seconds, a 1.4-second marquee chase.
	const chasing = (t + 4000) % 7000 < 1400;
	const chaseStep = Math.floor(t / 160);
	const flashSlot = Math.floor(t / 450);
	const flashProgress = (t % 450) / 450;
	return paintChars(text, f.style, (i) => {
		const bulb = c(palette.colors[i % palette.colors.length] as Rgb);
		const period = 900 + hash(i, 1) * 1100;
		const twinkle = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t / period + hash(i, 2)));
		let brightness = 0.35 + 0.65 * twinkle;
		let hot = 0;
		if (hash(i, flashSlot + 1000) < 0.05) hot = (1 - flashProgress) ** 1.5;
		if (chasing) {
			const on = (i + chaseStep) % 2 === 0;
			brightness = on ? 1 : 0;
			hot = Math.max(hot, on ? 0.3 : 0);
		}
		const lit = level(bulb, brightness, f.style);
		return f.style.light ? glow(lit, hot, f.style) : mix(lit, glowColor, hot * 0.8);
	});
};

/** New Year's: gold drifts slowly; letters pop bright like sparklers and fade. */
const sparkle: Effect = (text, palette, f) => {
	const at = gradient(palette, f.style);
	const offset = (f.elapsedMs / 1000) * 2;
	const slot = Math.floor(f.elapsedMs / 220);
	const progress = (f.elapsedMs % 220) / 220;
	return paintChars(text, f.style, (i) => {
		const pop = hash(i, slot) < 0.1 ? (1 - progress) ** 1.5 : 0;
		return glow(at(i, offset), pop, f.style);
	});
};

/** Valentine's: the whole word beats twice (lub-dub), then rests. */
const heartbeat: Effect = (text, palette, f) => {
	const at = gradient(palette, f.style);
	const x = (f.elapsedMs % 1300) / 1000;
	const pulse = Math.min(1, bump(x - 0.06, 0.05) + 0.7 * bump(x - 0.26, 0.06));
	return paintChars(text, f.style, (i) => glow(level(at(i, 0, 3), 0.4 + 0.6 * pulse, f.style), 0.4 * pulse, f.style));
};

/** St. Patrick's: a rainbow flows across the word and turns to gold at the end. */
const rainbowGold: Effect = (text, _palette, f) => {
	const at = gradient({ colors: RAINBOW, glow: [255, 255, 255] }, f.style);
	const offset = (f.elapsedMs / 1000) * 8;
	const gold = c(GOLD);
	const glint = 0.5 + 0.5 * Math.sin((2 * Math.PI * f.elapsedMs) / 900);
	return paintChars(text, f.style, (i, n) => {
		const p = n > 1 ? i / (n - 1) : 0;
		const toGold = smoothstep((p - 0.55) / 0.45);
		return glow(mix(at(i, offset, 2), gold, toGold), toGold * glint * 0.35, f.style);
	});
};

/** April Fools': calm, until a few letters glitch to random colors for a split second. */
const glitch: Effect = (text, palette, f) => {
	const at = gradient(palette, f.style);
	const offset = (f.elapsedMs / 1000) * 3;
	const slot = Math.floor(f.elapsedMs / 110);
	const glitching = hash(slot, 7) < 0.08;
	return paintChars(text, f.style, (i) => {
		if (glitching && hash(i, slot) < 0.45) {
			return glow(c(RAINBOW[Math.floor(hash(i, slot + 5) * RAINBOW.length)] as Rgb), 0.3, f.style);
		}
		return at(i, offset);
	});
};

/** Halloween: jack-o'-lantern flicker, with a purple ghost drifting through now and then. */
const flicker: Effect = (text, palette, f) => {
	const t = f.elapsedMs;
	const orange = c(palette.colors[0] as Rgb);
	const ghost = glow(c(palette.colors[1] ?? palette.glow), 0.25, f.style);
	// Every 6 seconds the ghost crosses in 2.2 seconds.
	const ghostT = (t + 3000) % 6000;
	return paintChars(text, f.style, (i, n) => {
		const brightness = 0.45 + 0.35 * noise(i, t, 90) + 0.2 * noise(-1, t, 200);
		const lit = level(orange, brightness, f.style);
		if (ghostT > 2200) return lit;
		const position = -2 + (n + 4) * (ghostT / 2200);
		return mix(lit, ghost, bump(i - position, 1.3));
	});
};

/** Lunar New Year: red, with gold firecracker bursts spreading out from random letters. */
const firecrackers: Effect = (text, palette, f) => {
	const t = f.elapsedMs;
	const red = c(palette.colors[0] as Rgb);
	const gold = c(palette.colors[1] ?? GOLD);
	const slot = Math.floor(t / 500);
	const p = (t % 500) / 500;
	const crackleSlot = Math.floor(t / 90);
	return paintChars(text, f.style, (i, n) => {
		let spark = 0;
		if (hash(slot, 4) < 0.75) {
			const center = hash(slot, 3) * n;
			spark = bump(Math.abs(i - center) - p * 3.5, 0.8) * (1 - p);
		}
		if (hash(i, crackleSlot + 77) < 0.04) spark = Math.max(spark, 0.9);
		return glow(mix(red, gold, spark), spark * 0.6, f.style);
	});
};

/** Mid-Autumn: a slow, soft breathing glow, like a paper lantern. */
const moonGlow: Effect = (text, palette, f) => {
	const at = gradient(palette, f.style);
	const s = (1 - Math.cos((2 * Math.PI * f.elapsedMs) / 3200)) / 2;
	return paintChars(text, f.style, (i) => glow(level(at(i, 0, 5), 0.55 + 0.45 * s, f.style), 0.3 * s, f.style));
};

/** Diwali: every letter is its own oil lamp, glowing gently on its own rhythm. */
const diyas: Effect = (text, palette, f) => {
	const t = f.elapsedMs;
	return paintChars(text, f.style, (i) => {
		const lamp = c(palette.colors[i % palette.colors.length] as Rgb);
		const period = 1600 + hash(i, 9) * 1400;
		const sway = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t / period + hash(i, 10)));
		const brightness = 0.55 + 0.35 * sway + 0.1 * noise(i, t, 140);
		return glow(level(lamp, brightness, f.style), 0.25 * sway, f.style);
	});
};

/** Hanukkah: letters light one by one like candles, stay lit for a moment, then start over. */
const menorah: Effect = (text, palette, f) => {
	const t = f.elapsedMs;
	const step = 320;
	return paintChars(text, f.style, (i, n) => {
		const total = n + 5; // a few steps fully lit before starting over
		const k = Math.floor(t / step) % total;
		const lit = Math.min(k, n);
		const candle = c(palette.colors[i % palette.colors.length] as Rgb);
		if (i >= lit) return level(candle, 0, f.style);
		const newest = i === lit - 1 && k <= n ? 1 - (t % step) / step : 0;
		const brightness = 0.85 + 0.15 * noise(i, t, 120);
		return glow(level(candle, brightness, f.style), 0.6 * newest, f.style);
	});
};

/** Eid: a slow lantern glow with the occasional gold twinkle. */
const lanterns: Effect = (text, palette, f) => {
	const at = gradient(palette, f.style);
	const s = (1 - Math.cos((2 * Math.PI * f.elapsedMs) / 2800)) / 2;
	const gold = c(palette.colors[1] ?? GOLD);
	const slot = Math.floor(f.elapsedMs / 300);
	const progress = (f.elapsedMs % 300) / 300;
	return paintChars(text, f.style, (i) => {
		const base = glow(level(at(i, 0, 5), 0.6 + 0.4 * s, f.style), 0.2 * s, f.style);
		if (hash(i, slot + 31) >= 0.04) return base;
		const twinkle = 1 - progress;
		return glow(mix(base, gold, twinkle), twinkle * 0.5, f.style);
	});
};

/** Star Wars Day: each verb ignites left to right as a lightsaber, then hums. */
const lightsaber: Effect = (text, palette, f) => {
	const saber = c(palette.colors[Math.floor(f.verbSeed * palette.colors.length)] ?? palette.glow);
	const ignited = (Math.min(1, f.verbMs / 450) * [...text].length);
	const hum = 0.85 + 0.1 * Math.sin((2 * Math.PI * f.elapsedMs) / 140) + 0.05 * noise(0, f.elapsedMs, 60);
	return paintChars(text, f.style, (i) => {
		if (i >= Math.ceil(ignited)) return level(saber, 0, f.style);
		const edge = i === Math.ceil(ignited) - 1 && f.verbMs < 450 ? 1 : 0;
		return glow(level(saber, hum, f.style), 0.35 + 0.55 * edge, f.style);
	});
};

export const EFFECTS = {
	flow,
	lights,
	sparkle,
	heartbeat,
	"rainbow-gold": rainbowGold,
	glitch,
	flicker,
	firecrackers,
	"moon-glow": moonGlow,
	diyas,
	menorah,
	lanterns,
	lightsaber,
} satisfies Record<string, Effect>;

export type EffectName = keyof typeof EFFECTS;

export function isEffectName(name: string): name is EffectName {
	return Object.hasOwn(EFFECTS, name);
}

export function renderEffect(name: EffectName, text: string, palette: Palette, frame: Frame): string {
	return EFFECTS[name](text, palette, frame);
}

/** A still frame, for previews: everything lit, motion at its start. */
export function stillFrame(style: ShimmerStyle): Frame {
	return { elapsedMs: 0, verbMs: 1e9, verbSeed: 0, style };
}
