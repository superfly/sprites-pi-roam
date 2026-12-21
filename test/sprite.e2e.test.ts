// Against a real Sprite, only when SPRITES_TOKEN and SPRITES_E2E_SPRITE are set: the daemon is put on the Sprite, a
// pi-env connection over the exec WebSocket says hello, and a command runs there.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { Connection, RemoteExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { openSpriteChannel, spritesApi } from "../sprites.ts";

const sprite = process.env.SPRITES_E2E_SPRITE;

it(
	"runs a command in a Sprite through pi-env",
	{ skip: sprite === undefined ? "SPRITES_E2E_SPRITE unset" : false },
	async () => {
		const api = spritesApi();
		const connection = new Connection({
			transport: (token, events, signal) => openSpriteChannel(api, sprite!, token, events, signal),
		});
		try {
			const info = await connection.info();
			assert.equal(info.os, "linux");
			assert.ok(info.home.startsWith("/"));
			const env = new RemoteExecutionEnv({ connection, id: "e2e", cwd: info.home });
			const written = `${info.home}/.pi-roam-sprites-e2e`;
			await env.writeFile(written, "hello from Pi Roam\n", BACKGROUND_CONTEXT);
			const read = await env.readTextFile(written, BACKGROUND_CONTEXT);
			assert.equal(read.ok ? read.value : read.error, "hello from Pi Roam\n");
			const ran = await env.exec(`rm ${written}`, {}, BACKGROUND_CONTEXT);
			assert.ok(ran.ok && ran.value.exitCode === 0);
		} finally {
			connection.close();
		}
	},
);
