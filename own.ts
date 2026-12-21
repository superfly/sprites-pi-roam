// The plugin's own names, which its facets share: not its public API (`contract.ts`), so no other plugin imports them.

import { method, nul, obj, Problem, Server, type Static, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SpriteMachineId } from "./contract.ts";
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
