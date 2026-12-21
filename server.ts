// The Sprites plugin on the server: the Sprite machine kind over its values, the channels and their relay (the only
// place the Sprites token is used), the machines' connector and the workers' targets.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import type { Connection } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, OAuthReturnReceiver } from "@earendil-works/pi-roam/v1/server/auth";
import { type MachineHost, MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import { serveAccount } from "./account.ts";
import { SpritesChannels, serveChannels } from "./channels.ts";
import { spritesConnector } from "./connector.ts";
import { spritesSignInFlow } from "./flow.ts";
import { serveMachine } from "./machine.ts";
import { spritesPlugin } from "./plugin.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host) => {
	serveMachine(host);
	serveAccount(host);
	serveChannels(host);
	serveTargets(host);
	contribute(host, spritesPlugin.id("oauth-sign-in"), (self) => {
		const receiver = self.registry(OAuthReturnReceiver);
		self.contribute(CredentialFlows, [spritesSignInFlow(() => receiver.value)]);
	});
	// Each Sprite's connection by its host: the connector keeps them (a forward carrier would ask).
	const connections = new WeakMap<MachineHost, Connection>();
	contribute(host, spritesPlugin.id("connector"), (object) => {
		object.contribute(MachineHosts, spritesConnector(object.get(SpritesChannels, {}), connections));
	});
});
