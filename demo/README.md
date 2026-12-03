# The demo — a from-scratch rebuild of the first LoD screen

This folder is a **standalone bot** that does one thing: the very first
Legends-of-Discord prototype screen, the one shown in the demo gif.

```bash
npm run demo        # same DISCORD_TOKEN as the main bot — run one at a time
```

Then in any channel: `/demo` (slash) or `!demo` (prefix).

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
│ x: 8, y: 7, area:                │   footer
└──────────────────────────────────┘
  7   ·   ·   ·         <- the number pad *is* the compass
  6   ·   1   ·
  5   4   2   3
  -1  Hamzalopode#7830
```

The gif's field is a rendered image. This bot keeps the project's rule that
nothing in-game is an image: the field is a grid of emoji built **from the
tileset in `tileset/`**, and the bars are one emoji per point.

| Emoji | Art |
| --- | --- |
| `demo_grass_1` | `dngn/floor/grass/grass0.png` |
| `demo_grass_2` | `dngn/floor/grass/grass-dark0.png` (1 tile in 6, the speckle) |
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

then `/emojis upload` in Discord and paste the printed block into
`config/emojiIds.js`. Until the IDs are pasted (or in a guild that cannot see
the emojis) every glyph falls back to `🟩` / `🧍` / `🟥` / `🟦` / `⬛`, so the
screen never breaks.

## How the pad moves you

The layout on screen is the map, so the pad is read as a compass:

| Cell | | Cell | |
| --- | --- | --- | --- |
| `7` | north-west | blank above `4` | **north** |
| `6` | west | `1` | north-east |
| `5` | south-west | `4` | south |
| `2` | south-east | `3` | east |
| `-1` | step back one move | name plate | disabled, just a label |

`8` and `9` were never on the original pad, so north sits on the empty cell
above `4` — it still looks blank, exactly like the gif, and it walks.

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

## Files

| File | What it is |
| --- | --- |
| `world.js` | field generation, spawn, vitals, compass, camera, movement, combat, undo |
| `view.js` | the two embeds and the 4 × 4 pad |
| `handler.js` | button routing (`applyButton` is pure), `/demo` opener and reset |
| `store.js` | one in-memory game per player, pruned after an hour idle |
| `index.js` | the client: slash command, prefix command, button listener |

No database and no profiles: restart the bot and everybody is back on
`x: 8, y: 7`.

## Tests

```bash
npm run test:demo     # node scripts/check-demo.mjs
```

25 checks: both panels, the bar maths, the 16 × 7 window with exactly one
sprite, the 4 × 4 pad with `-1` and the disabled name plate, all eight
directions against the layout, undo, edge blocking, the camera, per-player
isolation, idle pruning, and the game side — seed stability, the clear spawn
ring, scenery blocking, monster damage and death, the death respawn, regen
and that undo never heals or revives.
