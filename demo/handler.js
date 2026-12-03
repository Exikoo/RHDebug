/**
 * Button handling for the demo panel.
 *
 * `applyButton` is pure so the tests can drive the whole game without a
 * Discord client; `handleInteraction` is the thin adapter that one actually
 * uses.
 */
import { Message } from "discord.js";

import { renderPanel } from "./view.js";
import { gameFor, resetGame } from "./store.js";
import { DIRECTIONS, fieldGlyphs, move, nextLogExpiry, undo } from "./world.js";

const MOVE_PREFIX = "demo_move_";
const NOOP_PREFIX = "demo_none_";

/**
 * Ids from the short-lived number-pad layout: `demo_move_north` was the blank
 * cell above `4`, and `8`/`9` were added for it. Old messages must not throw,
 * so they resolve to a direction that is not wired up — i.e. nothing happens.
 */
const LEGACY_DIRECTIONS = { north: "8", "9": "8", "8": "8" };

/**
 * @param {object} game
 * @param {string} customId
 * @returns {object} the move/undo result, empty for the blank cells
 */
export function applyButton(game, customId) {
  if (customId.startsWith(MOVE_PREFIX)) {
    const key = customId.slice(MOVE_PREFIX.length);
    // A digit with no direction behind it (5-7, or 8 from an old panel) is a
    // deliberate no-op.
    return move(game, DIRECTIONS[key] ? key : (LEGACY_DIRECTIONS[key] ?? key));
  }
  if (customId === "demo_undo") {
    return undo(game);
  }
  // Blank cells and the name plate: nothing to do, and nothing to report.
  return { moved: false, blocked: false };
}



/**
 * True when the pressed panel is not the player's current one — an older
 * `/demo` message that would otherwise move the game behind the live panel's
 * back and leave the two disagreeing.
 *
 * @param {object} game
 * @param {string|undefined} messageId
 */
export function isStalePanel(game, messageId) {
  return Boolean(game.panelId && messageId && game.panelId !== messageId);
}

/**
 * Whose field this message is, read back from the pad's name plate — the only
 * place the panel carries a name. Works on both a raw API message payload and
 * a discord.js one, and answers null when the plate cannot be found.
 *
 * @param {object} [message]
 * @returns {string|null}
 */
export function panelOwner(message) {
  const rows = message?.components ?? [];
  const last = rows[rows.length - 1];
  const cells = Array.isArray(last) ? last : (last?.components ?? []);
  for (const cell of cells) {
    const customId = cell.customId ?? cell.data?.custom_id ?? cell.custom_id;
    if (customId === "demo_tag") return cell.label ?? cell.data?.label ?? null;
  }
  return null;
}

/**
 * Re-renders the live panel when the next line of dialogue is due to expire,
 * so the box empties by itself — one line at a time, since each line carries
 * its own timestamp. Purely cosmetic: a failed edit is dropped, and the next
 * press refreshes everything anyway.
 *
 * @param {import("discord.js").Client|null} client
 * @param {object} game
 * @param {object} [hooks]  injectable for the tests
 * @param {(game: object) => Promise<object|null>} [hooks.fetchPanel]
 */
export function scheduleLogRefresh(client, game, hooks = {}) {
  if (game.refreshTimer) clearTimeout(game.refreshTimer);
  game.refreshTimer = null;

  if (!game.panelId || !game.channelId) return null;

  const delay = nextLogExpiry(game);
  if (delay === null) return null;

  game.refreshTimer = setTimeout(() => {
    game.refreshTimer = null;
    const work = hooks.redraw
      ? hooks.redraw(client, game)
      : redrawPanel(client, game);
    Promise.resolve(work).catch(() => {});
  }, delay + 250);

  // A pending cosmetic refresh must never hold the process open.
  game.refreshTimer.unref?.();
  return game.refreshTimer;
}

/** Fetches the panel message and edits it in place. */
async function redrawPanel(client, game) {
  const channel = client?.channels?.cache?.get?.(game.channelId) ?? null;
  const message = (await channel?.messages?.fetch?.(game.panelId).catch(() => null)) ?? null;
  if (!message) return null;

  await message.edit(renderPanel(game, fieldGlyphs(client))).catch(() => {});
  scheduleLogRefresh(client, game);
  return message;
}

/**
 * @param {import("discord.js").ButtonInteraction} interaction
 */
export async function handleInteraction(interaction) {
  const name = interaction.user.tag ?? interaction.user.username;

  // Someone else's panel: their field, their buttons. Do not hijack it — and
  // do not even create a game for the onlooker.
  const owner = panelOwner(interaction.message);
  if (owner && name && owner !== name) {
    return interaction.reply({
      content: `That field is ${owner}'s — open your own with \`/demo\`.`,
      ephemeral: true,
    });
  }

  const game = gameFor({ userId: interaction.user.id, name });

  if (isStalePanel(game, interaction.message?.id)) {
    return interaction.reply({
      content: "That panel is an old one — your game is in the newer panel. Use that, or open a fresh one with `/demo`.",
      ephemeral: true,
    });
  }

  applyButton(game, interaction.customId);

  const panel = await interaction.update(renderPanel(game, fieldGlyphs(interaction.client)));
  scheduleLogRefresh(interaction.client, game);
  return panel;
}

/**
 * Opens (or re-opens) the panel — used by both `/demo` and `!demo`.
 * `reset` throws the current run away and deals a new field.
 *
 * @param {import("discord.js").Interaction|import("discord.js").Message} source
 * @param {{reply: Function}} target
 * @param {{reset?: boolean}} [options]
 */
export async function openPanel(source, target, { reset = false } = {}) {
  const user = source.user ?? source.author;
  const player = { userId: user.id, name: user.tag ?? user.username };
  const game = reset ? resetGame(player) : gameFor(player);
  const replied = await target.reply(renderPanel(game, fieldGlyphs(source.client)));

  // Remember which message is the live panel: older ones become read-only.
  const panel = await panelMessage(target, replied);
  game.panelId = panel?.id ?? null;
  game.channelId = panel?.channelId ?? source.channelId ?? null;

  scheduleLogRefresh(source.client, game);
  return replied;
}

/**
 * The message behind a reply. `interaction.reply()` hands back an
 * `InteractionResponse` whose `id` is the *interaction's* id, not the panel's,
 * so comparing that against a button press refuses every press on the panel
 * you are looking at. Only a real `Message` has the id we need; otherwise ask
 * the interaction for its reply. Returns null when neither works — the guard
 * then simply stays off instead of misfiring.
 *
 * @param {object} target
 * @param {object} replied
 * @returns {Promise<object|null>}
 */
export async function panelMessage(target, replied) {
  if (replied instanceof Message) return replied;
  if (typeof target?.fetchReply === "function") {
    try {
      return await target.fetchReply();
    } catch {
      return null;
    }
  }
  return null;
}
