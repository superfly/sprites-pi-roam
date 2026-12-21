// The Sprite machine on the page: its look, its make step (a Sprite's name), its Settings part (the Sprite's name and
// the last problem reaching it, for Edit; the machines' common parts for everyone), and the plugin's texts.

import { Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ComputerIcon,
	type MakeProps,
	RowHeading,
	type ThingSettingsProps,
	thingPage,
	useMakeState,
	useMessages,
	useMessageText,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useState } from "react";
import { SpriteMachine, type SpriteMachineInput } from "./contract.ts";
import { messages } from "./messages.ts";

/** What a Sprite's name looks like (as `SpriteName` checks it). */
const NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

export default defineFacet((_host, self) => {
	thingPage(self, SpriteMachine, {
		title: messages.message("kindTitle"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		make: { component: SpriteMake },
		settings: { component: SpriteSettings },
	});
	self.contribute(Translations, messages.translations);
});

/** The make step: the Sprite's name, which also names the machine until the person names it otherwise. */
function SpriteMake({ onState, prefill }: MakeProps<SpriteMachineInput>) {
	const { t } = useMessages(messages);
	const [sprite, setSprite] = useState(prefill?.sprite ?? "");
	useMakeState(onState, () => {
		const name = sprite.trim();
		if (name === "") return { kind: "missing", line: t("makeMissing") };
		if (name.length > 63 || !NAME.test(name)) return { kind: "missing", line: t("makeInvalid") };
		return { kind: "ready", input: { sprite: name }, name };
	}, [sprite, t]);
	return (
		<Field.Root>
			<Field.Label>{t("makeSprite")}</Field.Label>
			<Input
				autoComplete="off"
				data-sprites-make=""
				onValueChange={(value: string) => setSprite(value)}
				value={sprite}
			/>
		</Field.Root>
	);
}

/** The Settings part: the Sprite's name and last problem for Edit, then the parts every machine has. */
function SpriteSettings({ workspace, thing, readOnly, held }: ThingSettingsProps<typeof SpriteMachine>) {
	const { t } = useMessages(messages);
	const edit = held.can.edit;
	const sprite = useWatch(edit?.sprite);
	const problem = useWatch(edit?.problem);
	const text = useMessageText();
	return (
		<>
			{sprite === undefined ? null : (
				<Stack data-sprites-settings="" gap="small">
					<RowHeading>{t("settingsSprite")}</RowHeading>
					<Text>{sprite}</Text>
					<RowHeading>{t("settingsProblem")}</RowHeading>
					{problem === null || problem === undefined ? (
						<Text>{t("settingsReady")}</Text>
					) : (
						<Stack gap="small">
							<Text>{text(problem.message)}</Text>
							{problem.details === "" ? null : <Text>{problem.details}</Text>}
						</Stack>
					)}
				</Stack>
			)}
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}
