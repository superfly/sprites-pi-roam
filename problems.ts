// What a failed request or channel says to a person: a `PluginError` carrying the problem in plain words with what to
// do, the Sprites API's or pi-env's own words as details. The token never appears in either.

import { type MessageData, PluginError, type Problem } from "@earendil-works/pi-roam/v1";
import { spritesPlugin } from "./plugin.ts";

/** The code of the plugin's errors. */
const CODE = spritesPlugin.id("problem");

/** An error saying `message`, with `details` (what Sprites or pi-env said; `""`: none). */
export function spritesError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(
		CODE,
		details === "" ? `sprites: ${message.key}` : `sprites: ${message.key}: ${details}`,
		problem,
	);
}

/** Whether `error` is one of the plugin's own (`spritesError`). */
export function isSpritesError(error: unknown): error is PluginError {
	return error instanceof PluginError && error.code === CODE;
}

/** The problem `error` is: its own when it is the plugin's, else `otherwise` with its words. */
export function problemOf(error: unknown, otherwise: MessageData): Problem {
	if (isSpritesError(error)) return error.details as Problem;
	const text = error instanceof Error ? error.message : String(error);
	return { message: otherwise, details: text.trim() };
}
