// The plugin's texts people read.

import { spritesPlugin } from "./plugin.ts";

export const messages = spritesPlugin.messages({
	en: {
		kindTitle: "Sprite",
		tickEdit: "Edit",
		makeSprite: "Sprite name",
		makeMissing: "Enter the name of a Sprite in your organization.",
		makeInvalid: "A Sprite's name has lowercase letters, digits and dashes.",
		settingsSprite: "Sprite",
		settingsProblem: "Last problem",
		settingsReady: "No problem reaching it.",
		noToken: "The Pi's server has no Sprites token: set SPRITES_TOKEN where it runs, then restart it.",
		spriteNotFound: "No Sprite of that name in the token's organization.",
		unauthorized: "Sprites refused the token: check SPRITES_TOKEN.",
		connectFailed: "The Sprite can't be reached now.",
		deployFailed: "pi-env couldn't be put on the Sprite.",
		notAgent: "Agents may not work on this Sprite here.",
		staleTarget: "The connection to the Sprite was replaced: try again.",
	},
});
