# pi-shenanigans

Small UI delights for the [pi](https://github.com/earendil-works/pi) coding agent.

## What's inside

### Festive spinner

The festive spinner replaces pi's plain "Working…" row with a rotating whimsical verb and a live timer, such as `Razzmatazzing… (14s)`. The verb is animated with a smooth color flow. While the model is reasoning, the row says `Thinking…` instead. When pi finishes, a dim `✻ Worked for 1m 23s` line is added to the chat. You see it, but it is never sent to the model.

Around holidays, holiday verbs mix in with their own colors and animation. Christmas verbs twinkle like a string of lights, Halloween verbs flicker like jack-o'-lantern candles, and Star Wars Day verbs ignite like a lightsaber. Holiday verbs show up about half the time during a holiday's window and every time on the day itself.

| Holiday | When | Effect | On by default |
|---|---|---|---|
| New Year's | Dec 31 to Jan 2 | sparkle | yes |
| Valentine's Day | Feb 10 to 14 | heartbeat | yes |
| Pi Day | Mar 14 | flow | yes |
| St. Patrick's Day | Mar 14 to 17 | rainbow-gold | yes |
| April Fools' | Apr 1 | glitch | yes |
| Halloween | October | flicker | yes |
| Thanksgiving (Canada or US) | 5 days before to the day | flow | yes |
| Christmas season | Dec 1 to 26 | lights | yes |
| Lunar New Year | a week before to the Lantern Festival | firecrackers | opt in |
| Mid-Autumn Festival | 5 days before to the day | moon-glow | opt in |
| Diwali | 3 days before to 2 days after | diyas | opt in |
| Hanukkah | all eight nights | menorah | opt in |
| Eid al-Fitr | 3 days before to 3 days after | lanterns | opt in |
| Easter | Good Friday to Easter Monday | flow | opt in |
| Star Wars Day | May 4 | lightsaber | opt in |

Lunar and religious holidays move every year. Easter and Thanksgiving are calculated, and the other moving dates come from a table in `extensions/festive-spinner/holidays.ts` that covers 2026 to 2036.

#### Commands

- `/verbs` shows what is active today and your settings.
- `/verbs list` shows every holiday, whether it is on, its effect, and its dates this year.
- `/verbs preview 2027-02-06` pretends it is that date until you run `/verbs preview off`.
- `/verbs demo` plays every effect live above the editor. Add a holiday id or effect name, such as `/verbs demo christmas`, to loop just that one, and use `/verbs demo stop` to end it.

### Status line

The status line replaces pi's built-in two-line footer with one line:

```
deepseek/deepseek-v4.1-flash-1214 high | ctx 2.0% 20k/1.0M auto | ↑46k ↓9.7k R341k cache 97.2% last | ~/Workspace/inventoria (main) | $0.0108
```

- The model name comes first, followed by the thinking level when the model supports reasoning.
- `ctx` shows how full the context window is: the percentage, tokens in use, window size, and `auto` when automatic compaction is on or `manual` when it is off. It turns yellow above 70% and red above 90%.
- `↑` is input tokens sent to the model, `↓` is output tokens generated, `R` is tokens read from the prompt cache, and `W` is tokens written to it. `cache ... last` is the cache hit rate of the latest model reply, not the average over the session. The rate stays hidden until the session has used the cache.
- The path is relative to home, with the git branch in parentheses and the session name after a bullet when there is one.
- The cost is the session total, with 4 decimals below $0.10 and 3 above. On a subscription-backed login, such as Claude Pro/Max or Kimi Coding, it adds `(sub)` to remind you the dollar figure is an estimate and not a charge.
- Token counts have priority over the path on narrow terminals: the line tries both, then the token counts only, then the path only, so the model, context and cost stay visible. Statuses other extensions set with `setStatus()` follow the cost on the same line when there is room. The line is cut with `...` only when even the model, context and cost do not fit.

The status line replaces the built-in footer, so pi's usual path and stats line is not shown while it is enabled. Compared with the built-in footer, it does not show the provider prefix when more than one provider is configured, does not show the `→ routed model` arrow for virtual models, and does not show Radius `(sub)` or `(payg)` labels. Disable the extension in `pi config` to get the built-in footer back.

## Install

Pi 1.10 or later is required.

```sh
pi install git:github.com/shermanhui/pi-shenanigans
```

Installing the package turns on every delight in it. To switch one off, run `pi config` and disable it there.

To work on it from a local clone, install the folder instead. Pi loads it in place, so your edits take effect after `/reload`.

```sh
pi install ~/path/to/pi-shenanigans
```

## Settings

Settings live in `~/.pi/agent/shenanigans.json`, with one section per delight. Every field is optional.

```json
{
  "spinner": {
    "thanksgiving": "ca",
    "optIn": ["lunar-new-year", "mid-autumn"],
    "optOut": ["pi-day"],
    "shimmer": true,
    "effects": { "christmas": "flow", "everyday": "sparkle" },
    "extraVerbs": ["Yak-shaving"]
  }
}
```

- `thanksgiving` picks the Canadian (`"ca"`) or US (`"us"`, the default) date.
- `optIn` turns on opt-in holidays, and `optOut` turns off default ones.
- `shimmer` set to `false` keeps the colors but stops the animation.
- `effects` swaps the effect for a holiday, or for everyday verbs with the key `"everyday"`. The effects are `flow`, `lights`, `sparkle`, `heartbeat`, `rainbow-gold`, `glitch`, `flicker`, `firecrackers`, `moon-glow`, `diyas`, `menorah`, `lanterns` and `lightsaber`.
- `extraVerbs` adds your own everyday verbs.

Run `/reload` in pi after changing settings.

## Development

The code is TypeScript that pi loads directly, so there is no build step. Tests use Node's built-in test runner and need Node 22.19 or later.

```sh
npm test
```

Each delight lives in its own folder under `extensions/` and is listed in the `pi.extensions` field of `package.json`. After adding or editing a delight, run `/reload` in pi to load it in the current session.
