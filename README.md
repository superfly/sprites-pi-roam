# Sprites

Sprites as machines: a session's agents run their tools in a [Sprite](https://sprites.dev), a persistent Linux VM on
Fly.io, and people browse its files and open its terminals from Pi Roam. A Sprite that sleeps wakes when a session
uses it.

## What it adds

- **Sprite** (kind `flydotio.sprites.sprite`, implementing the machine interface `pi.environments.machine`;
  configuration): one Sprite of the server's Sprites organization, by its name. It lives at a place and applies there
  and below. People at Editor make one there ("New here", then Machines, then Sprite); agents never do. Its ticks are
  the machines' (See, Use, Work here: `pi.environments`) and its own:
  - Edit (`edit`, people, Editor): see the Sprite's name and the last problem reaching it.
- **Connections**: the server connects at a Sprite's first use. It puts the pi-env daemon for the Sprite's
  architecture in `~/.local/share/pi/tools/` (uploaded once through the Sprites filesystem API, named and checked by its
  SHA-256), then starts `pi-env serve` over the Sprites exec WebSocket. Each session's worker gets its own connection
  through the server's relay.

## For agents

No tools of their own: a Sprite is a machine, so with Work on it your coding tools and terminals run there. Find
Sprites with `pi__things__workspace__things({ kind: "flydotio__sprites__sprite" })` (or every machine with
`"pi__environments__machine"`) and move with `pi__sessions__session__configure({ location: { machine, folder } })`.

```ts
const sprites = await tools.pi__things__workspace__things({ kind: "flydotio__sprites__sprite" });
const sprite = sprites.find((s) => s.may.includes("work"));
if (sprite === undefined) return "no Sprite I may work on here";
await tools.pi__sessions__session__configure({ location: { machine: sprite.thing, folder: "/home/sprite" } });
```

Agents never see the Sprites token.

## For people

- **Setup (owner)**: start the Pi's server with `SPRITES_TOKEN` set to a Sprites API token (`SPRITE_TOKEN` also
  works; `SPRITES_API_URL` points at another API). The token decides which organization's Sprites the Pi reaches.
- **Adding**: in a place's Settings, New here, then Machines, then Sprite. Enter the Sprite's name; it also names the
  machine until you rename it. The Sprite must already exist.
- **Settings** of a Sprite (Edit): the Sprite's name and the last problem reaching it, then the parts every machine
  has (its terminals).

## Rules

- **The token stays on the server.** Every channel to a Sprite, the server's own and each worker's, opens on the
  server through a local socket in a private folder; a worker gets only a ticket for that socket. An agent's ticket
  works only while its session's agents hold Work on the Sprite, and its channels close when that changes.
- **The daemon is checked.** It is named by its SHA-256 on the Sprite and checked after the upload; a mismatch is
  refused. A daemon that is gone (a checkpoint restored) is put back at the next connection.

## Not yet

- A Sprites sign-in in Pi's Secrets instead of the server's environment, and listing the organization's Sprites to
  pick from.
- Port forwards (a forward carrier backed by Sprite URLs).
- Checkpoints and restore as tools.

## Develop

`@earendil-works/pi-roam` is not on npm yet, so it is a peer dependency only: Pi Roam installs a plugin's dependencies
with `npm install --omit=dev --legacy-peer-deps`, and npm still resolves every dev dependency, so one that isn't on npm
fails the install. For development, build a local release from a checkout of
[earendil-works/pi](https://github.com/earendil-works/pi) (`npm run release:roam:local -- --out <release>`) and install
its tarballs without saving them:

```sh
npm install --ignore-scripts --no-save <release>/tarballs/*.tgz
```

Then:

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

`test/sprite.e2e.test.ts` runs against a real Sprite when `SPRITES_TOKEN` and `SPRITES_E2E_SPRITE` (an existing
Sprite's name) are set, and is skipped otherwise. Outside a checkout, `PI_ROAM_PI_ENV_DAEMONS` names a folder laid out
as pi-env's `bin/` (from `npm pack @earendil-works/pi-env`).
