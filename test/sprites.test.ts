// The Sprites side without a Sprite: the token and API address from the environment, the architecture names.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isSpritesError } from "../problems.ts";
import { archOf, spritesApi } from "../sprites.ts";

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
