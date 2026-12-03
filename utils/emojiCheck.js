import { EMOJI_MAP, PLAYER_EMOJI_BY_CLASS } from "../config/mapConfig.js";
import {
  clientCanUseEmoji,
  EMOJI_GROUPS,
  SLOT_EMOJI_IDS,
  pendingEmojis,
  pendingSlotEmojis,
} from "../config/emojiIds.js";
import { MONSTER_TEMPLATES } from "../monsterManager.js";
import items from "../config/items.js";

/**
 * The map is made of custom emojis, so a single wrong or un-uploaded ID
 * silently breaks the screen: Discord prints the raw `<:grass:123…>` markup
 * into the grid, which pushes every following tile out of alignment.
 *
 * This check runs once at startup and reports exactly which tiles are
 * unhealthy, instead of leaving you to spot it in-game.
 */

const EMOJI_MARKUP = /^<(a?):([A-Za-z0-9_]+):(\d+)>$/;

/**
 * @typedef {Object} EmojiProblem
 * @property {string} key      Tile key (e.g. "G") or "Player.Warrior".
 * @property {string} name     Emoji name from the markup, if parseable.
 * @property {"malformed"|"missing"} reason
 */

/**
 * @param {string} value
 * @returns {{animated: boolean, name: string, id: string}|null}
 */
export function parseCustomEmoji(value) {
  const match = EMOJI_MARKUP.exec(String(value ?? "").trim());
  if (!match) return null;
  return { animated: match[1] === "a", name: match[2], id: match[3] };
}

/**
 * Validates every configured emoji against the emojis the bot can actually
 * use (i.e. the ones in its guilds).
 *
 * @param {import("discord.js").Client} client
 * @returns {{problems: EmojiProblem[], ok: number, total: number, uncoveredMonsters: string[]}}
 */
export function checkConfiguredEmojis(client) {
  /** @type {EmojiProblem[]} */
  const problems = [];
  let ok = 0;
  let total = 0;

  const entries = [
    ...Object.entries(EMOJI_MAP).map(([key, value]) => [`tile ${key}`, value]),
    ...Object.entries(PLAYER_EMOJI_BY_CLASS ?? {})
      .filter(([, value]) => value)
      .map(([key, value]) => [`player ${key}`, value]),
    ...Object.entries(EMOJI_GROUPS).flatMap(([group, ids]) =>
      Object.entries(ids)
        .filter(([, id]) => id)
        .map(([key, id]) => [`${group} ${key}`, `<:${key}:${id}>`]),
    ),
  ];

  for (const [key, value] of entries) {
    // Plain unicode (e.g. the chest and boulder tiles until their art is
    // uploaded) is a deliberate fallback, not a broken emoji.
    if (!String(value).includes("<")) continue;

    total += 1;
    const parsed = parseCustomEmoji(value);

    if (!parsed) {
      problems.push({ key, name: String(value), reason: "malformed" });
      continue;
    }

    // Guild emoji or application emoji — both render; only "in neither" is a
    // problem. (Application emojis are what `/emojis upload` creates first,
    // and they never appear in `client.emojis.cache`.)
    if (clientCanUseEmoji(client, parsed.id)) ok += 1;
    else problems.push({ key, name: parsed.name, reason: "missing" });
  }

  // Monsters that have no emoji at all fall back to a wall tile, which is
  // easy to mistake for a design choice rather than missing art.
  const uncoveredMonsters = Object.keys(MONSTER_TEMPLATES).filter(
    (type) => !EMOJI_MAP[type],
  );

  // Items added to config/items.js without a matching `slot_<itemId>` entry
  // have no framed art and fall back to a unicode glyph.
  const uncoveredItems = Object.keys(items).filter(
    (itemId) => !Object.hasOwn(SLOT_EMOJI_IDS, `slot_${itemId}`),
  );

  return { problems, ok, total, uncoveredMonsters, uncoveredItems };
}

/**
 * Loads the application emoji list if this discord.js and this bot can. The
 * cache starts empty, and an empty cache cannot tell "not uploaded" from
 * "not loaded yet".
 *
 * @param {import("discord.js").Client} client
 */
export async function loadApplicationEmojis(client) {
  const manager = client?.application?.emojis;
  if (!manager || typeof manager.fetch !== "function") return 0;
  try {
    const collection = await manager.fetch();
    return collection?.size ?? manager.cache?.size ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Logs a readable report. Never throws: a bad emoji must not stop the bot.
 * @param {import("discord.js").Client} client
 */
export async function reportEmojiHealth(client) {
  try {
    const applicationEmojis = await loadApplicationEmojis(client);
    const { problems, ok, total, uncoveredMonsters, uncoveredItems } =
      checkConfiguredEmojis(client);

    if (problems.length === 0) {
      console.log(
        `✅ Emoji check: ${ok}/${total} map emojis available` +
          (applicationEmojis > 0 ? ` (${applicationEmojis} application emoji loaded)` : ""),
      );
    } else {
      console.warn(
        `⚠️  Emoji check: ${problems.length}/${total} map emojis unusable — ` +
          "these tiles will render as raw text or a wall:",
      );
      for (const problem of problems) {
        const why =
          problem.reason === "malformed"
            ? "not a <:name:id> custom emoji"
            : "not uploaded (neither an application emoji nor one the bot can see)";
        console.warn(`   • ${problem.key} → ${problem.name} (${why})`);
      }
    }

    const pendingUi = pendingEmojis("ui");
    if (pendingUi.length > 0) {
      console.warn(
        `⚠️  Talent screen emojis not configured yet: ${pendingUi.length} ` +
          `(${pendingUi.join(", ")}).`,
      );
    }

    const pendingBag = pendingSlotEmojis();
    if (pendingBag.length > 0) {
      console.warn(
        `⚠️  Bag emojis not configured yet: ${pendingBag.length}/${
          Object.keys(SLOT_EMOJI_IDS).length
        } (${pendingBag.join(", ")}). ` +
          "Upload docs/emojis/*.png and paste the IDs in config/emojiIds.js — " +
          "until then the bag uses unicode fallbacks.",
      );
    }

    if (uncoveredItems.length > 0) {
      console.warn(
        `⚠️  Items without a bag emoji: ${uncoveredItems.join(", ")} ` +
          "(add a slot_<itemId> entry to EMOJI_MAP)",
      );
    }

    if (uncoveredMonsters.length > 0) {
      console.warn(
        `⚠️  No map emoji for monsters: ${uncoveredMonsters.join(", ")} ` +
          "(they render as walls — add them to EMOJI_MAP)",
      );
    }
  } catch (error) {
    console.warn("Emoji check failed:", error.message);
  }
}
