// The Pi's Sprites sign-in on the server (`SpritesAccount`, and `SpritesSignIn` for pages). An owner pastes a Sprites
// token once, in a Sprite machine's make or Settings; every Sprite machine after that uses it, and the server's
// `SPRITES_TOKEN` only while none is saved.
//
// The token is kept in the vault (Secrets), never in a store, a page or a worker. A secret belongs to one thing, so
// each Sprite machine keeps its own copy, which goes with it; the plugin's table `tokens` names each machine's secret
// and when it was saved, and a new machine copies the newest. Replacing the token replaces every copy.
//
// A pasted token is checked with Sprites (by listing the Sprites it reaches) and staged under a one-time handle, never
// put in a make's input: only the person who staged it may hand it to a make or a replacement, and one left alone is
// dropped after a while.

import { randomBytes } from "node:crypto";
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	deny,
	EpochMs,
	epochNow,
	type FacetHost,
	forbidden,
	type PersonId,
	type PiRoamPrincipal,
	query,
	str,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SpriteMachineId } from "./contract.ts";
import { messages } from "./messages.ts";
import { SpritesAccount, SpritesSignIn } from "./own.ts";
import { spritesPlugin } from "./plugin.ts";
import { problemOf, spritesError } from "./problems.ts";
import { serverHasToken, spritesApi } from "./sprites.ts";
import { listSprites, SpritesApiError } from "./sprites-api.ts";

/** Each Sprite machine's saved token: its secret's token in the vault, and when it was saved. */
const Tokens = spritesPlugin.table("tokens", {
	version: 1,
	columns: { machine: SpriteMachineId, token: str(), savedAt: EpochMs },
	key: ["machine"],
});

/** How many saved tokens `newest` looks through (one per Sprite machine). */
const ROWS_MAX = 10_000;

/** How long a staged token waits for its make or replacement. */
const KEPT_MS = 15 * 60_000;

/** How many staged tokens one person may have waiting. */
const STAGED_MAX = 5;

/** A staged token: whose it is, the token, and the timer that drops it. */
type StagedToken = { readonly person: PersonId; readonly token: string; readonly timer: ReturnType<typeof setTimeout> };

/** Serves `SpritesAccount` and `SpritesSignIn` on `host`. */
export function serveAccount(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SpritesAccount, (_params, self) => {
		const rows = self.table(Tokens);
		const secrets = self.get(Secrets, {});
		const saved = self.query(rows, query(Tokens), ROWS_MAX);
		const staged = new Map<string, StagedToken>();
		self.open(
			async () => undefined,
			() => {
				for (const entry of staged.values()) clearTimeout(entry.timer);
				staged.clear();
			},
		);

		/** The newest saved row, if any. */
		const newest = () => {
			let found: (typeof saved.value)[number] | undefined;
			for (const row of saved.value) if (found === undefined || row.savedAt > found.savedAt) found = row;
			return found;
		};
		/** The token kept for `machine`, read from the vault. */
		const read = (machine: SpriteMachineId, token: string, ctx: Context) =>
			withSecret(
				secrets,
				{ thing: machine, token },
				(bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8"),
				ctx,
			);
		/** Takes `person`'s staged token `handle` (refused when it is gone or another person's). */
		const take = (handle: string, person: PersonId): string => {
			const entry = staged.get(handle);
			if (entry === undefined || entry.person !== person) throw spritesError(messages.message("stagedGone"), "");
			clearTimeout(entry.timer);
			staged.delete(handle);
			return entry.token;
		};
		/** Saves `token` for `machine`: a new secret, or the machine's own replaced. */
		const keep = async (machine: SpriteMachineId, token: string, ctx: Context) => {
			const value = new Uint8Array(Buffer.from(token, "utf8"));
			try {
				const row = await self.tx((tx) => tx.get(rows, { machine }), ctx);
				if (row === undefined) {
					const secret = await secrets.put({ value, thing: machine }, ctx);
					await self.tx((tx) => tx.put(rows, { machine, token: secret, savedAt: epochNow() }), ctx);
				} else {
					await secrets.replace({ token: row.token, thing: machine, value }, ctx);
					await self.tx((tx) => tx.update(rows, { machine }, { savedAt: epochNow() }), ctx);
				}
			} finally {
				value.fill(0);
			}
		};

		return {
			signedIn: self.derive([saved], ([found]) => found.length > 0 || serverHasToken()),
			stage: async ({ person, token }) => {
				const trimmed = token.trim();
				let sprites: string[];
				try {
					sprites = await listSprites(spritesApi({}, trimmed));
				} catch (error) {
					if (error instanceof SpritesApiError && (error.status === 401 || error.status === 403))
						throw spritesError(messages.message("tokenRefused"), "");
					const problem = problemOf(error, messages.message("connectFailed"));
					throw spritesError(problem.message, problem.details);
				}
				let waiting = 0;
				for (const entry of staged.values()) if (entry.person === person) waiting++;
				if (waiting >= STAGED_MAX) throw spritesError(messages.message("stagedTooMany"), "");
				const handle = randomBytes(24).toString("base64url");
				const timer = setTimeout(() => staged.delete(handle), KEPT_MS);
				timer.unref?.();
				staged.set(handle, { person, token: trimmed, timer });
				return { handle, sprites };
			},
			sprites: async (_args, ctx) => {
				const row = newest();
				const token = row === undefined ? "" : await read(row.machine, row.token, ctx);
				return listSprites(spritesApi(process.env, token));
			},
			save: async ({ machine, handle, person }, ctx) => {
				if (handle !== null) {
					if (person === null) throw forbidden("sprites: only a person stages a token", {});
					await keep(machine, take(handle, person), ctx);
					return null;
				}
				const row = newest();
				if (row !== undefined && row.machine !== machine)
					await keep(machine, await read(row.machine, row.token, ctx), ctx);
				return null;
			},
			replace: async ({ handle, machine, person }, ctx) => {
				const token = take(handle, person);
				const machines = new Set([machine, ...saved.value.map((row) => row.machine)]);
				for (const each of machines) await keep(each, token, ctx);
				return null;
			},
			tokenFor: async ({ machine }, ctx) => {
				// A machine made before any token was saved uses the newest one.
				const row = (await self.tx((tx) => tx.get(rows, { machine }), ctx)) ?? newest();
				return row === undefined ? "" : read(row.machine, row.token, ctx);
			},
			forget: async ({ machine }, ctx) => {
				// The vault drops the machine's secret with the machine.
				await self.tx((tx) => tx.delete(rows, { machine }), ctx);
				return null;
			},
		};
	});

	host.serve(
		SpritesSignIn,
		(_params, principal, _admitted, self) => {
			// Admitted only for a person (`admitPerson`).
			const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const account = self.get(SpritesAccount, {});
			const owner = self.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
			/** Refuses anyone but an owner. */
			const ownerOnly = () => {
				if (!owner.owner.value)
					throw forbidden("sprites: only an owner signs in to Sprites", {
						message: messages.message("ownerOnly"),
					});
			};
			return {
				signedIn: account.signedIn,
				owner: owner.owner,
				stage: ({ token }, ctx) => {
					ownerOnly();
					return account.stage({ person, token }, ctx);
				},
				sprites: (ctx) => account.sprites({}, ctx),
				replace: ({ handle, machine }, ctx) => {
					ownerOnly();
					return account.replace({ handle, machine, person }, ctx);
				},
			};
		},
		{ admit: admitPerson },
	);
}

/** A person's admission: one value, so an unchanged one re-admits nobody. */
const PERSON: Admission<Record<never, never>> = allow({});
const NOT_A_PERSON = deny("sprites: only a person signs in to Sprites", messages.message("ownerOnly"));

/** Admits people, not agents or server code. */
function admitPerson(_params: object, principal: PiRoamPrincipal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(callerOfPrincipal(principal).kind === "person" ? PERSON : NOT_A_PERSON);
}
