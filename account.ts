// The Pi's sign-in to Sprites on the server: the Sprites thing (seeded in Global), `SpritesKeeper` for the plugin's own
// server code, and `SpritesSignIn` for pages. An owner signs in once, in the browser (Sprites' OAuth) or with a pasted
// token; every Sprite machine then uses it, and the server's `SPRITES_TOKEN` only while the Pi has none.
//
// The credential is kept in the vault (Secrets) under the Sprites thing, never in a store, a page or a worker. The
// plugin's table `credential` (one row) names its secret, how it was made, the organization it reaches, when its access
// token runs out and the last problem using it. A browser sign-in's access token lasts an hour: the keeper refreshes it
// shortly before it runs out, one refresh at a time, and replaces the secret (Sprites rotates the refresh token, so the
// old one stops working). A refresh Sprites refuses ends the sign-in until an owner signs in again.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	deny,
	EpochMs,
	eq,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Problem,
	query,
	str,
	type ThingId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, OneThing, OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { type AccountStatus, SpritesAccount } from "./contract.ts";
import type { OAuthCredential } from "./flow.ts";
import { messages } from "./messages.ts";
import { SIGN_IN_FLOW, SpritesKeeper, SpritesSignIn } from "./own.ts";
import { spritesPlugin } from "./plugin.ts";
import { problemOf, spritesError } from "./problems.ts";
import { serverHasToken, spritesApi } from "./sprites.ts";
import { listSprites, organizationOf, SpritesApiError } from "./sprites-api.ts";

/** A pasted token, as the Sprites thing keeps it. */
type TokenCredential = { readonly kind: "token"; readonly token: string };

/** What the Sprites thing keeps in the vault. */
type Credential = OAuthCredential | TokenCredential;

/** The Pi's credential: its secret under the Sprites thing, and what may be shown of it. */
const Credentials = spritesPlugin.table("credential", {
	version: 1,
	columns: {
		slot: str(),
		thing: str(),
		token: str(),
		via: str(),
		organization: str(),
		expiresAt: EpochMs,
		/** The last problem using it, as JSON (`""`: none). */
		problem: str(),
	},
	key: ["slot"],
});

/** The one row's slot. */
const PI_SLOT = "pi";

/** How long before an access token runs out the keeper refreshes it. */
const REFRESH_AHEAD_MS = 5 * 60_000;

/** The bytes of `credential` for the vault (the caller wipes them). */
function bytesOf(credential: Credential): Uint8Array {
	return new Uint8Array(Buffer.from(JSON.stringify(credential), "utf8"));
}

/** Serves the Sprites thing, `SpritesKeeper` and `SpritesSignIn` on `host`. */
export function serveAccount(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SpritesKeeper, (_params, self) => {
		const rows = self.table(Credentials);
		const secrets = self.get(Secrets, {});
		const account = self.get(OneThing, { kind: SpritesAccount.name });
		const kept = self.query(
			rows,
			query(Credentials).where((row) => eq(row.slot, PI_SLOT)),
			1,
		);
		const read = (context: Context) => self.tx((tx) => tx.get(rows, { slot: PI_SLOT }), context);
		/** The Sprites thing's id (refused before it is seeded). */
		const accountThing = (): ThingId => {
			const thing = account.thing.value;
			if (thing === "") throw spritesError(messages.message("accountMissing"), "");
			return thing as ThingId;
		};
		/** The credential in the vault under `thing` as `token`. */
		const credentialOf = (thing: string, token: string, context: Context) =>
			withSecret(
				secrets,
				{ thing: thing as ThingId, token },
				(bytes) =>
					JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8")) as Credential,
				context,
			);
		/** Writes `credential` in place of the Pi's, with what may be shown of it. */
		const keep = async (credential: Credential, organization: string, context: Context) => {
			const thing = accountThing();
			const value = bytesOf(credential);
			try {
				const token = await secrets.put({ value, thing }, context);
				const previous = await self.tx(async (tx) => {
					const row = await tx.get(rows, { slot: PI_SLOT });
					tx.put(rows, {
						slot: PI_SLOT,
						thing,
						token,
						via: credential.kind === "oauth" ? "browser" : "token",
						organization,
						expiresAt: (credential.kind === "oauth" ? credential.expiresAt : 0) as EpochMs,
						problem: "",
					});
					return row;
				}, context);
				if (previous !== undefined && previous.token !== token)
					await secrets
						.remove({ thing: previous.thing as ThingId, token: previous.token }, context)
						.catch(() => undefined);
			} finally {
				value.fill(0);
			}
		};
		/** Records `problem` on the Pi's credential (an unchanged one writes nothing). */
		const report = async (problem: Problem | null, context: Context) => {
			await self.tx(async (tx) => {
				const row = await tx.get(rows, { slot: PI_SLOT });
				const next = problem === null ? "" : JSON.stringify(problem);
				if (row === undefined || row.problem === next) return;
				tx.update(rows, { slot: PI_SLOT }, { problem: next });
			}, context);
		};
		// One refresh at a time: Sprites rotates the refresh token, so two at once would end the sign-in.
		let tail: Promise<unknown> = Promise.resolve();
		const inLine = <T>(fn: () => Promise<T>): Promise<T> => {
			const run = tail.then(fn);
			tail = run.catch(() => undefined);
			return run;
		};
		/** The bearer for a request now: see `SpritesKeeper`. */
		const bearer = (context: Context): Promise<string> =>
			inLine(async () => {
				const row = await read(context);
				if (row === undefined) return "";
				const credential = await credentialOf(row.thing, row.token, context);
				if (credential.kind === "token") return credential.token;
				if (credential.expiresAt === 0 || credential.expiresAt - Date.now() > REFRESH_AHEAD_MS)
					return credential.accessToken;
				let next: OAuthCredential;
				try {
					next = await refresh(credential);
				} catch (error) {
					if (error instanceof SpritesApiError && error.status >= 400 && error.status < 500) {
						await report({ message: messages.message("signInAgain"), details: "" }, context);
						throw spritesError(messages.message("signInAgain"), "");
					}
					throw error;
				}
				const value = bytesOf(next);
				try {
					await secrets.replace({ token: row.token, thing: row.thing as ThingId, value }, context);
				} finally {
					value.fill(0);
				}
				await self.tx(async (tx) => {
					tx.update(rows, { slot: PI_SLOT }, { expiresAt: next.expiresAt as EpochMs, problem: "" });
				}, context);
				return next.accessToken;
			});
		/** Checks `token` with Sprites: the organization it reaches, or a refusal in words. */
		const check = async (token: string): Promise<string> => {
			try {
				return await organizationOf(spritesApi({}, token));
			} catch (error) {
				if (error instanceof SpritesApiError && (error.status === 401 || error.status === 403))
					throw spritesError(messages.message("tokenRefused"), "");
				const problem = problemOf(error, messages.message("connectFailed"));
				throw spritesError(problem.message, problem.details);
			}
		};
		return {
			signedIn: self.derive([kept], ([found]) => found.length > 0 || serverHasToken()),
			status: self.derive([kept], ([found]): AccountStatus => {
				const row = found[0];
				if (row === undefined) return { kind: "signedOut" };
				return {
					kind: "signedIn",
					via: row.via === "browser" ? "browser" : "token",
					organization: row.organization,
					problem: row.problem === "" ? null : (JSON.parse(row.problem) as Problem),
				};
			}),
			bearer: (_args, ctx) => bearer(ctx),
			sprites: async (_args, ctx) => listSprites(spritesApi(process.env, await bearer(ctx))),
			signIn: async ({ person, attempt }, ctx) => {
				const thing = accountThing();
				// Taken once into the vault, read back to check it and name its organization, then kept as the Pi's.
				const { token } = await saveSignInCredential(
					{ person, attempt, flow: SIGN_IN_FLOW, thing, binding: "unbound" },
					(credential) => ({ value: credential, metadata: null }),
					ctx,
				);
				let credential: Credential;
				try {
					credential = await credentialOf(thing, token, ctx);
				} finally {
					await secrets.remove({ thing, token }, ctx).catch(() => undefined);
				}
				if (credential.kind !== "oauth") throw spritesError(messages.message("connectFailed"), "");
				await keep(credential, await check(credential.accessToken), ctx);
				return null;
			},
			keepToken: async ({ token }, ctx) => {
				const trimmed = token.trim();
				await keep({ kind: "token", token: trimmed }, await check(trimmed), ctx);
				return null;
			},
			signOut: async (_args, ctx) => {
				const previous = await self.tx(async (tx) => {
					const row = await tx.get(rows, { slot: PI_SLOT });
					if (row !== undefined) tx.delete(rows, { slot: PI_SLOT });
					return row;
				}, ctx);
				if (previous !== undefined)
					await secrets
						.remove({ thing: previous.thing as ThingId, token: previous.token }, ctx)
						.catch(() => undefined);
				return null;
			},
		};
	});

	thingServer(host, SpritesAccount, {
		implement: ({ self }) => {
			const keeper = self.get(SpritesKeeper, {});
			return { status: () => keeper.status };
		},
	});

	host.serve(
		SpritesSignIn,
		(_params, principal, _admitted, self) => {
			// Admitted only for a person (`admitPerson`).
			const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const keeper = self.get(SpritesKeeper, {});
			const owner = self.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
			/** Refuses anyone but an owner. */
			const ownerOnly = () => {
				if (!owner.owner.value)
					throw forbidden("sprites: only an owner signs in to Sprites", {
						message: messages.message("ownerOnly"),
					});
			};
			return {
				signedIn: keeper.signedIn,
				owner: owner.owner,
				status: keeper.status,
				signIn: ({ attempt }, ctx) => {
					ownerOnly();
					return keeper.signIn({ person, attempt }, ctx);
				},
				keepToken: ({ token }, ctx) => {
					ownerOnly();
					return keeper.keepToken({ token }, ctx);
				},
				signOut: (_args, ctx) => {
					ownerOnly();
					return keeper.signOut({}, ctx);
				},
				sprites: (ctx) => keeper.sprites({}, ctx),
			};
		},
		{ admit: admitPerson },
	);
}

/**
 * A browser sign-in's credential refreshed at its token endpoint: the new access token and the rotated refresh token.
 * A refusal is a `SpritesApiError` with the endpoint's status (its words left out: they may echo a token).
 */
export async function refresh(credential: OAuthCredential, now = Date.now()): Promise<OAuthCredential> {
	const body = new URLSearchParams({
		grant_type: "refresh_token",
		refresh_token: credential.refreshToken,
		client_id: credential.clientId,
	});
	if (credential.clientSecret !== undefined) body.set("client_secret", credential.clientSecret);
	const response = await fetch(credential.tokenEndpoint, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body,
	});
	if (!response.ok) {
		await response.body?.cancel();
		throw new SpritesApiError(response.status, `refreshing the Sprites sign-in: ${response.status}`);
	}
	const data = (await response.json()) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
	if (typeof data.access_token !== "string" || data.access_token === "")
		throw new SpritesApiError(502, "refreshing the Sprites sign-in: no access token");
	const rotated = typeof data.refresh_token === "string" && data.refresh_token !== "";
	return {
		...credential,
		accessToken: data.access_token,
		refreshToken: rotated ? (data.refresh_token as string) : credential.refreshToken,
		expiresAt: typeof data.expires_in === "number" ? now + data.expires_in * 1000 : 0,
	};
}

/** A person's admission: one value, so an unchanged one re-admits nobody. */
const PERSON: Admission<Record<never, never>> = allow({});
const NOT_A_PERSON = deny("sprites: only a person signs in to Sprites", messages.message("ownerOnly"));

/** Admits people, not agents or server code. */
function admitPerson(_params: object, principal: PiRoamPrincipal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(callerOfPrincipal(principal).kind === "person" ? PERSON : NOT_A_PERSON);
}
