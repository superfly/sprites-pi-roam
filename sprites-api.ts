// The few Sprites API calls the plugin makes, on the server only: a command over the exec WebSocket (its stdin, stdout,
// stderr and exit as the API frames them without a TTY) and a file written through the filesystem API. Written against
// the API directly, without the SDK: a plugin's facets are bundled, and the SDK loads modules dynamically.
//
// Exec frames are binary, a stream id byte then the bytes: 0 stdin, 1 stdout, 2 stderr, 3 exit (its code), 4 the end
// of stdin. The API closes the socket on a frame over 1 MiB, so stdin goes in pieces of at most 256 KiB.

/** The Sprites API's address and token. */
export type SpritesApi = { readonly baseURL: string; readonly token: string };

/** A failed Sprites API request: its HTTP status and the API's words. */
export class SpritesApiError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "SpritesApiError";
		this.status = status;
	}
}

/** The production API. */
export const DEFAULT_BASE_URL = "https://api.sprites.dev";

/** Stream ids of exec frames. */
const STDIN = 0;
const STDOUT = 1;
const STDERR = 2;
const EXIT = 3;
const STDIN_EOF = 4;

/** The largest stdin piece in one frame. */
const PIECE = 256 * 1024;

/** How much may wait in the socket before writes hold back. */
const HIGH_WATER = 1024 * 1024;

/** What a running command tells its caller. */
export type ExecEvents = {
	stdout(chunk: Uint8Array): void;
	stderr(chunk: Uint8Array): void;
	/** The command ended (`code`), or its socket closed without an exit (`code` -1, with why). */
	exit(code: number, reason: string): void;
};

/** A command running in a Sprite: its stdin, the end of it, and closing its socket. */
export type ExecSession = {
	write(data: Uint8Array): void;
	end(): void;
	close(): void;
};

/** The request headers for `api`. */
function headers(api: SpritesApi, extra?: Record<string, string>): Record<string, string> {
	return { Authorization: `Bearer ${api.token}`, "User-Agent": "pi-roam-sprites", ...extra };
}

/** Sprite `sprite`'s address for `path`. */
function spriteURL(api: SpritesApi, sprite: string, path: string): URL {
	return new URL(`${api.baseURL}/v1/sprites/${encodeURIComponent(sprite)}${path}`);
}

/** The error a failed response is, in the API's words. */
async function failed(response: Response, what: string): Promise<SpritesApiError> {
	const text = (await response.text().catch(() => "")).trim().slice(0, 500);
	return new SpritesApiError(response.status, `${what}: ${response.status}${text === "" ? "" : ` ${text}`}`);
}

/** Checks that Sprite `sprite` exists (an API error saying why when it doesn't). */
export async function getSprite(api: SpritesApi, sprite: string, signal?: AbortSignal): Promise<void> {
	const response = await fetch(spriteURL(api, sprite, ""), { headers: headers(api), signal });
	if (!response.ok) throw await failed(response, `Sprite ${sprite}`);
	await response.body?.cancel();
}

/** The most Sprite names `listSprites` reads, in pages of `LIST_PAGE`. */
const LIST_MAX = 1000;
const LIST_PAGE = 200;

/** The names of the token's organization's Sprites, in the API's order (at most `LIST_MAX`). */
export async function listSprites(api: SpritesApi, signal?: AbortSignal): Promise<string[]> {
	const names: string[] = [];
	let next: string | undefined;
	do {
		const url = new URL(`${api.baseURL}/v1/sprites`);
		url.searchParams.set("max_results", String(LIST_PAGE));
		if (next !== undefined) url.searchParams.set("continuation_token", next);
		const response = await fetch(url, { headers: headers(api), signal });
		if (!response.ok) throw await failed(response, "listing Sprites");
		const data = (await response.json()) as {
			sprites?: { name?: unknown }[];
			has_more?: unknown;
			next_continuation_token?: unknown;
		};
		for (const sprite of data.sprites ?? []) if (typeof sprite.name === "string") names.push(sprite.name);
		next =
			data.has_more === true &&
			typeof data.next_continuation_token === "string" &&
			data.next_continuation_token !== ""
				? data.next_continuation_token
				: undefined;
	} while (next !== undefined && names.length < LIST_MAX);
	return names.slice(0, LIST_MAX);
}

/** The name of the organization `api`'s token reaches (`""`: the API didn't say). */
export async function organizationOf(api: SpritesApi, signal?: AbortSignal): Promise<string> {
	const url = new URL(`${api.baseURL}/v1/sprites`);
	url.searchParams.set("max_results", "1");
	const response = await fetch(url, { headers: headers(api), signal });
	if (!response.ok) throw await failed(response, "listing Sprites");
	const data = (await response.json()) as { name?: unknown };
	return typeof data.name === "string" ? data.name : "";
}

/** Writes `data` to `path` on Sprite `sprite` (its folders made), with `mode`. */
export async function writeFile(
	api: SpritesApi,
	sprite: string,
	path: string,
	data: Uint8Array,
	mode: number,
	signal?: AbortSignal,
): Promise<void> {
	const url = spriteURL(api, sprite, "/fs/write");
	url.searchParams.set("path", path);
	url.searchParams.set("workingDir", "/");
	url.searchParams.set("mkdirParents", "true");
	url.searchParams.set("mode", mode.toString(8).padStart(4, "0"));
	const response = await fetch(url, {
		method: "PUT",
		headers: headers(api, { "Content-Type": "application/octet-stream" }),
		body: new Uint8Array(data),
		signal,
	});
	if (!response.ok) throw await failed(response, `writing ${path}`);
	await response.body?.cancel();
}

/**
 * Starts `argv` in Sprite `sprite` over the exec WebSocket, no TTY, stdin open. Resolves once the socket is open;
 * `signal` aborts an opening.
 */
export function exec(
	api: SpritesApi,
	sprite: string,
	argv: readonly string[],
	events: ExecEvents,
	signal?: AbortSignal,
): Promise<ExecSession> {
	const [path, ...args] = argv;
	if (path === undefined) return Promise.reject(new Error("no command"));
	const url = spriteURL(api, sprite, "/exec");
	url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
	for (const arg of [path, ...args]) url.searchParams.append("cmd", arg);
	url.searchParams.set("path", path);
	url.searchParams.set("stdin", "true");
	return new Promise((resolve, reject) => {
		// Node's WebSocket (undici) takes request headers in its second argument.
		const ws = new WebSocket(url, { headers: headers(api) } as unknown as string[]);
		ws.binaryType = "arraybuffer";
		let open = false;
		let ended = false;
		const finish = (code: number, reason: string) => {
			if (ended) return;
			ended = true;
			events.exit(code, reason);
		};
		// Pieces waiting for the socket to drain, in order.
		const queue: Uint8Array<ArrayBuffer>[] = [];
		let draining: ReturnType<typeof setInterval> | undefined;
		const pump = () => {
			while (queue.length > 0 && ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= HIGH_WATER)
				ws.send(queue.shift()!);
			if (queue.length === 0 || ws.readyState !== WebSocket.OPEN) {
				if (draining !== undefined) clearInterval(draining);
				draining = undefined;
			} else draining ??= setInterval(pump, 5);
		};
		const send = (frame: Uint8Array<ArrayBuffer>) => {
			queue.push(frame);
			pump();
		};
		const abort = () => {
			ws.close();
			reject(new Error("aborted"));
		};
		signal?.addEventListener("abort", abort, { once: true });
		ws.addEventListener("open", () => {
			signal?.removeEventListener("abort", abort);
			open = true;
			resolve({
				write: (data) => {
					for (let at = 0; at < data.length; at += PIECE) {
						const piece = data.subarray(at, at + PIECE);
						const frame = new Uint8Array(piece.length + 1);
						frame[0] = STDIN;
						frame.set(piece, 1);
						send(frame);
					}
				},
				end: () => send(Uint8Array.of(STDIN_EOF)),
				close: () => {
					if (draining !== undefined) clearInterval(draining);
					queue.length = 0;
					ws.close();
				},
			});
		});
		ws.addEventListener("message", (event: MessageEvent) => {
			if (typeof event.data === "string") return;
			const data = new Uint8Array(event.data as ArrayBuffer);
			if (data.length === 0) return;
			const payload = data.subarray(1);
			if (data[0] === STDOUT) events.stdout(payload);
			else if (data[0] === STDERR) events.stderr(payload);
			else if (data[0] === EXIT) {
				finish(payload.length > 0 ? payload[0]! : 0, "exited");
				// The API keeps the socket a few seconds after the exit: nothing more comes.
				ws.close();
			}
		});
		ws.addEventListener("error", () => {
			if (!open) {
				signal?.removeEventListener("abort", abort);
				reject(new Error(`the Sprite's exec socket failed to open (${url.host})`));
			}
		});
		ws.addEventListener("close", (event: CloseEvent) => {
			if (draining !== undefined) clearInterval(draining);
			if (!open) {
				signal?.removeEventListener("abort", abort);
				reject(new Error(`the Sprite's exec socket closed before it opened (${event.code} ${event.reason})`));
				return;
			}
			finish(-1, `the exec socket closed (${event.code}${event.reason === "" ? "" : ` ${event.reason}`})`);
		});
	});
}

/**
 * Runs `argv` in Sprite `sprite` to its end, `stdin` written to it: its stdout, or an error with its stderr when it
 * fails.
 */
export async function run(
	api: SpritesApi,
	sprite: string,
	argv: readonly string[],
	stdin: Uint8Array | undefined,
	signal?: AbortSignal,
): Promise<string> {
	const out: Uint8Array[] = [];
	const err: Uint8Array[] = [];
	const done = Promise.withResolvers<{ code: number; reason: string }>();
	const session = await exec(
		api,
		sprite,
		argv,
		{
			stdout: (chunk) => out.push(chunk.slice()),
			stderr: (chunk) => err.push(chunk.slice()),
			exit: (code, reason) => done.resolve({ code, reason }),
		},
		signal,
	);
	const abort = () => session.close();
	signal?.addEventListener("abort", abort, { once: true });
	try {
		if (stdin !== undefined) session.write(stdin);
		session.end();
		const { code, reason } = await done.promise;
		const stderr = Buffer.concat(err).toString("utf8").trim();
		if (code !== 0) throw new Error(stderr || (code === -1 ? reason : `exited with code ${code}`));
		return Buffer.concat(out).toString("utf8");
	} finally {
		signal?.removeEventListener("abort", abort);
	}
}
