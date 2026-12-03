# RHDebug — an RPG Discord bot

Two things live here:

| | What it is | Entry point |
| --- | --- | --- |
| **the main bot** | the full game — map, bag, professions, quests, market, talents | `index.js` |
| **the demo** | a standalone bot that draws only the first LoD prototype screen | `demo/index.js` |

They share one token, so **only run one at a time** — a bot token holds a single
gateway session.

## Requirements

- **Node.js 20 or newer** (`node -v`)
- a **bot token** from the [Discord Developer Portal](https://discord.com/developers/applications)
  → your app → *Bot* → *Reset Token*
- the bot invited to a server with the `applications.commands` + `bot` scopes

## Setup

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
```

Then fill in `.env`:

```ini
DISCORD_TOKEN=your-token-here
GUILD_ID=your-server-id     # optional, but see below
```

`GUILD_ID` matters: slash commands registered **globally** can take up to an
hour to appear, while commands registered in a guild show up immediately. Grab
the id from *Server Settings → Widget* or by right-clicking the server with
Developer Mode on.

### Only for the main bot: `config.json`

The main bot needs MongoDB. `config.json` is **not** in `.env` and is not in
this repo — create it in the project root:

```json
{ "mongooseConnectionString": "mongodb+srv://user:pass@cluster/db" }
```

The demo needs no database and no `config.json`.

## Run the demo

```bash
npm run demo
```

Leave it running. In any channel where the bot can see you:

- `/demo` — open the panel (`/demo reset` deals a new field)
- `!demo` — same thing as a prefix command (`!demo reset` too)

`!demo` needs the **Message Content** intent switched on in the Developer Portal
(*Bot → Privileged Gateway Intents*). If you skip that, `/demo` still works.

## Run the main bot

```bash
npm start
```

## Emojis (both bots)

Every screen is custom emojis built from `tileset/`. They only exist in Discord
after one upload:

```bash
npm run build:emojis      # writes 51 PNGs to docs/emojis/, prints a paste block
```

Start the bot, then run `/emojis upload` in Discord. It uploads the PNGs as
**application emojis** (app-wide, no server emoji slots used), writes the new
ids straight into `config/emojiIds.js` for you (a `config/emojiIds.js.bak`
backup is kept), and prints the block as well in case the file is read-only
where the bot runs.

**Restart the bot afterwards** — a running process is still using the old
config. Until then every glyph falls back to unicode squares, so nothing
breaks, it just looks plainer.

Application emojis are not server emojis: they live on the application, so
every screen checks both `client.emojis.cache` and
`client.application.emojis.cache` before falling back.

## Tests

```bash
npm test          # everything
npm run test:demo # just the demo — 30 checks, no Discord needed
```

No token, no database, no network: the checks drive the same pure functions the
bot uses.

## Where things are

| Path | |
| --- | --- |
| `Command/`, `Events/`, `handlers/` | the main bot's commands, listeners and loaders |
| `demo/` | the standalone demo bot ([`demo/README.md`](demo/README.md)) |
| `config/` | emoji ids, items, classes, map generation |
| `scripts/` | the test suites and the emoji builder |
| `docs/emojis/` | the built PNGs and how each one was made |
