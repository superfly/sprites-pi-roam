// The Sprites sign-in flow (Auth's `CredentialFlows`, `SIGN_IN_FLOW`): OAuth 2.1 at Sprites' own authorization server,
// for the Sprites API's resource (`SPRITES_RESOURCE`), with PKCE and dynamic client registration through pi-mcp's
// sign-in helpers. The browser returns to Auth's callback when the page's admitted origin is HTTPS, else to a loopback
// listener on this machine; pasting the address the browser ended on works either way. The flow answers the
// credential (`OAuthCredential`); the Sprites thing keeps it in the vault and refreshes it (`account.ts`). Its
// failures are written for the person; the authorization server's own words stay out of them.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { awaitWithContext, BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import {
	completeMcpSignIn,
	listenForLoopbackSignIn,
	type McpOAuthServerStore,
	type McpOAuthState,
	McpSignInCancelledError,
	startMcpSignIn,
	waitForLoopbackSignIn,
} from "@earendil-works/pi-roam/v1/server";
import {
	type CredentialFlow,
	type CredentialInteraction,
	OAUTH_CALLBACK_PATH,
	type OAuthReturnHandler,
	returnPageHtml,
} from "@earendil-works/pi-roam/v1/server/auth";
import { messages } from "./messages.ts";
import { OAUTH, SIGN_IN_FLOW } from "./own.ts";

/** The Sprites API as an OAuth resource: what its tokens are for. */
export const SPRITES_RESOURCE = "https://sprites.dev/mcp";

/** The scopes the plugin asks for: listing Sprites and working in them. */
export const SPRITES_SCOPE = "sprites:read sprites:write";

/** How the Pi names itself to Sprites when it registers. */
const CLIENT_NAME = "Pi Roam";

/** A finished browser sign-in, as the Sprites thing keeps it: its tokens and what refreshing them needs. */
export type OAuthCredential = {
	readonly kind: "oauth";
	readonly accessToken: string;
	readonly refreshToken: string;
	/** When the access token runs out, in milliseconds since the epoch (0: not said). */
	readonly expiresAt: number;
	readonly clientId: string;
	readonly clientSecret?: string;
	readonly tokenEndpoint: string;
};

/** A failure written for the person (the flow's `failures: "own"`). */
class SignInFailure extends Error {}

/** The Sprites sign-in flow, returning to Pi through `returns` on an HTTPS page. */
export function spritesSignInFlow(returns: () => OAuthReturnHandler | undefined): CredentialFlow {
	return {
		flow: SIGN_IN_FLOW,
		failures: "own",
		methods: [{ method: OAUTH, label: messages.message("signInBrowser"), browser: true }],
		run: async (interaction, { browserOrigin }) => {
			const https =
				browserOrigin?.startsWith("https://") === true
					? { returns, redirectUrl: new URL(OAUTH_CALLBACK_PATH, browserOrigin).href }
					: undefined;
			try {
				const state = await signIn(interaction, https);
				return credentialOf(state) as unknown as JsonValue;
			} catch (error) {
				if (error instanceof McpSignInCancelledError) throw error;
				if (error instanceof SignInFailure) throw error;
				throw new SignInFailure(
					https === undefined
						? "Signing in to Sprites didn't finish. Try again."
						: "Signing in to Sprites didn't finish. Try again, or paste the address your browser ended on.",
				);
			}
		},
	};
}

/** The credential the Sprites thing keeps from pi-mcp's state after a sign-in (refused without tokens). */
export function credentialOf(state: McpOAuthState, now = Date.now()): OAuthCredential {
	const tokens = state.tokens;
	const client = state.clientInformation;
	if (tokens === undefined || tokens.refresh_token === undefined || client === undefined)
		throw new SignInFailure("Sprites gave Pi no tokens. Try again.");
	const tokenEndpoint =
		state.discovery?.authorizationServerMetadata?.token_endpoint ??
		new URL("/oauth/token", "https://sprites.dev").href;
	const expiresAt = state.tokensExpireAt ?? (tokens.expires_in === undefined ? 0 : now + tokens.expires_in * 1000);
	return {
		kind: "oauth",
		accessToken: tokens.access_token,
		refreshToken: tokens.refresh_token,
		expiresAt,
		clientId: client.client_id,
		...(client.client_secret === undefined ? {} : { clientSecret: client.client_secret }),
		tokenEndpoint,
	};
}

/** Runs OAuth to its tokens, the browser returning to Pi (`https`) or to a loopback listener here. */
async function signIn(
	interaction: CredentialInteraction,
	https: { readonly returns: () => OAuthReturnHandler | undefined; readonly redirectUrl: string } | undefined,
): Promise<McpOAuthState> {
	const store = memoryStore();
	const client = { serverUrl: SPRITES_RESOURCE, store, settings: { scope: SPRITES_SCOPE }, clientName: CLIENT_NAME };
	const target =
		https ??
		(await listenForLoopbackSignIn({
			...client,
			renderPage: (page) => returnPageHtml(page.ok ? "received" : "failed"),
		}));
	try {
		const options = { ...client, redirectUrl: target.redirectUrl, signal: interaction.signal };
		const start = await startMcpSignIn(options);
		if (start.kind === "redirect") {
			const announce = () =>
				interaction.notify({
					type: "auth_url",
					url: start.authorizationUrl,
					instructions:
						https === undefined
							? "Sign in to Sprites in the browser, then come back here."
							: "After signing in, switch back to Pi. If the return page doesn't open, copy its address.",
				});
			const prompt = (signal: AbortSignal) =>
				interaction.prompt({
					type: "manual_code",
					message: "Paste the address your browser ended on.",
					placeholder: start.redirectUrl,
					signal,
				});
			if ("callback" in target) announce();
			const response = await ("returns" in target
				? waitForHttps(target.returns(), start, interaction.signal, announce, prompt)
				: waitForLoopbackSignIn({
						callback: target.callback,
						authorization: start,
						promptForRedirectUrl: prompt,
						signal: interaction.signal,
					}));
			interaction.notify({ type: "progress", message: "Finishing signing in…" });
			await completeMcpSignIn({ ...options, authorization: start, response });
		}
	} finally {
		if ("callback" in target) await target.callback.close();
	}
	const state = await store.load();
	if (state?.tokens === undefined) throw new SignInFailure("Sprites gave Pi no tokens. Try again.");
	return state;
}

/** Races the browser's return to Pi and a pasted address, withdrawing the other when either one wins. */
async function waitForHttps(
	returns: OAuthReturnHandler | undefined,
	authorization: { readonly state: string; readonly redirectUrl: string },
	signal: AbortSignal,
	announce: () => void,
	prompt: (signal: AbortSignal) => Promise<string>,
) {
	if (signal.aborted) throw new McpSignInCancelledError();
	if (returns === undefined) throw new SignInFailure("Pi's browser return isn't available now. Try again.");
	const browser = returns.expect(authorization, signal);
	const answered = new AbortController();
	try {
		announce();
		const pasted = prompt(AbortSignal.any([signal, answered.signal])).then((url) => {
			if (!url.trim()) throw new McpSignInCancelledError();
			const pastedUrl = URL.parse(url.trim());
			// A paste answers only its own attempt.
			if (
				pastedUrl === null ||
				pastedUrl.searchParams.get("state") !== authorization.state ||
				returns.receive({ origin: pastedUrl.origin, path: pastedUrl.pathname, query: pastedUrl.searchParams }) ===
					"invalid"
			) {
				throw new SignInFailure("Paste the whole address your browser ended on this time.");
			}
			return browser.response;
		});
		const response = await awaitWithContext(
			Promise.race([browser.response, pasted]),
			withAbortSignal(signal, BACKGROUND_CONTEXT),
		);
		if (signal.aborted) throw new McpSignInCancelledError();
		if (response === null) throw new SignInFailure("Sprites didn't sign you in.");
		return response;
	} finally {
		browser.close();
		answered.abort();
	}
}

/** pi-mcp's state for one sign-in, in memory: the flow answers it, the vault keeps it. */
function memoryStore(): McpOAuthServerStore {
	let state: McpOAuthState | undefined;
	return {
		load: () => (state === undefined ? undefined : structuredClone(state)),
		save: (next) => {
			state = structuredClone(next);
		},
		withRefreshLock: (fn) => fn(),
	};
}
