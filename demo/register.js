/**
 * Registering `/demo`.
 *
 * discord.js *should* give us `client.application.commands` (or
 * `guild.commands`), but that manager is missing in some installs — an old
 * `node_modules`, a client whose `application` never got patched — and then
 * `.create` is not a function and the command silently never appears. So:
 * try the manager, fall back to the REST client, and if neither works return
 * *why* instead of throwing something useless.
 */
import { Routes } from "discord.js";

/** The command as Discord expects it. */
export const DEMO_COMMAND = {
  name: "demo",
  description: "Open the original prototype screen",
  options: [
    {
      type: 5, // BOOLEAN
      name: "reset",
      description: "Throw this run away and deal a new field",
      required: false,
    },
  ],
};

/**
 * @typedef {object} RegistrationResult
 * @property {boolean} ok
 * @property {string} [where]  "guild Name" | "global"
 * @property {string} [how]    "manager" | "rest"
 * @property {string} [reason]
 */

/**
 * @param {import("discord.js").Client} client
 * @param {{guildId?: string, command?: object, log?: Console}} [options]
 * @returns {Promise<RegistrationResult>}
 */
export async function registerDemoCommand(client, options = {}) {
  const {
    guildId = process.env.GUILD_ID?.trim(),
    command = DEMO_COMMAND,
    log = console,
  } = options;

  const guild = guildId ? (client.guilds?.cache?.get(guildId) ?? null) : null;
  if (guildId && !guild) {
    log.warn?.(`GUILD_ID ${guildId} is set but the bot is not in that guild — registering globally instead.`);
  }

  const where = guild ? `guild ${guild.name}` : "global";

  // 1. The manager, when this install actually has one.
  const manager = guild?.commands ?? client.application?.commands ?? null;
  if (typeof manager?.create === "function") {
    try {
      await manager.create(command);
      return { ok: true, where, how: "manager" };
    } catch (error) {
      return { ok: false, where, how: "manager", reason: error.message };
    }
  }

  // 2. No manager: post the command ourselves. `POST` creates or updates the
  //    command with that name, so it never touches the other slash commands.
  const applicationId = client.application?.id ?? client.user?.id ?? null;
  if (applicationId && typeof client.rest?.post === "function") {
    const route = guild
      ? Routes.applicationGuildCommands(applicationId, guild.id)
      : Routes.applicationCommands(applicationId);

    try {
      await client.rest.post(route, { body: command });
      return { ok: true, where, how: "rest" };
    } catch (error) {
      return { ok: false, where, how: "rest", reason: error.message };
    }
  }

  // 3. Nothing usable — say what we did see, so the next guess is informed.
  const saw = {
    application: client.application ? Object.keys(client.application).slice(0, 12) : null,
    commandsType: client.application?.commands?.constructor?.name ?? typeof client.application?.commands,
    rest: typeof client.rest,
    user: client.user?.tag ?? null,
  };
  return {
    ok: false,
    reason: `no command manager and no REST client — saw ${JSON.stringify(saw)}`,
  };
}
