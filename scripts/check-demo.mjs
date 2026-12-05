/**
 * Tests for the from-scratch demo screen (no Discord needed):
 *
 *   node scripts/check-demo.mjs
 */
import assert from "node:assert/strict";

import {
  applyButton,
  isStalePanel,
  openPanel,
  panelMessage,
  panelOwner,
  scheduleLogRefresh,
} from "../demo/handler.js";
import { DEMO_COMMAND, registerDemoCommand } from "../demo/register.js";
import { checkPanel } from "../demo/selfcheck.js";
import { gameFor, resetGames, pruneGames, IDLE_MS } from "../demo/store.js";
import { coordinateLine, fieldEmbed, logLines, PAD_IDS, renderPanel, STARTING_VITALS } from "../demo/view.js";
import {
  camera,
  createGame,
  log,
  LOG_LINES,
  LOG_GUTTER_MS,
  LOG_TTL_MS,
  nextLogExpiry,
  visibleLog,
  FALLBACK,
  fieldGlyphs,
  fieldRows,
  generateWorld,
  glyph,
  grassAt,
  MONSTER,
  monsterAt,
  move,
  SPAWN,
  TILE,
  tileAt,
  undo,
  VIEW,
  WORLD,
} from "../demo/world.js";
import { barGlyphs } from "../demo/view.js";
import { allEmojiNames, EMOJI_GROUPS, emojiId, pendingEmojis } from "../config/emojiIds.js";
import fs from "node:fs";
import path from "node:path";

/**
 * A dialogue line as the panel renders it: a literal `>` with a zero-width
 * space in front so Discord does not turn it into a blockquote.
 */
const Q = (text) => (text ? `\u200B>${text}` : "\u200B>");

const results = [];

// Tests are queued, then run in order so an async one (the panel-id test)
// finishes before the summary instead of after it.
const plan = [];
const section = (title) => plan.push({ header: title });
const test = (name, fn) => plan.push({ name, fn });

async function run() {
  for (const step of plan) {
    if (step.header) {
      console.log(`\n${step.header}`);
      continue;
    }
    try {
      await step.fn();
      results.push([true, step.name]);
      console.log(`  ✅ ${step.name}`);
    } catch (error) {
      results.push([false, step.name]);
      console.log(`  ❌ ${step.name}\n     ${error.message}`);
    }
  }
}

const fresh = () => createGame({ userId: "u1", name: "Hamzalopode#7830" });

/** Wipe the scenery so a movement test is about movement, not luck. */
function clearField(game) {
  game.terrain = Array.from({ length: WORLD.height }, () =>
    Array.from({ length: WORLD.width }, () => TILE.grass),
  );
  game.monsters.clear();
  return game;
}
const json = (frame) => ({
  embeds: frame.embeds.map((embed) => embed.toJSON()),
  components: frame.components.map((row) => row.toJSON().components),
});

section("emojis");
test("the demo emojis are registered and their PNGs exist", () => {
  const names = Object.keys(EMOJI_GROUPS.demo);
  assert.deepEqual(names, [
    "demo_grass_1",
    "demo_grass_2",
    "demo_tree",
    "demo_monster",
    "demo_player",
    "bar_hp",
    "bar_hp_empty",
    "bar_mana",
    "bar_mana_empty",
  ]);

  for (const name of names) {
    assert.ok(allEmojiNames().includes(name), `${name} is not in allEmojiNames()`);
    const file = path.resolve("docs/emojis", `${name}.png`);
    assert.ok(fs.existsSync(file), `missing ${name}.png — run npm run build:emojis`);

    // 128 x 128, straight out of the PNG header (no image library needed).
    const header = fs.readFileSync(file).subarray(0, 24);
    assert.equal(header.readUInt32BE(16), 128, `${name}.png is not 128 wide`);
    assert.equal(header.readUInt32BE(20), 128, `${name}.png is not 128 tall`);
  }

  // Names are either uploaded (a snowflake is configured) or still waiting for
  // `/emojis upload` — both are fine, an uploaded one just is not pending.
  const pending = pendingEmojis();
  for (const name of names) {
    if (emojiId(name)) assert.ok(!pending.includes(name), `${name} is uploaded but still pending`);
    else assert.ok(pending.includes(name), `${name} has no id and should be pending`);
  }
});

test("the field and bars use the configured emoji, not the fallback", () => {
  // Pretend the upload happened and the guild can see the emojis.
  for (const name of Object.keys(EMOJI_GROUPS.demo)) {
    EMOJI_GROUPS.demo[name] = "123456789012345678";
  }
  try {
    const glyphs = fieldGlyphs({ emojis: { cache: { has: () => true } } });
    assert.equal(glyphs.grass, "<:demo_grass_1:123456789012345678>");
    assert.equal(glyphs.grassDark, "<:demo_grass_2:123456789012345678>");
    assert.equal(glyphs.sprite, "<:demo_player:123456789012345678>");

    const bars = barGlyphs({ emojis: { cache: { has: () => true } } });
    assert.equal(bars.hp.filled, "<:bar_hp:123456789012345678>");
    assert.equal(bars.mana.empty, "<:bar_mana_empty:123456789012345678>");

    const [vitals] = json(renderPanel(fresh())).embeds;
    assert.ok(vitals.fields[0].value.startsWith("<:bar_hp:"), "the HP bar ignored the emoji");
    assert.ok(
      json(renderPanel(fresh())).embeds[1].description.startsWith("<:demo_grass_"),
      "the field ignored the emoji",
    );
  } finally {
    for (const name of Object.keys(EMOJI_GROUPS.demo)) EMOJI_GROUPS.demo[name] = null;
  }
});

test("application emojis count as usable, not as missing", () => {
  // This is the bug that kept the art hidden: `/emojis upload` creates
  // application emojis, which never appear in client.emojis.cache.
  for (const name of Object.keys(EMOJI_GROUPS.demo)) {
    EMOJI_GROUPS.demo[name] = "1570071493302558752";
  }
  try {
    const client = {
      emojis: { cache: new Map() },
      application: { emojis: { cache: new Map([["1570071493302558752", {}]]) } },
    };
    const glyphs = fieldGlyphs(client);
    assert.equal(glyphs.grass, "<:demo_grass_1:1570071493302558752>");
    assert.equal(glyphs.sprite, "<:demo_player:1570071493302558752>");
  } finally {
    for (const name of Object.keys(EMOJI_GROUPS.demo)) EMOJI_GROUPS.demo[name] = null;
  }
});

test("a cache that has not loaded yet is not evidence of a missing emoji", () => {
  for (const name of Object.keys(EMOJI_GROUPS.demo)) {
    EMOJI_GROUPS.demo[name] = "1570071493302558752";
  }
  try {
    const blank = { emojis: { cache: new Map() }, application: { emojis: { cache: new Map() } } };
    assert.equal(fieldGlyphs(blank).grass, "<:demo_grass_1:1570071493302558752>");
  } finally {
    for (const name of Object.keys(EMOJI_GROUPS.demo)) EMOJI_GROUPS.demo[name] = null;
  }
});

test("a guild that is missing the emoji gets the unicode stand-in", () => {
  for (const name of Object.keys(EMOJI_GROUPS.demo)) {
    EMOJI_GROUPS.demo[name] = "123456789012345678";
  }
  try {
    const glyphs = fieldGlyphs({ emojis: { cache: { has: () => false } } });
    assert.equal(glyphs.grass, FALLBACK.grass);
    assert.equal(glyphs.sprite, FALLBACK.sprite);
    assert.equal(glyph("demo_grass_1", "x"), "<:demo_grass_1:123456789012345678>");
  } finally {
    for (const name of Object.keys(EMOJI_GROUPS.demo)) EMOJI_GROUPS.demo[name] = null;
  }
});

test("the field mixes two grass tiles deterministically", () => {
  const dark = [];
  const light = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 12; x += 1) (grassAt(x, y) === "grassDark" ? dark : light).push([x, y]);
  }
  assert.ok(dark.length > 4 && light.length > 40, `expected a speckle, got ${dark.length} dark`);
  assert.equal(grassAt(3, 5), grassAt(3, 5), "the speckle must not be random");
});

section("panel");
test("two panels: vitals, then the field with its dialogue", () => {
  const { embeds } = json(renderPanel(fresh()));
  assert.equal(embeds.length, 2);

  const [vitals, field] = embeds;
  assert.equal(vitals.description, "**Hamzalopode#7830**");
  assert.deepEqual(
    vitals.fields.map((row) => row.name),
    ["HP: 10/10", "Mana: 6/6"],
  );
  const lines = field.description.split("\n");
  assert.equal(lines.length, VIEW.height + 1 + 1, "the map, the coordinate line, one quote");
  assert.equal(lines[VIEW.height], "x: 8, y: 7, area: ");
  assert.equal(lines.at(-1), Q("You wake up on the field."));
  assert.equal(field.footer, undefined, "the coordinates are in the description now");
});

test("bars are one square per point", () => {
  const [vitals] = json(renderPanel(fresh())).embeds;
  assert.equal(vitals.fields[0].value, FALLBACK.hpFull.repeat(STARTING_VITALS.maxHp));
  assert.equal(vitals.fields[1].value, FALLBACK.manaFull.repeat(STARTING_VITALS.maxMana));

  const hurt = fresh();
  hurt.hp = 4;
  const [vitalsHurt] = json(renderPanel(hurt)).embeds;
  assert.equal(
    vitalsHurt.fields[0].value,
    FALLBACK.hpFull.repeat(4) + FALLBACK.hpEmpty.repeat(6),
  );
  assert.equal(vitalsHurt.fields[0].name, "HP: 4/10");
});

test("the field is a 16 x 7 window with the sprite on it", () => {
  const rows = fieldRows(fresh());
  assert.equal(rows.length, VIEW.height);
  for (const row of rows) {
    const glyphs = row.match(/<a?:[^>]+>|\p{Extended_Pictographic}/gu) ?? [];
    assert.equal(glyphs.length, VIEW.width, `row has ${glyphs.length} tiles`);
  }
  const spriteCells = rows.join("").split(FALLBACK.sprite).length - 1;
  assert.equal(spriteCells, 1, "exactly one sprite");
});

section("pad");
test("the pad is the gif's 4 x 4 diamond", () => {
  const rows = json(renderPanel(fresh())).components;
  assert.deepEqual(
    rows.map((row) => row.length),
    [4, 4, 4, 2],
  );
  const labels = rows.map((row) => row.map((button) => button.label));
  assert.deepEqual(labels, [
    ["7", "\u200B", "\u200B", "\u200B"],
    ["6", "\u200B", "1", "\u200B"],
    ["5", "4", "2", "3"],
    ["-1", "Hamzalopode#7830"],
  ]);
  assert.equal(rows[3][1].disabled, true, "the name plate is not a button you can press");
  assert.equal(rows[0][0].style, 2, "everything is a grey secondary button");

  // Discord rejects the whole message on a duplicate custom_id (50035).
  const ids = rows.flat().map((button) => button.custom_id);
  assert.equal(new Set(ids).size, ids.length, "duplicate custom ids");
  assert.deepEqual(PAD_IDS.slice().sort(), ids.slice().sort(), "PAD_IDS and the pad disagree");
  for (const row of rows) assert.ok(row.length <= 5, "at most five buttons in a row");
});

test("every pad id is handled", () => {
  const game = fresh();
  for (const id of PAD_IDS) {
    const result = applyButton(game, id);
    assert.equal(typeof result.moved, "boolean", `${id} returned nothing`);
  }
});

section("movement");
test("only 1, 2, 3 and 4 move the player", () => {
  // 1 up, 2 down, 3 right, 4 left.
  const expected = {
    demo_move_1: [0, -1],
    demo_move_2: [0, 1],
    demo_move_3: [1, 0],
    demo_move_4: [-1, 0],
  };
  for (const [id, [dx, dy]] of Object.entries(expected)) {
    const game = clearField(fresh());
    applyButton(game, id);
    assert.deepEqual([game.x - SPAWN.x, game.y - SPAWN.y], [dx, dy], `${id} walked the wrong way`);
  }

  // The rest of the pad answers a press with nothing at all.
  for (const id of ["demo_move_5", "demo_move_6", "demo_move_7", "demo_none_a", "demo_none_b", "demo_none_c", "demo_none_d", "demo_none_e"]) {
    const game = clearField(fresh());
    const before = { x: game.x, y: game.y, steps: game.steps, hp: game.hp };
    const result = applyButton(game, id);
    assert.deepEqual([game.x, game.y], [before.x, before.y], `${id} moved the player`);
    assert.equal(game.steps, before.steps, `${id} counted as a step`);
    assert.equal(game.history.length, 0, `${id} became undoable`);
    assert.equal(result.moved, false, `${id} reported a move`);
    assert.equal(result.blocked, false, `${id} reported a block`);
  }
});

test("an old number-pad id does nothing instead of throwing", () => {
  const game = clearField(fresh());
  const result = applyButton(game, "demo_move_north");
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);
  assert.equal(result.moved, false);
  applyButton(game, "demo_move_8");
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);
});

test("-1 steps back one move", () => {
  // The demo always opens on the spawn tile, so walk back to it.
  const game = clearField(fresh());
  move(game, "3");
  move(game, "4");
  undo(game);
  assert.deepEqual([game.x, game.y], [SPAWN.x + 1, SPAWN.y]);
  undo(game);
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);
  const further = applyButton(game, "demo_undo");
  assert.equal(further.moved, false, "nothing left to undo");
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);
});

test("the field edges block instead of wrapping", () => {
  const game = clearField(fresh());
  game.x = 0;
  game.y = 0;
  assert.equal(move(game, "1").blocked, true, "1 is up: blocked at the top edge");
  assert.equal(move(game, "4").blocked, true, "4 is left: blocked at the left edge");
  assert.deepEqual([game.x, game.y], [0, 0]);

  game.x = WORLD.width - 1;
  game.y = WORLD.height - 1;
  assert.equal(move(game, "3").blocked, true, "3 is right: blocked at the right edge");
  assert.equal(move(game, "2").blocked, true, "2 is down: blocked at the bottom edge");
  assert.deepEqual([game.x, game.y], [WORLD.width - 1, WORLD.height - 1]);

  // A step that is only half off the field is still blocked: no wrapping.
  game.x = 0;
  game.y = 5;
  assert.equal(move(game, "3").moved, true, "a legal step must still work");
});

test("the window slides only when the player reaches its edge", () => {
  const game = clearField(fresh());
  assert.deepEqual(camera(game), { x: SPAWN.x - 8, y: SPAWN.y - 3 });

  // Nine steps east: the player ends on the window's last column and the
  // window moves with them.
  for (let step = 0; step < 9; step += 1) applyButton(game, "demo_move_3");
  assert.equal(game.x, SPAWN.x + 9);
  assert.equal(camera(game).x, game.x - VIEW.width + 1);

  // Walking back west (4) leaves the window parked — it does not recentre on
  // the player until they reach its left edge.
  const parked = camera(game).x;
  for (let step = 0; step < 9; step += 1) applyButton(game, "demo_move_4");
  assert.equal(game.x, SPAWN.x);
  assert.equal(camera(game).x, parked, "the window should not recentre");

  // And it never leaves the world.
  const corner = fresh();
  corner.x = 0;
  corner.y = 0;
  corner.camera = { x: 0, y: 0 };
  assert.deepEqual(camera(corner), { x: 0, y: 0 });
});

test("the sprite moves on the field, the field scrolls", () => {
  const game = clearField(fresh());
  const before = fieldRows(game);
  applyButton(game, "demo_move_3");
  const after = fieldRows(game);
  assert.notDeepEqual(before, after, "the screen did not change");
});

section("world");
test("the field is grown from a seed and is stable", () => {
  const a = generateWorld(7);
  const b = generateWorld(7);
  assert.deepEqual(a.terrain, b.terrain, "the same seed must grow the same field");
  assert.deepEqual([...a.monsters.keys()], [...b.monsters.keys()]);

  const tiles = new Set(a.terrain.flat());
  assert.ok(tiles.has(TILE.grass));
  assert.ok(tiles.has(TILE.tree), "no trees");
  assert.ok(tiles.has(TILE.rock), "no rocks");
  assert.ok(a.monsters.size > 3, `only ${a.monsters.size} monsters`);

  const other = generateWorld(8);
  assert.notDeepEqual(a.terrain, other.terrain, "a different seed must differ");
});

test("the spawn square and its ring are always walkable", () => {
  for (const seed of [1, 2, 3, 42, 20210826]) {
    const game = createGame({ userId: "u", name: "n", seed });
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        assert.equal(
          tileAt(game, SPAWN.x + dx, SPAWN.y + dy),
          TILE.grass,
          `seed ${seed}: spawn ring is blocked at ${dx},${dy}`,
        );
        assert.equal(monsterAt(game, SPAWN.x + dx, SPAWN.y + dy), null);
      }
    }
  }
});

section("combat");
test("trees and boulders stop you", () => {
  const game = clearField(fresh());
  game.terrain[game.y][game.x + 1] = TILE.tree;

  const result = move(game, "3");
  assert.equal(result.blocked, true);
  assert.equal(result.moved, false);
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);

  game.terrain[game.y][game.x + 1] = TILE.rock;
  assert.equal(move(game, "3").blocked, true);
});

test("bumping a monster hits it, and it hits back", () => {
  const game = clearField(fresh());
  const target = { x: game.x + 1, y: game.y };
  game.monsters.set(`${target.x},${target.y}`, { hp: MONSTER.hp });

  const first = move(game, "3");
  assert.equal(first.attacked, true);
  assert.equal(first.moved, false, "attacking must not walk into the square");
  assert.equal(monsterAt(game, target.x, target.y).hp, MONSTER.hp - 1);
  assert.equal(game.hp, game.maxHp - MONSTER.damage);
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);

  const second = move(game, "3");
  assert.equal(second.killed, true);
  assert.equal(monsterAt(game, target.x, target.y), null, "the monster should be gone");
  assert.equal(game.hp, game.maxHp - 2 * MONSTER.damage);

  // The square it stood on is walkable now.
  const third = move(game, "3");
  assert.equal(third.moved, true);
  assert.equal(game.x, target.x);
});

test("losing all HP sends you back to the spawn, healed", () => {
  const game = clearField(fresh());
  game.x = 3;
  game.y = 3;
  game.camera = { x: 0, y: 0 };
  game.history.push({ x: 2, y: 3 });
  game.hp = MONSTER.damage;
  game.monsters.set("4,3", { hp: MONSTER.hp });

  const result = move(game, "3");
  assert.equal(result.attacked, true);
  assert.equal(result.died, true);
  assert.deepEqual([game.x, game.y], [SPAWN.x, SPAWN.y]);
  assert.equal(game.hp, game.maxHp);
  assert.equal(game.history.length, 0, "undo history should be cleared");
  assert.deepEqual(camera(game), {
    x: SPAWN.x - 8,
    y: SPAWN.y - 3,
  });
});

test("walking rests you one point every twelve steps", () => {
  const game = clearField(fresh());
  game.hp = 4;
  game.steps = 0;

  let healed = 0;
  for (let step = 0; step < 24; step += 1) {
    // Walk a lap so the camera never matters.
    const result = move(game, step % 2 === 0 ? "3" : "4");
    if (result.healed) healed += 1;
  }

  assert.equal(healed, 2, `healed ${healed} times in 24 steps`);
  assert.equal(game.hp, 6);

  game.hp = game.maxHp;
  const result = move(game, "3");
  assert.equal(result.healed, false, "a full player cannot heal past the cap");
});

test("undo moves you back but does not heal or revive", () => {
  const game = clearField(fresh());
  game.monsters.set(`${game.x + 1},${game.y}`, { hp: MONSTER.hp });
  move(game, "3"); // fight, take a hit
  const hpAfterFight = game.hp;

  move(game, "4"); // step south, away
  undo(game); // back east

  assert.equal(game.hp, hpAfterFight, "undo healed the player");
  assert.equal(monsterAt(game, game.x + 1, game.y).hp, MONSTER.hp - 1, "undo revived the monster");
});

test("the field shows scenery and monsters", () => {
  const game = clearField(fresh());
  game.terrain[game.y - 1][game.x] = TILE.tree;
  game.terrain[game.y][game.x - 1] = TILE.rock;
  game.monsters.set(`${game.x + 1},${game.y}`, { hp: MONSTER.hp });

  const rows = fieldRows(game, { grass: "g", grassDark: "d", tree: "t", rock: "r", monster: "m", sprite: "p" });
  const flat = rows.join("");
  assert.ok(flat.includes("t"), "no tree drawn");
  assert.ok(flat.includes("r"), "no rock drawn");
  assert.ok(flat.includes("m"), "no monster drawn");
  assert.ok(flat.includes("p"), "no sprite drawn");
});

section("dialogue");
test("the dialogue sits inside the field embed, under x and y", () => {
  const game = clearField(fresh());
  const lines = () => fieldEmbed(game).toJSON().description.split("\n");

  // The map, then the coordinate line, then the quotes — in that order.
  assert.equal(lines().length, VIEW.height + 1 + 1);
  assert.equal(lines()[VIEW.height], coordinateLine(game));
  assert.equal(lines()[VIEW.height + 1], Q("You wake up on the field."));
  assert.equal(fieldEmbed(game).toJSON().fields, undefined);
  assert.equal(fieldEmbed(game).toJSON().footer, undefined);

  game.terrain[game.y][game.x + 1] = TILE.tree;
  applyButton(game, "demo_move_3");
  assert.deepEqual(logLines(game), [
    Q("You wake up on the field."),
    Q("You cannot walk there !"),
  ]);
  for (const line of logLines(game)) assert.ok(line.startsWith("\u200B>"), `not a caret line: ${line}`);

  game.x = 23;
  applyButton(game, "demo_move_3");
  assert.equal(logLines(game).at(-1), Q("You cannot walk there !"));
});

test("the dialogue follows a fight, a rest, a death and an undo", () => {
  const game = clearField(fresh());
  const last = () => logLines(game).at(-1);

  game.monsters.set(`${game.x + 1},${game.y}`, { hp: MONSTER.hp });
  applyButton(game, "demo_move_3");
  assert.equal(last(), Q(`You lost ${MONSTER.damage} HP !`), "a bite is announced");

  applyButton(game, "demo_move_3");
  assert.deepEqual(logLines(game).slice(-2), [
    Q("You slew a gnoll !"),
    Q(`You lost ${MONSTER.damage} HP !`),
  ]);

  game.hp = 5;
  game.steps = 0;
  for (let i = 0; i < 12; i += 1) applyButton(game, i % 2 === 0 ? "demo_move_3" : "demo_move_4");
  assert.equal(last(), Q("You rested 1 HP !"));

  game.history = [];
  applyButton(game, "demo_undo");
  assert.equal(last(), Q("Nothing to undo."));

  game.hp = 1;
  game.monsters.set(`${game.x + 1},${game.y}`, { hp: MONSTER.hp });
  applyButton(game, "demo_move_3");
  assert.deepEqual(logLines(game).slice(-2), [
    Q(`You lost ${MONSTER.damage} HP !`),
    Q("You fell ! Back at the start."),
  ]);
});

test("the dialogue shows only the newest lines, oldest first", () => {
  const game = clearField(fresh());
  for (let i = 0; i < 12; i += 1) log(game, `line ${i}`);

  const shown = logLines(game);
  assert.equal(shown.length, LOG_LINES);
  assert.equal(shown[0], Q(`line ${12 - LOG_LINES}`), "the oldest visible line");
  assert.equal(shown.at(-1), Q("line 11"), "the newest is last");
  assert.ok(game.log.length > LOG_LINES, "the history is longer than the view");
  assert.ok(game.log.length <= 40, "the history is bounded");

  const lines = fieldEmbed(game).toJSON().description.split("\n");
  assert.equal(lines.length, VIEW.height + 1 + LOG_LINES, "the map never shrinks");
});

test("the text fades first, the > stays, then the > goes", () => {
  const game = clearField(fresh());
  const now = 5_000_000;
  game.log = [];

  // Ages are written in terms of the timings, so retuning them keeps this true.
  log(game, "ancient", now - LOG_TTL_MS - LOG_GUTTER_MS - 1);
  log(game, "old", now - LOG_TTL_MS + 100);
  log(game, "fresh", now);

  // The long-gone line is out of the box; the other two still have their text.
  assert.deepEqual(visibleLog(game, now), ["old", "fresh"]);

  // 100 ms later the older text goes — its marker is left standing.
  assert.deepEqual(visibleLog(game, now + 100), ["", "fresh"]);
  assert.deepEqual(logLines(game, now + 100), [Q(""), Q("fresh")]);

  // The marker lingers a further LOG_GUTTER_MS, then that line goes too.
  assert.deepEqual(visibleLog(game, now + 100 + LOG_GUTTER_MS - 5), ["", "fresh"]);
  assert.deepEqual(
    visibleLog(game, now + 100 + LOG_GUTTER_MS + 5),
    ["fresh"],
    "the caret line left, the rest are untouched",
  );

  // And eventually nothing is scheduled at all.
  assert.deepEqual(visibleLog(game, now + LOG_TTL_MS + LOG_GUTTER_MS + 5), []);
  assert.equal(nextLogExpiry(game, now + LOG_TTL_MS + LOG_GUTTER_MS + 5), null);
});

test("the next change is whichever comes first: a fade or a marker leaving", () => {
  const game = clearField(fresh());
  const now = 9_000_000;
  game.log = [];
  log(game, "text still up", now - LOG_TTL_MS + 500);
  log(game, "just a caret", now - LOG_TTL_MS - (LOG_GUTTER_MS - 200));

  assert.equal(nextLogExpiry(game, now), 200, "the caret line leaves first");
  assert.deepEqual(visibleLog(game, now), ["text still up", ""]);

  assert.equal(nextLogExpiry(game, now + 200), 300, "then the text fades");
});

test("the panel redraws itself when a line is due to leave", async () => {
  resetGames();
  const game = gameFor({ userId: "p9", name: "Late#0001" });
  game.panelId = "msg-1";
  game.channelId = "chan-1";
  game.log = [{ text: "about to go", at: Date.now() - LOG_TTL_MS + 60 }];

  const redraws = [];
  const timer = scheduleLogRefresh(null, game, {
    redraw: async () => redraws.push(logLines(game)),
  });
  assert.ok(timer, "a refresh should be armed");
  assert.equal(game.refreshTimer, timer);

  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(redraws.length, 1, "the panel should have redrawn once");
  assert.deepEqual(redraws[0], [Q("")], "the text is gone, the marker is still there");
});

test("nothing is scheduled when there is nothing to fade", () => {
  resetGames();
  const game = gameFor({ userId: "p10", name: "Quiet#0001" });

  assert.equal(scheduleLogRefresh(null, game), null, "no panel yet");

  game.panelId = "msg-2";
  game.channelId = "chan-2";
  game.log = [];
  assert.equal(scheduleLogRefresh(null, game), null, "nothing on screen");

  game.log = [{ text: "old news", at: Date.now() - LOG_TTL_MS - LOG_GUTTER_MS - 1 }];
  assert.equal(scheduleLogRefresh(null, game), null, "everything already expired");
  assert.equal(game.refreshTimer, null);
});

test("a game with no history keeps the coordinates", () => {
  const game = clearField(fresh());
  game.log = [];
  assert.deepEqual(logLines(game), []);

  const lines = fieldEmbed(game).toJSON().description.split("\n");
  assert.equal(lines.length, VIEW.height + 1);
  assert.equal(lines.at(-1), coordinateLine(game));
});

test("the panel id is the message id, not the interaction id", async () => {
  // This is what a slash command really gives you: reply() resolves to an
  // InteractionResponse whose .id is the interaction's, so the panel id has to
  // come from fetchReply() instead. Using the wrong one refused every press.
  const interaction = {
    user: { id: "p1", tag: "Hamzalopode#7830" },
    client: null,
    reply: async () => ({ id: "100000000000000001", edit() {}, interaction: null }),
    fetchReply: async () => ({ id: "200000000000000002" }),
  };

  resetGames();
  const replied = await interaction.reply();
  assert.equal((await panelMessage(interaction, replied))?.id, "200000000000000002");
  assert.equal(await panelMessage({}, { id: "x" }), null, "no message, no id — guard stays off");

  await openPanel(interaction, interaction);
  const game = gameFor({ userId: "p1", name: "Hamzalopode#7830" });
  assert.equal(game.panelId, "200000000000000002", "the message id is recorded");
  assert.notEqual(game.panelId, "100000000000000001", "the interaction id is not the panel");
  assert.equal(isStalePanel(game, "200000000000000002"), false, "pressing the panel you just opened works");
});

test("an old panel cannot move the live game", async () => {
  resetGames();
  const player = {
    user: { id: "p2", tag: "Hamzalopode#7830" },
    client: null,
    reply: async () => ({ id: "300000000000000003", edit() {}, interaction: null }),
    fetchReply: async () => ({ id: "400000000000000004" }),
  };

  await openPanel(player, player);

  await openPanel(player, player);
  const game = gameFor({ userId: "p2", name: "Hamzalopode#7830" });
  assert.equal(isStalePanel(game, "400000000000000004"), false, "the live panel must still work");
  assert.equal(isStalePanel(game, "500000000000000005"), true, "an older message must be refused");
  assert.equal(isStalePanel(game, undefined), false, "no message id, no refusal");
  assert.equal(isStalePanel({}, "500000000000000005"), false, "a game that never opened a panel");
});

test("the panel knows whose field it is", () => {
  const game = fresh();
  const message = json(renderPanel(game));
  assert.equal(panelOwner(message), game.name);

  // The same thing as discord.js hands it over (a Collection of buttons).
  const djs = { components: [{}, {}, {}, { components: [{ customId: "demo_undo" }, { data: { custom_id: "demo_tag", label: "Nobody#0000" } }] }] };
  assert.equal(panelOwner(djs), "Nobody#0000");

  assert.equal(panelOwner(undefined), null, "a message with no components");
  assert.equal(panelOwner({ components: [] }), null, "a message with no rows");
});

section("registration");
test("registering /demo copes with whatever the client gives us", async () => {
  const quiet = { warn() {}, log() {}, error() {} };
  const command = DEMO_COMMAND;
  assert.equal(command.name, "demo");
  assert.equal(command.options[0].name, "reset");

  // 1. The happy path: the guild manager exists.
  const guildCalls = [];
  const withGuild = {
    guilds: { cache: new Map([["g1", { id: "g1", name: "Test Server", commands: { create: async (c) => guildCalls.push(c) } }]]) },
  };
  const one = await registerDemoCommand(withGuild, { guildId: "g1", log: quiet });
  assert.deepEqual(one, { ok: true, where: "guild Test Server", how: "manager" });
  assert.equal(guildCalls[0], command, "the guild got the command");

  // 2. No GUILD_ID: the application manager.
  const appCalls = [];
  const appClient = { guilds: { cache: new Map() }, application: { commands: { create: async (c) => appCalls.push(c) } } };
  const two = await registerDemoCommand(appClient, { guildId: "", log: quiet });
  assert.deepEqual(two, { ok: true, where: "global", how: "manager" });
  assert.equal(appCalls.length, 1);

  // 3. The manager is missing or the wrong shape (`create is not a function`):
  //    go through the REST client instead of crashing.
  const posts = [];
  const restClient = {
    guilds: { cache: new Map() },
    application: { id: "999", commands: {} },
    user: { id: "999", tag: "demo#0001" },
    rest: { post: async (route, body) => posts.push({ route, body }) },
  };
  const three = await registerDemoCommand(restClient, { guildId: "", log: quiet });
  assert.deepEqual(three, { ok: true, where: "global", how: "rest" });
  assert.equal(posts[0].route, "/applications/999/commands");
  assert.equal(posts[0].body.body, command);

  // 4. A guild id that the bot is not in falls back to global, with a warning.
  const warnings = [];
  const missing = await registerDemoCommand(appClient, { guildId: "nope", log: { ...quiet, warn: (m) => warnings.push(m) } });
  assert.equal(missing.where, "global");
  assert.equal(warnings.length, 1, "the user is told why it is global");

  // 5. Nothing usable: an explanation, not a TypeError.
  const nothing = await registerDemoCommand({ guilds: { cache: new Map() } }, { guildId: "", log: quiet });
  assert.equal(nothing.ok, false);
  assert.match(nothing.reason, /no command manager and no REST client/);

  // 6. An API error is reported, not thrown.
  const broken = {
    guilds: { cache: new Map() },
    application: { commands: { create: async () => { throw new Error("Missing Access"); } } },
  };
  const six = await registerDemoCommand(broken, { guildId: "", log: quiet });
  assert.equal(six.ok, false);
  assert.match(six.reason, /Missing Access/);
});

section("startup");
test("a half-updated checkout is caught before Discord is involved", () => {
  const healthy = checkPanel({ createGame: createGame, renderPanel });
  assert.deepEqual(healthy, { ok: true }, "the real modules draw a panel");

  const broken = checkPanel({
    createGame: () => ({}),
    renderPanel: () => {
      throw new ReferenceError("LOG_GUTTER_MS is not defined");
    },
  });
  assert.equal(broken.ok, false);
  assert.match(broken.reason, /LOG_GUTTER_MS is not defined/);

  const noButtons = checkPanel({
    createGame: () => ({}),
    renderPanel: () => ({ embeds: renderPanel(fresh()).embeds, components: [] }),
  });
  assert.equal(noButtons.ok, false);
  assert.match(noButtons.reason, /no buttons/);

  const missingField = checkPanel({
    createGame: () => ({}),
    renderPanel: () => ({ embeds: [renderPanel(fresh()).embeds[0]], components: [] }),
  });
  assert.equal(missingField.ok, false);
  assert.match(missingField.reason, /expected 2/);
});

section("state");
test("each player gets their own game", () => {
  resetGames();
  const a = gameFor({ userId: "a", name: "A#0001" });
  const b = gameFor({ userId: "b", name: "B#0002" });
  move(a, "3");

  assert.notEqual(a.x, b.x);
  assert.equal(gameFor({ userId: "a", name: "A#0001" }), a, "same game on re-open");
});

test("idle games are pruned", () => {
  resetGames();
  const game = gameFor({ userId: "old", name: "Old#0001" });
  game.lastSeen = Date.now() - IDLE_MS - 1;
  assert.equal(pruneGames(), 1);
  assert.equal(gameFor({ userId: "old", name: "Old#0001" }).x, SPAWN.x);
});

await run();

const failed = results.filter(([ok]) => !ok).length;
console.log("\n---------------------------------------------");
if (failed > 0) {
  console.error(`❌ ${failed}/${results.length} demo checks failed`);
  process.exit(1);
}
console.log(`✅ ${results.length} demo checks passed`);
