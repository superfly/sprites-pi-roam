// The Sprite machine's contract (`flydotio.sprites.sprite`): a machine that is one Sprite, reached through the Sprites
// API with the Pi server's Sprites token. Data only: every facet imports it.

import { editor, type IdOf, nul, obj, opt, Problem, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { spritesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** A Sprite's name, as the Sprites API spells it: lowercase letters, digits and dashes. */
export const SpriteName = str({ min: 1, max: 63, pattern: "^[a-z0-9]([a-z0-9-]*[a-z0-9])?$" });

/** A Sprites token the owner's page staged on the server: a one-time handle, never the token. */
export const TokenHandle = str({ min: 1, max: 100 });

/**
 * What a make hands over: the Sprite's name, and the handle of a Sprites token the owner pasted in the form. Without
 * one, the machine uses the token the Pi has saved (else the server's `SPRITES_TOKEN`).
 */
export const SpriteMachineInput = obj({ sprite: SpriteName, token: opt(TokenHandle) });

/** What a make hands over (see `SpriteMachineInput`). */
export type SpriteMachineInput = Static<typeof SpriteMachineInput>;

/**
 * A Sprite as a machine: sessions' agents run their tools in it, people open its terminals and Files. Edit gives its
 * Sprite's name and the last problem reaching it.
 */
export const SpriteMachine = spritesPlugin.thing("sprite", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: {
		sprite: SpriteName,
		problem: union([Problem, nul()]),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["sprite", "problem"],
			atLeast: editor,
		},
	},
	input: SpriteMachineInput,
});

/** A Sprite machine's id. */
export type SpriteMachineId = IdOf<typeof SpriteMachine>;

/** A Sprite machine's id as a schema. */
export const SpriteMachineId = str<SpriteMachineId>();
