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
		noToken: "This Pi has no Sprites token yet: its owner adds one in this Sprite's Settings.",
		spriteNotFound: "No Sprite of that name in the token's organization.",
		unauthorized: "Sprites refused the token: its owner replaces it in this Sprite's Settings.",
		connectFailed: "The Sprite can't be reached now.",
		deployFailed: "pi-env couldn't be put on the Sprite.",
		notAgent: "Agents may not work on this Sprite here.",
		staleTarget: "The connection to the Sprite was replaced: try again.",
		tokenLabel: "Sprites token",
		tokenHelp: "Make one at sprites.dev under Tokens. It is kept in this Pi's vault and used for all your Sprites.",
		tokenSignIn: "Sign in",
		tokenNeeded: "Sign in to Sprites with a token first.",
		tokenOwnerNeeded: "This Pi has no Sprites token yet. Ask its owner to add one.",
		tokenRefused: "Sprites refused that token. Check it and paste it again.",
		tokenSaved: "Signed in to Sprites. The token is kept in this Pi's vault.",
		tokenReplace: "Replace token",
		tokenReplaced: "Token replaced for all your Sprites.",
		stagedGone: "The token you pasted ran out: paste it again.",
		stagedTooMany: "Too many tokens are waiting: wait a few minutes, then try again.",
		ownerOnly: "Only this Pi's owner signs in to Sprites.",
		spritesYours: "Your Sprites",
		spritesNone: "No Sprites in this organization yet. Make one with sprite create, then enter its name.",
		spritesCantList: "Your Sprites can't be listed now. Enter the name.",
	},
});
