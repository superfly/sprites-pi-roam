// The Sprites side without a Sprite: the token (saved, else the environment's) and API address, the architecture
// names, and listing Sprites against a stand-in API.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { isSpritesError } from "../problems.ts";
import { archOf, serverHasToken, spritesApi } from "../sprites.ts";
import { listSprites, SpritesApiError } from "../sprites-api.ts";

it("reads the token from SPRITES_TOKEN, then SPRITE_TOKEN", () => {
	assert.deepEqual(spritesApi({ SPRITES_TOKEN: " abc " }), { baseURL: "https://api.sprites.dev", token: "abc" });
	assert.equal(spritesApi({ SPRITE_TOKEN: "def" }).token, "def");
});

it("takes another API address without a trailing slash", () => {
	assert.equal(
		spritesApi({ SPRITES_TOKEN: "t", SPRITES_API_URL: "http://localhost:8080/" }).baseURL,
		"http://localhost:8080",
	);
});

it("refuses in words without a token", () => {
	assert.throws(
		() => spritesApi({}),
		(error: unknown) => isSpritesError(error),
	);
	assert.throws(
		() => spritesApi({ SPRITES_TOKEN: "  " }),
		(error: unknown) => isSpritesError(error),
	);
});

it("names a Sprite's architecture as pi-env does", () => {
	assert.equal(archOf("x86_64\n"), "x64");
	assert.equal(archOf("aarch64"), "arm64");
	assert.throws(() => archOf("riscv64"));
});

it("prefers the saved token to the server's", () => {
	assert.equal(spritesApi({ SPRITES_TOKEN: "env" }, " saved ").token, "saved");
	assert.equal(spritesApi({ SPRITES_TOKEN: "env" }, "").token, "env");
	assert.equal(spritesApi({}, "saved").token, "saved");
});

it("says whether the server has a token of its own", () => {
	assert.equal(serverHasToken({ SPRITES_TOKEN: "t" }), true);
	assert.equal(serverHasToken({ SPRITE_TOKEN: "t" }), true);
	assert.equal(serverHasToken({ SPRITES_TOKEN: " " }), false);
	assert.equal(serverHasToken({}), false);
});

it("lists Sprites across pages, with the token", async () => {
	const seen: string[] = [];
	const server = createServer((request, response) => {
		seen.push(request.url ?? "");
		if (request.headers.authorization !== "Bearer good") {
			response.writeHead(401).end("no");
			return;
		}
		const second = new URL(request.url ?? "/", "http://x").searchParams.get("continuation_token") === "next";
		response.writeHead(200, { "content-type": "application/json" });
		response.end(
			JSON.stringify(
				second
					? { sprites: [{ name: "c" }], has_more: false }
					: { sprites: [{ name: "a" }, { name: "b" }], has_more: true, next_continuation_token: "next" },
			),
		);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	try {
		const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		assert.deepEqual(await listSprites({ baseURL, token: "good" }), ["a", "b", "c"]);
		assert.deepEqual(seen, ["/v1/sprites?max_results=200", "/v1/sprites?max_results=200&continuation_token=next"]);
		await assert.rejects(
			listSprites({ baseURL, token: "bad" }),
			(error: unknown) => error instanceof SpritesApiError && error.status === 401,
		);
	} finally {
		server.close();
	}
});
