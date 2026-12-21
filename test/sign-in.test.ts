// The Sprites sign-in without Sprites: the credential kept from pi-mcp's state, and refreshing it against a stand-in
// token endpoint (the refresh token rotated, a refusal carrying the endpoint's status and none of its words).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { refresh } from "../account.ts";
import { credentialOf } from "../flow.ts";
import { SpritesApiError } from "../sprites-api.ts";

it("keeps the tokens, the client and the token endpoint of a sign-in", () => {
	const credential = credentialOf(
		{
			serverUrl: "https://sprites.dev/mcp",
			tokens: { access_token: "a", refresh_token: "r", token_type: "Bearer", expires_in: 3600 },
			clientInformation: { client_id: "c" },
			discovery: {
				authorizationServerUrl: "https://sprites.dev",
				authorizationServerMetadata: {
					issuer: "https://sprites.dev",
					authorization_endpoint: "https://sprites.dev/oauth/authorize",
					token_endpoint: "https://sprites.dev/oauth/token",
					response_types_supported: ["code"],
				},
			},
		},
		1_000,
	);
	assert.deepEqual(credential, {
		kind: "oauth",
		accessToken: "a",
		refreshToken: "r",
		expiresAt: 1_000 + 3_600_000,
		clientId: "c",
		tokenEndpoint: "https://sprites.dev/oauth/token",
	});
});

it("refuses a sign-in without a refresh token", () => {
	assert.throws(() =>
		credentialOf({
			serverUrl: "https://sprites.dev/mcp",
			tokens: { access_token: "a", token_type: "Bearer" },
			clientInformation: { client_id: "c" },
		}),
	);
});

it("refreshes at the token endpoint, keeping the rotated refresh token", async () => {
	const bodies: URLSearchParams[] = [];
	const server = createServer((request, response) => {
		let text = "";
		request.on("data", (chunk) => {
			text += chunk;
		});
		request.on("end", () => {
			const body = new URLSearchParams(text);
			bodies.push(body);
			if (body.get("refresh_token") !== "r1") {
				response
					.writeHead(400, { "content-type": "application/json" })
					.end('{"error":"invalid_grant","token":"r9"}');
				return;
			}
			response
				.writeHead(200, { "content-type": "application/json" })
				.end(JSON.stringify({ access_token: "a2", refresh_token: "r2", expires_in: 3600, token_type: "Bearer" }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	try {
		const tokenEndpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/oauth/token`;
		const before = {
			kind: "oauth" as const,
			accessToken: "a1",
			refreshToken: "r1",
			expiresAt: 1,
			clientId: "c",
			tokenEndpoint,
		};
		const after = await refresh(before, 5_000);
		assert.deepEqual(after, { ...before, accessToken: "a2", refreshToken: "r2", expiresAt: 5_000 + 3_600_000 });
		assert.equal(bodies[0]?.get("grant_type"), "refresh_token");
		assert.equal(bodies[0]?.get("client_id"), "c");
		await assert.rejects(
			refresh(before.refreshToken === "r1" ? { ...before, refreshToken: "old" } : before),
			(error) => {
				return error instanceof SpritesApiError && error.status === 400 && !error.message.includes("r9");
			},
		);
	} finally {
		server.close();
	}
});
