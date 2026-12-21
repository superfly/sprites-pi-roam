// The Sprite machine on the page: its look, its make step, its Settings part, and the plugin's texts.
//
// The make step signs the Pi in to Sprites first when it has no token (an owner pastes one; it is staged on the server
// and only its handle goes in the make), then offers the Sprites the token reaches beside the name field. Settings
// shows the Sprite's name and last problem for Edit, and lets an owner replace the token for every Sprite machine.

import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ComputerIcon,
	ErrorLine,
	type MakeProps,
	type MakeState,
	RowHeading,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
	useMessageText,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useEffect, useRef, useState } from "react";
import { SpriteMachine, type SpriteMachineId, type SpriteMachineInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SpritesSignIn } from "./own.ts";

/** What the page follows of the Pi's Sprites sign-in. */
const SIGN_IN = ["signedIn", "owner"] as const;

/** How many of the person's Sprites the make step offers at once. */
const OFFERED = 12;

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

/**
 * The make step: a Sprites token first when the Pi has none (owners only), then the Sprite's name, with the person's
 * Sprites to pick from. The name also names the machine until the person names it otherwise.
 */
function SpriteMake({ onState, prefill, blocked }: MakeProps<SpriteMachineInput>) {
	const { t } = useMessages(messages);
	const holding = useHeld(SpritesSignIn, {}, SIGN_IN);
	const held = holding.kind === "ready" ? holding.held : undefined;
	const signingIn = useAction(held);
	const listing = useAction(held);
	const [sprite, setSprite] = useState(prefill?.sprite ?? "");
	const [token, setToken] = useState("");
	const [handle, setHandle] = useState<string | undefined>(undefined);
	// The person's Sprites: `undefined` until listed, `null` when they can't be.
	const [sprites, setSprites] = useState<readonly string[] | null | undefined>(undefined);
	const signedIn = held?.data.signedIn === true || handle !== undefined;
	const owner = held?.data.owner === true;
	// Listed once the hold is ready and the Pi is signed in; a staged token lists them itself.
	const listed = useRef(false);
	useEffect(() => {
		if (held === undefined || held.data.signedIn !== true || listed.current) return;
		listed.current = true;
		void listing
			.run(async (ctx) => {
				const result = await held.plain.sprites(ctx);
				setSprites((now) => now ?? result);
			})
			.then((result) => {
				if (result.kind === "failed") setSprites((now) => now ?? null);
			});
	}, [held, listing]);
	const signIn = () =>
		signingIn.run(async (ctx) => {
			if (held === undefined) return;
			const staged = await held.plain.stage({ token: token.trim() }, ctx);
			listed.current = true;
			setHandle(staged.handle);
			setSprites(staged.sprites);
			setToken("");
		});
	useMakeState(onState, (): MakeState<SpriteMachineInput> => {
		const name = sprite.trim();
		switch (holding.kind) {
			case "loading":
				return { kind: "waiting", name };
			case "unavailable":
				return { kind: "missing", line: holding.why ?? t("ownerOnly"), name };
			case "failed":
				return { kind: "missing", line: holding.error, name };
			case "ready":
				break;
		}
		if (!signedIn) return { kind: "missing", line: owner ? t("tokenNeeded") : t("tokenOwnerNeeded"), name };
		if (name === "") return { kind: "missing", line: t("makeMissing") };
		if (name.length > 63 || !NAME.test(name)) return { kind: "missing", line: t("makeInvalid") };
		return { kind: "ready", input: handle === undefined ? { sprite: name } : { sprite: name, token: handle }, name };
	}, [holding, signedIn, owner, sprite, handle, t]);
	if (holding.kind === "ready" && !signedIn) {
		if (!owner) return <Text data-sprites-owner-needed="">{t("tokenOwnerNeeded")}</Text>;
		return (
			<Stack gap="small">
				<Field.Root>
					<Field.Label>{t("tokenLabel")}</Field.Label>
					<Input
						autoComplete="off"
						data-sprites-token=""
						disabled={blocked || signingIn.pending}
						onValueChange={(value: string) => setToken(value)}
						type="password"
						value={token}
					/>
					<Field.Description>{t("tokenHelp")}</Field.Description>
				</Field.Root>
				<Button
					data-sprites-sign-in=""
					disabled={token.trim() === "" || blocked}
					onClick={signIn}
					pending={signingIn.pending}
				>
					{t("tokenSignIn")}
				</Button>
				<ErrorLine text={signingIn.error} />
			</Stack>
		);
	}
	const typed = sprite.trim();
	const offered = (sprites ?? []).filter((name) => name.startsWith(typed) && name !== typed).slice(0, OFFERED);
	return (
		<Stack gap="small">
			{handle === undefined ? null : <Text>{t("tokenSaved")}</Text>}
			<Field.Root>
				<Field.Label>{t("makeSprite")}</Field.Label>
				<Input
					autoComplete="off"
					data-sprites-make=""
					disabled={blocked}
					onValueChange={(value: string) => setSprite(value)}
					value={sprite}
				/>
			</Field.Root>
			{sprites === null ? (
				<Text>{t("spritesCantList")}</Text>
			) : sprites === undefined ? null : sprites.length === 0 ? (
				<Text>{t("spritesNone")}</Text>
			) : offered.length === 0 ? null : (
				<Stack data-sprites-list="" gap="small">
					<RowHeading>{t("spritesYours")}</RowHeading>
					<Stack direction="row" gap="small" wrap="wrap">
						{offered.map((name) => (
							<Button
								data-sprites-pick={name}
								density="compact"
								disabled={blocked}
								hierarchy="secondary"
								key={name}
								onClick={() => setSprite(name)}
							>
								{name}
							</Button>
						))}
					</Stack>
				</Stack>
			)}
		</Stack>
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
			{edit === undefined ? null : <TokenSettings machine={thing} readOnly={readOnly} />}
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}

/** Settings' Sprites token: an owner pastes a new one, which replaces the token of every Sprite machine. */
function TokenSettings({ machine, readOnly }: { readonly machine: SpriteMachineId; readonly readOnly: boolean }) {
	const { t } = useMessages(messages);
	const holding = useHeld(SpritesSignIn, {}, SIGN_IN);
	const held = holding.kind === "ready" ? holding.held : undefined;
	const replacing = useAction(held);
	const [token, setToken] = useState("");
	const [done, setDone] = useState(false);
	if (held === undefined || held.data.owner !== true) return null;
	const replace = () =>
		replacing.run(async (ctx) => {
			setDone(false);
			const staged = await held.plain.stage({ token: token.trim() }, ctx);
			await held.plain.replace({ handle: staged.handle, machine }, ctx);
			setToken("");
			setDone(true);
		});
	return (
		<Stack data-sprites-token-settings="" gap="small">
			<RowHeading>{t("tokenLabel")}</RowHeading>
			<Field.Root>
				<Input
					aria-label={t("tokenLabel")}
					autoComplete="off"
					data-sprites-token=""
					disabled={readOnly || replacing.pending}
					onValueChange={(value: string) => {
						setToken(value);
						setDone(false);
					}}
					type="password"
					value={token}
				/>
				<Field.Description>{t("tokenHelp")}</Field.Description>
			</Field.Root>
			<Button
				data-sprites-replace=""
				disabled={readOnly || token.trim() === ""}
				hierarchy="secondary"
				onClick={replace}
				pending={replacing.pending}
			>
				{t("tokenReplace")}
			</Button>
			{done ? <Text>{t("tokenReplaced")}</Text> : null}
			<ErrorLine text={replacing.error} />
		</Stack>
	);
}
