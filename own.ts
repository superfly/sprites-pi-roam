// The plugin's own names, which its facets share: not its public API (`contract.ts`), so no other plugin imports them.

import {
	arr,
	bool,
	method,
	nul,
	obj,
	PersonId,
	Problem,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SpriteMachineId, TokenHandle } from "./contract.ts";
import { spritesPlugin } from "./plugin.ts";

/** The file namespace of machine `machine`'s environments (`FileSystem.id`): the same on the server and workers. */
export function filesOf(machine: SpriteMachineId): string {
	return `flydotio.sprites:${machine}`;
}

/** Where a worker reaches a Sprite: the server's relay socket and the machine's ticket on it. */
export const SpritesTarget = obj({ socket: str(), ticket: str() });

/** Where a worker reaches a Sprite (see `SpritesTarget`). */
export type SpritesTarget = Static<typeof SpritesTarget>;

/**
 * A session's worker's way to its Sprites: for the session's agent with Work on `machine` in `workspace` (the machine
 * rule), `target` answers the server's relay, which opens each of the worker's connections to the Sprite.
 */
export const SpritesTargets = spritesPlugin.remote("targets", {
	version: 1,
	params: { workspace: WorkspaceId, machine: SpriteMachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { target: method(undefined, SpritesTarget) },
});

/** A Sprite machine's facts on the server: its Sprite's name, and recording the last problem reaching it. */
export const SpriteFacts = spritesPlugin.local("facts", {
	version: 1,
	params: { machine: SpriteMachineId },
	members: {
		sprite: str(),
		report: method(obj({ problem: union([Problem, nul()]) })),
	},
});

/** The longest Sprites token a page may paste. */
export const TOKEN_MAX = 4096;

/** A token staged: its handle, and the names of the Sprites it reaches (which also proves Sprites took it). */
export const Staged = obj({ handle: TokenHandle, sprites: arr(str()) });

/**
 * A person's page's way to the Pi's Sprites sign-in. `signedIn`: the Pi has a Sprites token (saved, or the server's
 * own). `owner`: the person is an owner, who alone pastes or replaces the token. `stage` checks a pasted token with
 * Sprites and keeps it a while under a handle that only this person's make or `replace` takes; `sprites` lists the
 * Sprites the Pi's token reaches; `replace` puts a staged token in place of the saved one for every Sprite machine,
 * `machine` (whose Settings asked) among them.
 */
export const SpritesSignIn = spritesPlugin.remote("sign-in", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { signedIn: bool(), owner: bool() },
	methods: {
		stage: method(obj({ token: str({ min: 1, max: TOKEN_MAX }) }), Staged),
		sprites: method(undefined, arr(str())),
		replace: method(obj({ handle: TokenHandle, machine: SpriteMachineId })),
	},
});

/**
 * The Pi's Sprites tokens on the server, kept in the vault: a copy under each Sprite machine, so each goes with its
 * machine. `signedIn` as `SpritesSignIn`'s. `stage` and `take` hold pasted tokens under handles; `save` gives a new
 * machine the token its make staged, else the newest saved one; `replace` puts a staged token in every machine's place;
 * `tokenFor` reads a machine's, else the newest (`""`: none); `forget` drops a deleted machine's row.
 */
export const SpritesAccount = spritesPlugin.local("account", {
	version: 1,
	params: {},
	members: {
		signedIn: bool(),
		stage: method(obj({ person: PersonId, token: str({ min: 1, max: TOKEN_MAX }) }), Staged),
		sprites: method(obj({}), arr(str())),
		save: method(
			obj({ machine: SpriteMachineId, handle: union([TokenHandle, nul()]), person: union([PersonId, nul()]) }),
		),
		replace: method(obj({ handle: TokenHandle, machine: SpriteMachineId, person: PersonId })),
		tokenFor: method(obj({ machine: SpriteMachineId }), str()),
		forget: method(obj({ machine: SpriteMachineId })),
	},
});
