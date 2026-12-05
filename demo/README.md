# The demo — a from-scratch rebuild of the first LoD screen

This folder is a **standalone bot** that does one thing: the very first
Legends-of-Discord prototype screen, the one shown in the demo gif.

```bash
npm run demo        # same DISCORD_TOKEN as the main bot — run one at a time
```

Then in any channel: `/demo` (slash) or `!demo` (prefix). The startup log says
where `/demo` was registered — a guild (instant) or globally (Discord can take
up to an hour), and whether it had to go through the REST client because the
installed discord.js does not expose a command manager.

## What it draws

```
┌──────────────────────────────────┐
│ Hamzalopode                      │   panel 1
│ HP: 10/10        Mana: 6/6       │
│ 🟥🟥🟥🟥🟥🟥🟥🟥🟥🟥   🟦🟦🟦🟦🟦🟦   │
└──────────────────────────────────┘
┌──────────────────────────────────┐
│ 🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩      │   panel 2: the field
│ 🟩🟩🟩🟩🟩🟩🟩🟩🧍🟩🟩🟩🟩🟩🟩🟩      │
│ ...                              │
│ x: 8, y: 7, area:                │   the coordinate line
│ > You wake up on the field.      │   the dialogue, inside the same
│ > You lost 1 HP !                │   embed, under x and y
└──────────────────────────────────┘
  7   ·   ·   ·         <- the gif's pad; only 1-4 walk for now
  6   ·   1   ·
  5   4   2   3
  -1  Hamzalopode#7830
```

What it looks like, rendered from the real panel code:
[`docs/emojis/demo-mock.png`](../docs/emojis/demo-mock.png).

The gif's field is a rendered image. This bot keeps the project's rule that
nothing in-game is an image: the field is a grid of emoji built **from the
tileset in `tileset/`**, and the bars are one emoji per point.

| Emoji | Art |
| --- | --- |
| `demo_grass_1` | `dngn/floor/grass/grass0.png` |
| `demo_grass_2` | `dngn/floor/grass/grass-dark0.png` (1 tile in 7, the speckle) |
| `demo_tree` | `dngn/trees/tree1.png` |
| `demo_monster` | `mon/humanoids/gnoll.png` |
| `demo_player` | `player/base/human_m.png` |
| `tile_rock` | `item/misc/misc_stone.png` |
| `bar_hp` / `bar_hp_empty` | drawn segment, red / dark |
| `bar_mana` / `bar_mana_empty` | drawn segment, blue / dark |

They are generated, not hand-drawn:

```bash
npm run build:emojis     # tileset 32px -> 128px PNGs in docs/emojis
```

then `/emojis upload` in Discord — it writes the ids into `config/emojiIds.js`
itself (and prints them as a fallback). Restart after that.

The demo loads the application emoji list at startup, because
`/emojis upload` creates *application* emojis and those never appear in
`client.emojis.cache`; checking only the guild cache made every glyph fall back
to `🟩` / `🧍` / `🟥` / `🟦` / `⬛` even though the art was uploaded. A missing
emoji still falls back, and nothing breaks either way.

## How the pad moves you

The pad is the gif's 4 × 4 diamond. Of the digits, **only 1, 2, 3 and 4 are
wired to movement for now**, and they are plain compass moves — `1` up, `2`
down, `3` right, `4` left. The rest answer a press with nothing until they get
a job:

| Button | |
| --- | --- |
| `1` | up |
| `2` | down |
| `3` | right |
| `4` | left |
| `5` `6` `7` | drawn, inert |
| the three blank cells | layout only, inert |
| `-1` | step back one move |
| name plate | disabled, just a label |

An inert press changes nothing — no step, no undo entry, no footer note. An
old panel from the short-lived number-pad layout still resolves its ids (the
old `demo_move_north`, `8` and `9`) without throwing; they are simply inert too.

The field is 24 × 14 tiles shown through a 16 × 7 window. The window only
slides when you reach its edge, so a step is always visible.

## The game

The panel is exactly the gif's; the field is a small game.

- **Grown from a seed.** 24 × 14 tiles: grass, trees (7 %), boulders (3 %) and
  about a dozen monsters. The same seed always grows the same field, and the
  spawn square plus its eight neighbours are always left clear.
- **Scenery stops you.** Walking into a tree or a boulder does nothing; the
  edges of the field block too.
- **Monsters fight back.** Walking into a gnoll is an attack, not a step: it
  loses a hit point and bites for 1. Two hits kill it and the square opens up.
  Your HP bar is the feedback — the panel never gains a message box.
- **Death is cheap.** At 0 HP you wake up on the spawn square, healed, with the
  undo history cleared.
- **Walking rests you.** One HP back every 12 steps, never above the maximum,
  so a run does not end the first time you lose a fight.
- **`-1` only undoes movement.** Damage stays taken and monsters stay dead —
  it is a "step back", not a rewind.
- **`/demo reset`** (`!demo reset`) throws the run away and deals a new seed.

## The dialogue

The field embed carries the dialogue: under `x: 8, y: 7, area:` sit **four
lines, each permanently prefixed by a literal `>`** — the character itself,
not Discord's blockquote (see below). They fill from the bottom up, the way a
console does, and an empty slot is just the `>` waiting for something to say:

```
x: 8, y: 7, area:
>
>
>You wake up on the field.
>You lost 1 HP !
```

| Event | Line |
| --- | --- |
| a bite | `You lost 1 HP !` |
| a kill | `You slew a gnoll !` |
| the rest rule | `You rested 1 HP !` |
| walking into scenery or an edge | `You cannot walk there !` |
| `-1` | `You step back.` |
| `-1` with nothing to undo | `Nothing to undo.` |
| 0 HP | `You fell ! Back at the start.` |

Walking normally says nothing — the sprite moving is the feedback — and an
inert cell (5, 6, 7, the blank cells) says nothing either, so an inert press
does not redraw anything.

**Nothing is timed.** The box only changes when something actually happens:
no fade, no expiry, no timer — the panel is redrawn on an action and at no
other moment. The four lines show the newest `LOG_LINES` and the history
behind them is capped at forty.

**Why the `>` is not a blockquote.** A line that starts with `>` is markdown
for a quote, and Discord would replace it with a grey bar down the side. The
panel puts a zero-width space in front of the `>` (see `CARET` in `view.js`),
which the parser does not treat as the start of a line, so what you get is the
character and nothing else.

Only the newest panel is live: opening `/demo` again freezes the old message,
and pressing it gets a quiet ephemeral "that panel is an old one" instead of
silently moving your game behind the panel you are looking at. The live panel
is remembered by its **message** id — `interaction.reply()` returns the
interaction's id instead (the two are different snowflakes), so the id comes
from `fetchReply()`; getting that wrong refuses every press on the panel you
are actually looking at.

A panel also belongs to the name on its plate. If somebody else presses your
pad they get an ephemeral "that field is Hamzalopode#7830's" and nothing moves
— no second game is even created — so a shared channel cannot end up with two
people fighting over one field.

## Files

| File | What it is |
| --- | --- |
| `world.js` | field generation, spawn, vitals, compass, camera, movement, combat, undo |
| `view.js` | the two embeds, the dialogue and the 4 × 4 pad |
| `handler.js` | button routing (`applyButton` is pure), `/demo` opener, reset, panel ownership |
| `store.js` | one in-memory game per player, pruned after an hour idle |
| `index.js` | the client: slash command, prefix command, button listener |
| `selfcheck.js` | draws one panel at startup, so a half-updated checkout fails loudly |
| `register.js` | registers `/demo` from whatever the client offers, or says why it could not |

No database and no profiles: restart the bot and everybody is back on
`x: 8, y: 7`.

## Tests

```bash
npm run test:demo     # node scripts/check-demo.mjs
```

38 checks: both panels, the bar maths, the 16 × 7 window with exactly one
sprite, the 4 × 4 pad with `-1` and the disabled name plate, the four wired
digits against the diamond, and the inert cells changing nothing, undo, edge blocking, the camera, per-player
isolation, idle pruning, the game side — seed stability, the clear spawn ring,
scenery blocking, monster damage and death, the death respawn, regen and that
undo never heals or revives — and the feedback: every footer note, a quiet
dialogue — four caret lines inside the field embed under the coordinates, the
box filling from the bottom and scrolling the oldest off the top, the history
cap, an empty box, proof that time alone changes nothing, the startup
self-check — and the old-panel guard (including the
interaction-id-versus-message-id case), the name plate and the `/demo`
registration — guild manager, application manager, the REST fallback for an
install whose client has no `commands.create`, an unreachable `GUILD_ID`, and
a failed API call.
