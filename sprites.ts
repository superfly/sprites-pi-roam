// The Sprites side of a channel, on the server only (the token never leaves it): the API from the server's
// environment, putting the pi-env daemon on a Sprite, and a byte stream to `pi-env serve` over the exec WebSocket.
//
// The daemon goes to `~/.local/share/pi/tools/pi-env-<sha256>` on the Sprite: uploaded through the filesystem API, named
// by its hash, verified after the upload, kept between connections, older ones removed. A Sprite that sleeps wakes on
// the exec that starts it.

import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Transport, TransportEvents } from "@earendil-works/pi-roam/v1/server";
import { piEnvDaemons } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";
import { spritesError } from "./problems.ts";
import { DEFAULT_BASE_URL, exec, run, type SpritesApi, SpritesApiError, writeFile } from "./sprites-api.ts";

/** The environment variable holding the Sprites token on the Pi's server. */
export const TOKEN_VARIABLE = "SPRITES_TOKEN";

/**
 * The Sprites API with `saved`, the token kept in the vault for a machine, else the server's (`SPRITES_TOKEN`, or
 * `SPRITE_TOKEN`); refused in words without either.
 */
export function spritesApi(env: NodeJS.ProcessEnv = process.env, saved = ""): SpritesApi {
	const token = (saved.trim() || (env[TOKEN_VARIABLE] ?? env.SPRITE_TOKEN ?? "")).trim();
	if (token === "") throw spritesError(messages.message("noToken"), "");
	const baseURL = (env.SPRITES_API_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
	return { baseURL, token };
}

/** Whether the server has a Sprites token of its own (`SPRITES_TOKEN`, or `SPRITE_TOKEN`). */
export function serverHasToken(env: NodeJS.ProcessEnv = process.env): boolean {
	return (env[TOKEN_VARIABLE] ?? env.SPRITE_TOKEN ?? "").trim() !== "";
}

/** pi-env's names for the Sprite's architecture, from `uname -m`. */
export function archOf(uname: string): "x64" | "arm64" {
	const machine = uname.trim();
	if (machine === "aarch64" || machine === "arm64") return "arm64";
	if (machine === "x86_64" || machine === "amd64") return "x64";
	throw new Error(`unsupported architecture ${JSON.stringify(machine)}`);
}

/** The hash command a Sprite has: `sha256sum`, else `shasum -a 256`. */
const HASH =
	'hash() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d" " -f1; else shasum -a 256 "$1" | cut -d" " -f1; fi; }';

/** `text` as one POSIX shell word. */
function quote(text: string): string {
	return `'${text.replaceAll("'", "'\\''")}'`;
}

/** `script` run by `sh -c` on `sprite`. */
function sh(api: SpritesApi, sprite: string, script: string, signal: AbortSignal): Promise<string> {
	return run(api, sprite, ["sh", "-c", script], undefined, signal);
}

/** Each Sprite's deployed daemon path, by the Sprite's name, for the server's life. */
const deployed = new Map<string, Promise<string>>();

/**
 * The daemon's path on Sprite `sprite`, deploying it when missing: one deployment at a time per Sprite, retried after a
 * failure.
 */
export function daemonOn(api: SpritesApi, sprite: string, signal: AbortSignal): Promise<string> {
	const known = deployed.get(sprite);
	if (known !== undefined) return known;
	const deploying = deploy(api, sprite, signal);
	deployed.set(sprite, deploying);
	deploying.catch(() => {
		if (deployed.get(sprite) === deploying) deployed.delete(sprite);
	});
	return deploying;
}

/** Forgets what was deployed to Sprite `sprite` (it was restored, replaced or is gone). */
export function forgetDeployed(sprite: string): void {
	deployed.delete(sprite);
}

/**
 * Puts the daemon for `sprite`'s architecture on it, unless the same one is there; its path. The binary goes up through
 * the filesystem API in one request, then an exec checks its hash and moves it into place.
 */
async function deploy(api: SpritesApi, sprite: string, signal: AbortSignal): Promise<string> {
	try {
		const [uname = "", home = ""] = (await sh(api, sprite, 'uname -m; printf "%s\\n" "$HOME"', signal)).split("\n");
		const arch = archOf(uname);
		if (!home.startsWith("/")) throw new Error(`the Sprite's home is ${JSON.stringify(home)}`);
		const binary = piEnvDaemons().for({ platform: "linux", arch });
		if (binary === undefined) throw new Error(`no pi-env daemon for linux-${arch} in this Pi Roam`);
		const bytes = await readFile(binary);
		const sha256 = createHash("sha256").update(bytes).digest("hex");
		const dir = `${home}/.local/share/pi/tools`;
		const file = `${dir}/pi-env-${sha256}`;
		const present = (
			await sh(
				api,
				sprite,
				[HASH, `f=${quote(file)}`, `if [ -x "$f" ] && [ "$(hash "$f")" = ${sha256} ]; then echo "$f"; fi`].join(
					"\n",
				),
				signal,
			)
		).trim();
		if (present !== "") return present;
		await sh(api, sprite, `mkdir -p ${quote(dir)} && chmod 700 ${quote(dir)}`, signal);
		const upload = `${dir}/.pi-env.${randomBytes(6).toString("hex")}`;
		// The filesystem API may write as another user than exec runs as: readable, then copied into a file of its own.
		await writeFile(api, sprite, upload, bytes, 0o644, signal);
		const place = [
			"set -e",
			HASH,
			`f=${quote(file)}`,
			`t=${quote(upload)}`,
			'd=$(dirname "$f")',
			'c=$(mktemp "$d/.pi-env.XXXXXX")',
			'cp "$t" "$c"',
			'rm -f "$t"',
			`if [ "$(hash "$c")" != ${sha256} ]; then rm -f "$c"; echo "pi-env upload is corrupt" >&2; exit 1; fi`,
			'chmod 700 "$c"',
			'mv -f "$c" "$f"',
			'for old in "$d"/pi-env-* "$d"/.pi-env.*; do [ "$old" = "$f" ] || rm -f "$old"; done',
			'echo "$f"',
		].join("\n");
		return (await sh(api, sprite, place, signal)).trim();
	} catch (error) {
		throw failure(error, "deployFailed");
	}
}

/** A Sprites API failure in the plugin's words; anything else as `otherwise`. */
function failure(error: unknown, otherwise: "deployFailed" | "connectFailed"): Error {
	const text = error instanceof Error ? error.message : String(error);
	if (error instanceof SpritesApiError && error.status === 404)
		return spritesError(messages.message("spriteNotFound"), text);
	if (error instanceof SpritesApiError && (error.status === 401 || error.status === 403))
		return spritesError(messages.message("unauthorized"), text);
	return spritesError(messages.message(otherwise), text);
}

/**
 * A byte stream to `pi-env serve --token <token>` on Sprite `sprite`, over the exec WebSocket: the daemon's stdin and
 * stdout, its stderr as log. Resolves once the exec started; `signal` aborts an opening.
 */
export async function openSpriteChannel(
	api: SpritesApi,
	sprite: string,
	token: string,
	events: TransportEvents,
	signal: AbortSignal,
): Promise<Transport> {
	const daemon = await daemonOn(api, sprite, signal);
	const gone = Promise.withResolvers<void>();
	let session: Awaited<ReturnType<typeof exec>>;
	try {
		session = await exec(
			api,
			sprite,
			[daemon, "serve", "--token", token],
			{
				stdout: (chunk) => events.data(chunk),
				stderr: (chunk) => events.log(Buffer.from(chunk).toString("utf8")),
				exit: (code, reason) => {
					// The daemon is gone from where it was (a checkpoint restored): deploy again next time.
					if (code === 127) forgetDeployed(sprite);
					gone.resolve();
					events.end(code === -1 ? `The Sprite's connection ended: ${reason}` : `pi-env exited with code ${code}`);
				},
			},
			signal,
		);
	} catch (error) {
		throw failure(error, "connectFailed");
	}
	return {
		write: (data) => session.write(data),
		close: () => {
			// The end of its input stops the daemon; the socket closes after a grace period at the latest.
			session.end();
			const stop = setTimeout(() => {
				session.close();
				gone.resolve();
			}, 2000);
			return gone.promise.finally(() => clearTimeout(stop));
		},
	};
}
