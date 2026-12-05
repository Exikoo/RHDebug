/**
 * The demo: a from-scratch rebuild of the very first Legends of Discord
 * prototype screen — a name panel with HP/Mana bars, a green field with a
 * walking sprite, a coordinate line and the original 4x4 number pad.
 *
 * Everything here is plain in-memory data. No database, no profiles, no
 * map documents: one small object per player, thrown away on restart.
 */
import { clientCanUseEmoji, emojiId } from "../config/emojiIds.js";

/** Visible field, in tiles. Sixteen emojis fit an embed line comfortably. */
export const VIEW = { width: 16, height: 7 };

/** The field is bigger than the window, so the camera has to scroll. */
export const WORLD = { width: 24, height: 14 };

/** Where a new player starts — the same spot the gif opens on. */
export const SPAWN = { x: 8, y: 7 };

/** Starting vitals, exactly as printed in the gif. */
export const VITALS = { maxHp: 10, maxMana: 6 };

/**
 * The pad, exactly as the gif draws it — a 4 x 4 grid where the digits sit in
 * a diamond and the empty cells belong to the layout:
 *
 * ```text
 *  7  .  .  .
 *  6  .  1  .
 *  5  4  2  3
 * -1  <name>
 * ```
 *
 * Of the digits only `1`-`4` are wired up, and they are plain compass moves:
 * `1` up, `2` down, `3` right, `4` left. `5`, `6`, `7` and the three empty
 * cells are inert on purpose until they get their own job; `-1` steps back.
 */
export const DIRECTIONS = {
  1: { dx: 0, dy: -1 },
  2: { dx: 0, dy: 1 },
  3: { dx: 1, dy: 0 },
  4: { dx: -1, dy: 0 },
};

/** Digits drawn on the pad with nothing behind them yet. */
export const INERT_DIGITS = ["5", "6", "7"];

/** Terrain. Anything that is not grass stops you. */
export const TILE = { grass: "grass", tree: "tree", rock: "rock" };

/** A monster takes this many hits and bites for this much per bump. */
export const MONSTER = { hp: 2, damage: 1 };

/** Every this many steps you catch your breath and heal a point. */
export const REGEN_STEPS = 12;

/** How many lines the dialogue box shows (it keeps a longer history). */
export const LOG_LINES = 4;

/** How long the text of a line stays on screen before it fades. */
export const LOG_TTL_MS = 3_000;

/**
 * How long the empty `>` marker is left standing after the text has gone.
 * `0` removes the whole line the moment its text fades.
 */
export const LOG_GUTTER_MS = 1_500;

/** Unicode stand-ins used until the emojis are uploaded (or missing in a guild). */
export const FALLBACK = {
  grass: "🟩",
  tree: "🌲",
  rock: "🪨",
  monster: "👹",
  sprite: "🧍",
  hpFull: "🟥",
  hpEmpty: "⬛",
  manaFull: "🟦",
  manaEmpty: "⬛",
};

/**
 * `<:name:id>` when the emoji is configured *and* the client can use it — a
 * guild emoji or an application emoji, both count — the unicode stand-in
 * otherwise. A client with no cache (tests, startup) trusts the
 * configuration.
 *
 * @param {string} name
 * @param {string} fallback
 * @param {import("discord.js").Client|null} [client]
 */
export function glyph(name, fallback, client = null) {
  const id = emojiId(name);
  if (!id) return fallback;
  if (!clientCanUseEmoji(client, id)) return fallback;

  return `<:${name}:${id}>`;
}

/**
 * The field's tiles, all built from the tileset art in `tileset/` (see
 * scripts/build-demo-emojis.mjs): two grass variants for the speckle and
 * the walking sprite.
 *
 * @param {import("discord.js").Client|null} [client]
 */
export function fieldGlyphs(client = null) {
  return {
    grass: glyph("demo_grass_1", FALLBACK.grass, client),
    grassDark: glyph("demo_grass_2", FALLBACK.grass, client),
    tree: glyph("demo_tree", FALLBACK.tree, client),
    rock: glyph("tile_rock", FALLBACK.rock, client),
    monster: glyph("demo_monster", FALLBACK.monster, client),
    sprite: glyph("demo_player", FALLBACK.sprite, client),
  };
}

/**
 * Which grass tile a square uses. A 2D hash rather than `x + y`: it scatters
 * the dark tiles instead of drawing diagonal stripes, and it is
 * deterministic, so the same field looks the same on every render.
 * Roughly one dark tile in seven.
 *
 * @param {number} x
 * @param {number} y
 */
export function grassAt(x, y) {
  const noise = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return noise - Math.floor(noise) < 0.14 ? "grassDark" : "grass";
}

/**
 * Small deterministic PRNG (mulberry32): the same seed always grows the same
 * field, so a player's world is stable between renders and a test can ask
 * for an exact layout.
 * @param {number} seed
 * @returns {() => number}
 */
export function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True for the spawn square and its eight neighbours: always left clear. */
function nearSpawn(x, y) {
  return Math.max(Math.abs(x - SPAWN.x), Math.abs(y - SPAWN.y)) <= 1;
}

/**
 * Grows a field: mostly grass, with trees, boulders and a few monsters.
 * The spawn square and its neighbours stay clear so you can never start
 * boxed in.
 *
 * @param {number} seed
 * @returns {{terrain: string[][], monsters: Map<string, {hp: number}>}}
 */
export function generateWorld(seed) {
  const random = makeRandom(seed);
  const terrain = [];
  const monsters = new Map();

  for (let y = 0; y < WORLD.height; y += 1) {
    const row = [];
    for (let x = 0; x < WORLD.width; x += 1) {
      if (nearSpawn(x, y)) {
        row.push(TILE.grass);
        continue;
      }

      // Scenery first, then monsters on whatever ground is left open.
      const scenery = random();
      let tile = TILE.grass;
      if (scenery < 0.07) tile = TILE.tree;
      else if (scenery < 0.1) tile = TILE.rock;

      row.push(tile);

      if (tile === TILE.grass && random() < 0.03) {
        monsters.set(`${x},${y}`, { hp: MONSTER.hp });
      }
    }
    terrain.push(row);
  }

  return { terrain, monsters };
}

/**
 * Adds a line to the dialogue box. Each line is stamped, because they leave
 * one at a time: the oldest expires first, a minute after it was written.
 *
 * The history is only kept long enough to be useful — this is all in memory
 * and nobody scrolls back further than a screenful.
 *
 * @param {object} game
 * @param {string} line
 * @param {number} [at]  when it was said (tests pass a fixed clock)
 */
export function log(game, line, at = Date.now()) {
  if (!Array.isArray(game.log)) game.log = [];
  game.log.push({ text: line, at });
  if (game.log.length > 40) game.log.splice(0, game.log.length - 40);
  return game.log;
}

/**
 * The lines still in the box, oldest first — at most `LOG_LINES` of them.
 *
 * Fading happens in two stages, so a line never vanishes all at once: after
 * `LOG_TTL_MS` its text clears and the `>` marker is left standing, and
 * `LOG_GUTTER_MS` later the empty marker goes too. An empty string means
 * "the marker is still there, the text is gone".
 *
 * @param {object} game
 * @param {number} [now]
 * @returns {string[]}
 */
export function visibleLog(game, now = Date.now()) {
  return (game.log ?? [])
    .filter((entry) => now - entry.at < LOG_TTL_MS + LOG_GUTTER_MS)
    .slice(-LOG_LINES)
    .map((entry) => (now - entry.at < LOG_TTL_MS ? entry.text : ""));
}

/**
 * Milliseconds until the next thing changes on screen — a text fading, or a
 * marker leaving — or null when nothing is due. That is how the panel knows
 * when to redraw itself, so the dialogue empties without anybody pressing a
 * button.
 *
 * @param {object} game
 * @param {number} [now]
 * @returns {number|null}
 */
export function nextLogExpiry(game, now = Date.now()) {
  const due = [];

  for (const entry of (game.log ?? []).slice(-LOG_LINES)) {
    const age = now - entry.at;
    if (age < LOG_TTL_MS) due.push(LOG_TTL_MS - age);
    else if (age < LOG_TTL_MS + LOG_GUTTER_MS) due.push(LOG_TTL_MS + LOG_GUTTER_MS - age);
  }

  return due.length > 0 ? Math.min(...due) : null;
}

/** A brand new game for one user. */
export function createGame({ userId, name, seed = 20210826 }) {
  const { terrain, monsters } = generateWorld(seed);

  return {
    userId,
    name,
    seed,
    terrain,
    monsters,
    // The window slides only when the player reaches its edge, so walking
    // is always visible on screen.
    camera: {
      x: Math.min(
        Math.max(0, SPAWN.x - Math.floor(VIEW.width / 2)),
        WORLD.width - VIEW.width,
      ),
      y: Math.min(
        Math.max(0, SPAWN.y - Math.floor(VIEW.height / 2)),
        WORLD.height - VIEW.height,
      ),
    },
    steps: 0,
    hp: VITALS.maxHp,
    maxHp: VITALS.maxHp,
    mana: VITALS.maxMana,
    maxMana: VITALS.maxMana,
    x: SPAWN.x,
    y: SPAWN.y,
    area: "",
    history: [],
    log: [{ text: "You wake up on the field.", at: Date.now() }],
    startedAt: Date.now(),
  };
}

/** Keeps a coordinate on the field. */
function clamp(value, max) {
  return Math.min(Math.max(0, value), max - 1);
}

/** What is standing on a square. */
export function tileAt(game, x, y) {
  if (x < 0 || y < 0 || x >= WORLD.width || y >= WORLD.height) return null;
  return game.terrain?.[y]?.[x] ?? TILE.grass;
}

/** The monster on a square, if any. */
export function monsterAt(game, x, y) {
  return game.monsters?.get(`${x},${y}`) ?? null;
}

/**
 * Walks one step in a compass direction, or fights whatever is standing
 * there. Bumping a monster is an attack: it loses a hit point and bites back
 * for `MONSTER.damage`. At 0 HP the player wakes up on the spawn square with
 * full health, exactly like the panel implies.
 *
 * @returns {{
 *   moved: boolean, blocked: boolean, attacked: boolean, killed: boolean,
 *   damage: number, died: boolean, healed: boolean
 * }}
 */
export function move(game, direction) {
  const step = DIRECTIONS[direction];
  const result = {
    moved: false,
    blocked: false,
    attacked: false,
    killed: false,
    damage: 0,
    died: false,
    healed: false,
  };
  if (!step) return result;

  const nextX = game.x + step.dx;
  const nextY = game.y + step.dy;
  const tile = tileAt(game, nextX, nextY);

  // Off the field or scenery: nothing happens.
  if (tile === null || tile !== TILE.grass) {
    result.blocked = true;
    log(game, "You cannot walk there !");
    return result;
  }

  const monster = monsterAt(game, nextX, nextY);
  if (monster) {
    result.attacked = true;
    monster.hp -= 1;

    if (monster.hp <= 0) {
      game.monsters.delete(`${nextX},${nextY}`);
      result.killed = true;
    }

    if (result.killed) log(game, "You slew a gnoll !");

    game.hp = Math.max(0, game.hp - MONSTER.damage);
    result.damage = MONSTER.damage;
    log(game, `You lost ${MONSTER.damage} HP !`);

    if (game.hp <= 0) {
      respawn(game);
      result.died = true;
      log(game, "You fell ! Back at the start.");
    }
    return result;
  }

  game.history.push({ x: game.x, y: game.y });
  if (game.history.length > 200) game.history.shift();
  game.x = nextX;
  game.y = nextY;
  follow(game);

  // Walking rests you: one point back every REGEN_STEPS steps.
  game.steps = (game.steps ?? 0) + 1;
  if (game.hp < game.maxHp && game.steps % REGEN_STEPS === 0) {
    game.hp += 1;
    result.healed = true;
    log(game, "You rested 1 HP !");
  }

  result.moved = true;
  return result;
}

/** Back to the spawn square, healed, looking at the middle of the field. */
export function respawn(game) {
  game.x = SPAWN.x;
  game.y = SPAWN.y;
  game.hp = game.maxHp;
  game.history = [];
  game.steps = 0;
  game.camera = {
    x: Math.min(
      Math.max(0, SPAWN.x - Math.floor(VIEW.width / 2)),
      WORLD.width - VIEW.width,
    ),
    y: Math.min(
      Math.max(0, SPAWN.y - Math.floor(VIEW.height / 2)),
      WORLD.height - VIEW.height,
    ),
  };
}

/**
 * The `-1` button: back to where you were. It only moves you — damage stays
 * taken, monsters stay dead.
 * @returns {{moved: boolean, undone: boolean, nothingToUndo: boolean}}
 */
export function undo(game) {
  const previous = game.history.pop();
  if (!previous) {
    log(game, "Nothing to undo.");
    return { moved: false, undone: false, nothingToUndo: true };
  }

  game.x = clamp(previous.x, WORLD.width);
  game.y = clamp(previous.y, WORLD.height);
  follow(game);
  log(game, "You step back.");
  return { moved: true, undone: true, nothingToUndo: false };
}

/** Slide the window just enough to keep the player inside it. */
function follow(game) {
  const camera = game.camera;

  if (game.x < camera.x) camera.x = game.x;
  if (game.x >= camera.x + VIEW.width) camera.x = game.x - VIEW.width + 1;
  if (game.y < camera.y) camera.y = game.y;
  if (game.y >= camera.y + VIEW.height) camera.y = game.y - VIEW.height + 1;

  camera.x = Math.min(Math.max(0, camera.x), WORLD.width - VIEW.width);
  camera.y = Math.min(Math.max(0, camera.y), WORLD.height - VIEW.height);
}

/**
 * The slice of the world currently on screen.
 * @returns {{x: number, y: number}}
 */
export function camera(game) {
  return { x: game.camera.x, y: game.camera.y };
}

/**
 * The visible field, one string per row.
 * @param {object} game
 * @param {{grass?: string, grassDark?: string, sprite?: string}} [glyphs]
 * @returns {string[]}
 */
export function fieldRows(game, glyphs = fieldGlyphs()) {
  const view = camera(game);

  const rows = [];
  for (let row = 0; row < VIEW.height; row += 1) {
    let line = "";
    for (let column = 0; column < VIEW.width; column += 1) {
      const x = view.x + column;
      const y = view.y + row;

      if (x === game.x && y === game.y) {
        line += glyphs.sprite ?? FALLBACK.sprite;
        continue;
      }
      if (monsterAt(game, x, y)) {
        line += glyphs.monster ?? FALLBACK.monster;
        continue;
      }

      const tile = tileAt(game, x, y);
      if (tile === TILE.tree) line += glyphs.tree ?? FALLBACK.tree;
      else if (tile === TILE.rock) line += glyphs.rock ?? FALLBACK.rock;
      else line += glyphs[grassAt(x, y)] ?? FALLBACK.grass;
    }
    rows.push(line);
  }
  return rows;
}
