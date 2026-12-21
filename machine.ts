// The Sprite machine kind on the server (`thingServer`): its Sprite's name and last problem, values per thing that the
// base stores and retires with it, and `SpriteFacts`, the same values for the plugin's own server code.

import { type FacetHost, nul, type PiRoamPrincipal, Problem, str, union } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { machineGone, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { SpritesChannels } from "./channels.ts";
import { SpriteMachine } from "./contract.ts";
import { SpriteFacts } from "./own.ts";
import { spritesPlugin } from "./plugin.ts";

/** A Sprite machine's Sprite name: written by its make, `""` never read. */
const SpriteValue = spritesPlugin.thingValue(SpriteMachine, "sprite-name", { version: 1, schema: str(), empty: "" });

/** The last problem reaching a Sprite machine (`null`: none since its last connection worked). */
const ProblemValue = spritesPlugin.thingValue(SpriteMachine, "problem", {
	version: 1,
	schema: union([Problem, nul()]),
	empty: null,
});

/** Serves the Sprite machine kind and `SpriteFacts` on `host`. */
export function serveMachine(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, SpriteMachine, {
		values: [SpriteValue, ProblemValue],
		implement: ({ thing, self }) => {
			const sprite = SpriteValue.at(self, thing);
			const problem = ProblemValue.at(self, thing);
			return {
				status: machineStatus(self, thing),
				sprite: () => sprite.value,
				problem: () => problem.value,
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SpriteValue.start(thing, input.sprite, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(SpritesChannels, {})).forget({ machine: thing }, ctx);
		},
	});
	host.serve(SpriteFacts, ({ machine }, self) => {
		const sprite = SpriteValue.at(self, machine);
		const problem = ProblemValue.at(self, machine);
		return {
			sprite: sprite.value,
			report: async ({ problem: next }, ctx) => {
				// Unchanged problems write nothing (a working connection reports `null` at every channel).
				if (JSON.stringify(problem.value.value) === JSON.stringify(next)) return null;
				return problem.update(() => next, ctx);
			},
		};
	});
}
