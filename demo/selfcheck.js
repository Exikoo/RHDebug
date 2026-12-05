/**
 * Draws one throwaway panel before the bot ever talks to Discord.
 *
 * The demo is a handful of files that must move together (`world.js` knows
 * the timings, `view.js` renders them). A half-updated checkout — one file
 * from a newer commit than another, a hand-merged pull — used to surface as a
 * `ReferenceError` the first time somebody pressed a button, which looks like
 * a bug in the game rather than a stale copy. This catches it at startup,
 * where the message can say what to do about it.
 */

/**
 * @param {object} deps
 * @param {() => object} deps.createGame
 * @param {(game: object) => object} deps.renderPanel
 * @returns {{ok: boolean, reason?: string}}
 */
export function checkPanel({ createGame, renderPanel }) {
  try {
    const game = createGame({ userId: "self-check", name: "self-check" });
    const panel = renderPanel(game);

    const embeds = panel?.embeds ?? [];
    if (embeds.length < 2) return { ok: false, reason: `the panel has ${embeds.length} embed(s), expected 2` };

    const description = embeds[1]?.toJSON?.().description ?? "";
    if (!description.includes("x: ")) return { ok: false, reason: "the field panel lost its coordinate line" };

    const buttons = (panel.components ?? []).flatMap((row) => row.toJSON().components);
    if (buttons.length === 0) return { ok: false, reason: "the panel has no buttons" };

    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
