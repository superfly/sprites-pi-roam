// The Sprites plugin on a session's worker: the Sprite machine kind with its `MachineEnvs` entry. The worker never
// holds the Sprites token: each environment, program and request asks the server for the machine's target
// (`SpritesTargets`) and runs through the server's relay.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	chord,
	connectionFetch,
	openProcess,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { MachineConnections } from "./connections.ts";
import { SpriteMachine, type SpriteMachineId } from "./contract.ts";
import { SpritesTargets } from "./own.ts";
import { spritesPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	thingHarness(self, SpriteMachine);
	contribute(host, spritesPlugin.id("envs"), (part) => {
		const connections = part.open(
			async () =>
				new MachineConnections({
					lookup: (machine, workspace, context) =>
						chord(async (ctx) => (await ctx.get(SpritesTargets, { workspace, machine })).target(ctx), context),
					Connection,
					RemoteExecutionEnv,
					openProcess,
					connectionFetch,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: SpriteMachine.name,
				// The machine part asks a kind's entry only for machines of its kind.
				env: (machine, workspace, location, context) =>
					connections.value.env(machine as SpriteMachineId, workspace, location, context),
				process: (machine, workspace, location, options, context) =>
					connections.value.process(machine as SpriteMachineId, workspace, location, options, context),
				fetch: (machine, workspace, input, init, context) =>
					connections.value.fetch(machine as SpriteMachineId, workspace, input, init, context),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(await connections.value.info(machine as SpriteMachineId, workspace, context)),
			},
		]);
	});
});
