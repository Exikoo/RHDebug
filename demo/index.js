/**
 * The demo bot: a standalone client that does nothing but the first
 * Legends-of-Discord prototype screen.
 *
 *   npm run demo
 *
 * It reuses the same DISCORD_TOKEN as the main bot, so only run one of them
 * at a time (a token can hold a single gateway session per shard).
 */
import { Client, Events, GatewayIntentBits } from "discord.js";
import "dotenv/config";

import { handleInteraction, openPanel } from "./handler.js";
import { pruneGames } from "./store.js";

const PREFIX = "!demo";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const DEMO_COMMAND = {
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

client.once(Events.ClientReady, async (ready) => {
  console.log(`Demo ready as ${ready.user.tag}`);

  // Guild commands appear at once, global ones can take an hour — so use
  // GUILD_ID when it is set and the bot is actually in that guild.
  const guildId = process.env.GUILD_ID?.trim();
  const guild = guildId ? ready.guilds.cache.get(guildId) : null;

  try {
    if (guildId && !guild) {
      console.warn(`GUILD_ID ${guildId} is set but the bot is not in it — registering globally instead.`);
    }
    await (guild ?? ready.application.commands).create(DEMO_COMMAND);
    console.log(
      guild
        ? `Registered /demo in ${guild.name} (instant)`
        : "Registered /demo globally — Discord can take up to an hour to show it. Set GUILD_ID in .env to skip the wait.",
    );
  } catch (error) {
    console.error("Could not register /demo:", error.message);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand() && interaction.commandName === "demo") {
      return openPanel(interaction, interaction, {
        reset: interaction.options.getBoolean("reset") ?? false,
      });
    }
    if (interaction.isButton() && interaction.customId.startsWith("demo_")) {
      return handleInteraction(interaction);
    }
  } catch (error) {
    console.error("Demo interaction failed:", error);
    const payload = { content: "The panel broke. Try again.", ephemeral: true };
    if (interaction.deferred || interaction.replied) {
      return interaction.followUp(payload).catch(() => {});
    }
    return interaction.reply(payload).catch(() => {});
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;

  const content = message.content.trim().toLowerCase();
  if (content !== PREFIX && !content.startsWith(`${PREFIX} `)) return;

  return openPanel(message, message, { reset: content.split(/\s+/)[1] === "reset" });
});

// Idle games are dropped once an hour.
setInterval(() => {
  const removed = pruneGames();
  if (removed > 0) console.log(`Dropped ${removed} idle game(s)`);
}, 10 * 60 * 1000).unref();

client.login(process.env.DISCORD_TOKEN).catch((error) => {
  console.error("Failed to start the demo:", error.message);
  process.exit(1);
});
