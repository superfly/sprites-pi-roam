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
import { AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { AccountStatus, SpriteMachineId, SpritesAccount } from "./contract.ts";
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

/** The Sprites sign-in flow (Auth's `CredentialFlows`): named as the Sprites thing, which keeps what it signs in. */
export const SIGN_IN_FLOW = flowOf(SpritesAccount);

/** The flow's one method: OAuth in the browser at Sprites. */
export const OAUTH = "oauth";

/**
 * A person's page's way to the Pi's sign-in to Sprites. `signedIn`: the Pi has a credential (its own, or the server's
 * `SPRITES_TOKEN`); `owner`: the person is an owner, who alone signs in or out. `signIn` keeps the person's finished
 * browser sign-in `attempt`; `keepToken` keeps a pasted token (checked with Sprites first); `signOut` drops the
 * credential. `sprites` lists the Sprites the sign-in reaches.
 */
export const SpritesSignIn = spritesPlugin.remote("sign-in", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { signedIn: bool(), owner: bool(), status: AccountStatus },
	methods: {
		signIn: method(obj({ attempt: AttemptId })),
		keepToken: method(obj({ token: str({ min: 1, max: TOKEN_MAX }) })),
		signOut: method(obj({})),
		sprites: method(undefined, arr(str())),
	},
});

/**
 * The Pi's sign-in to Sprites on the server (`account.ts`): how it stands, the bearer for a request (a browser
 * sign-in's access token refreshed when it is about to run out; else a pasted token; else the server's
 * `SPRITES_TOKEN`), and the owner's changes, checked by `SpritesSignIn`. `report` records a problem using it.
 */
export const SpritesKeeper = spritesPlugin.local("keeper", {
	version: 1,
	params: {},
	members: {
		signedIn: bool(),
		status: AccountStatus,
		bearer: method(obj({}), str()),
		sprites: method(obj({}), arr(str())),
		signIn: method(obj({ person: PersonId, attempt: AttemptId })),
		keepToken: method(obj({ token: str({ min: 1, max: TOKEN_MAX }) })),
		signOut: method(obj({})),
	},
});
