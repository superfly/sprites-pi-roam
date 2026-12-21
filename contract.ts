// The plugin's contract: the Sprite machine (`flydotio.sprites.sprite`), a machine that is one Sprite, reached through
// the Sprites API with the Pi's sign-in to Sprites; and the Sprites thing (`flydotio.sprites.account`), seeded once in
// Global, which keeps that sign-in. Data only: every facet imports it.

import {
	admin,
	editor,
	type IdOf,
	lit,
	nul,
	obj,
	oneOf,
	Problem,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { spritesPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** A Sprite's name, as the Sprites API spells it: lowercase letters, digits and dashes. */
export const SpriteName = str({ min: 1, max: 63, pattern: "^[a-z0-9]([a-z0-9-]*[a-z0-9])?$" });

/** What a make hands over: the Sprite's name. The machine uses the Pi's sign-in to Sprites. */
export const SpriteMachineInput = obj({ sprite: SpriteName });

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

/**
 * How the Pi's sign-in to Sprites stands: signed out, or signed in by the browser (`browser`: OAuth, refreshed by the
 * Pi) or with a pasted token (`token`), to `organization` (`""`: not known), with the last problem using it (`null`:
 * none since it last worked; an ended browser sign-in says to sign in again).
 */
export const AccountStatus = union([
	obj({ kind: lit("signedOut") }),
	obj({
		kind: lit("signedIn"),
		via: oneOf("browser", "token"),
		organization: str(),
		problem: union([Problem, nul()]),
	}),
]);

/** How the Pi's sign-in to Sprites stands (see `AccountStatus`). */
export type AccountStatus = Static<typeof AccountStatus>;

/**
 * The Pi's sign-in to Sprites: one in Pi, seeded in Global, where its Settings show it. It keeps the credential in the
 * vault, and every Sprite machine uses it. Manage (an Admin's) shows how it stands; only an owner signs in or out
 * (through `SpritesSignIn`).
 */
export const SpritesAccount = spritesPlugin.thing("account", {
	version: 1,
	seed: { name: "Sprites", input: {} },
	input: obj({}),
	state: { status: AccountStatus },
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["status"],
			atLeast: admin,
		},
	},
});
