/**
 * The demo bot: a standalone client that does nothing but the first
 * Legends-of-Discord prototype screen.
 *
 *   npm run demo
 *
 * It reuses the same DISCORD_TOKEN as the main bot, so only run one of them
 * at a time (a token can hold a single gateway session per shard).
 */
import { Client, Events, GatewayIntentBits, version as libraryVersion } from "discord.js";
import "dotenv/config";

import { handleInteraction, openPanel } from "./handler.js";
import { checkPanel } from "./selfcheck.js";
import { createGame } from "./world.js";
import { renderPanel } from "./view.js";
import { registerDemoCommand } from "./register.js";
import { loadApplicationEmojis } from "../utils/emojiCheck.js";
import { pendingEmojis } from "../config/emojiIds.js";
import { pruneGames } from "./store.js";

const PREFIX = "!demo";

// Before Discord, before the gateway: can these files draw a panel at all?
const selfCheck = checkPanel({ createGame, renderPanel });
if (!selfCheck.ok) {
  console.error(`✗ The demo could not draw a panel: ${selfCheck.reason}`);
  console.error(
    "  The files in demo/ are probably from different commits — one was updated without the others.\n" +
      "  Fix it with:  git pull      (or: git checkout -- demo/ )",
  );
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

client.once(Events.ClientReady, async (ready) => {
  // The library version belongs in the log: a stale node_modules is the first
  // suspect when a manager on the client turns out not to exist.
  console.log(`Demo ready as ${ready.user.tag} (discord.js ${libraryVersion})`);

  // `/emojis upload` creates application emojis, and they are not in
  // `client.emojis.cache`: without this fetch every glyph falls back to a
  // unicode square even though the art exists.
  const emojis = await loadApplicationEmojis(ready);
  if (emojis > 0) console.log(`Loaded ${emojis} application emoji`);

  const pending = pendingEmojis();
  if (pending.length > 0) {
    console.log(
      `⚠️  ${pending.length} emoji(s) still have no id: ${pending.join(", ")} — ` +
        "run /emojis upload in the main bot, then restart the demo.",
    );
  }

  // Guild commands appear at once, global ones can take an hour — so use
  // GUILD_ID when it is set and the bot is actually in that guild.
  const result = await registerDemoCommand(ready);

  if (!result.ok) {
    console.error(`Could not register /demo: ${result.reason}`);
    console.error("The prefix command !demo still works, and /demo may already be registered from an earlier run.");
    return;
  }

  const how = result.how === "rest" ? " (via the REST client)" : "";
  console.log(
    result.where === "global"
      ? `Registered /demo globally${how} — Discord can take up to an hour to show it. Set GUILD_ID in .env to skip the wait.`
      : `Registered /demo in ${result.where.replace(/^guild /, "")}${how} — it is there now.`,
  );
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
