// The plugin on the page: the Sprite machine (its look, its make step, its Settings part), the Sprites thing's
// Settings (the Pi's sign-in to Sprites), and the plugin's texts.
//
// Signing in happens where it is needed: the Sprite form shows Sign in with Sprites while the Pi has no sign-in (an
// owner's; others are told to ask one), and Settings, then Sprites, shows how the sign-in stands, with Sign out. The
// browser sign-in is Auth's form; its credential stays on the server, and the Sprites thing takes it over
// (`SpritesSignIn.signIn`). A pasted token is the other way in.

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
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { useEffect, useRef, useState } from "react";
import { type AccountStatus, SpriteMachine, type SpriteMachineInput, SpritesAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { OAUTH, SIGN_IN_FLOW, SpritesSignIn } from "./own.ts";

/** What a Sprite's name looks like (as `SpriteName` checks it). */
const NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/** What the page follows of the Pi's sign-in to Sprites. */
const SIGN_IN = ["signedIn", "owner", "status"] as const;

/** The one method the form offers. */
const METHODS = [OAUTH] as const;

/** How many of the person's Sprites the make step offers at once. */
const OFFERED = 12;

export default defineFacet((_host, self) => {
	thingPage(self, SpriteMachine, {
		title: messages.message("kindTitle"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		make: { component: SpriteMake },
		settings: { component: SpriteSettings },
	});
	thingPage(self, SpritesAccount, {
		title: messages.message("accountTitle"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		settings: { component: AccountSettings },
	});
	self.contribute(Translations, messages.translations);
});

/** The person's hold on the Pi's sign-in, and its state once ready. */
function useSignIn() {
	const holding = useHeld(SpritesSignIn, {}, SIGN_IN);
	const held = holding.kind === "ready" ? holding.held : undefined;
	return { holding, held };
}

/** Signing the Pi in to Sprites: in the browser, or with a pasted token. An owner's; others are told to ask one. */
function SignIn({ held }: { readonly held: NonNullable<ReturnType<typeof useSignIn>["held"]> }) {
	const { t } = useMessages(messages);
	const signing = useAction(held);
	const pasting = useAction(held);
	const [paste, setPaste] = useState(false);
	const [token, setToken] = useState("");
	if (held.data.owner !== true) return <Text data-sprites-owner-needed="">{t("tokenOwnerNeeded")}</Text>;
	return (
		<Stack data-sprites-sign-in="" gap="small">
			<Text>{t("signInHelp")}</Text>
			{signing.pending ? (
				<Text>{t("signedInAs")}…</Text>
			) : (
				<SignInForm
					flow={SIGN_IN_FLOW}
					label={t("signInBrowser")}
					methods={METHODS}
					name={t("accountTitle")}
					onDone={(attempt) => signing.run((ctx) => held.plain.signIn({ attempt }, ctx))}
					secondary={
						paste ? undefined : (
							<Button data-sprites-paste="" hierarchy="tertiary" onClick={() => setPaste(true)}>
								{t("tokenInstead")}
							</Button>
						)
					}
				/>
			)}
			<ErrorLine text={signing.error} />
			{paste ? (
				<Stack gap="small">
					<Field.Root>
						<Field.Label>{t("tokenLabel")}</Field.Label>
						<Input
							autoComplete="off"
							data-sprites-token=""
							disabled={pasting.pending}
							onValueChange={(value: string) => setToken(value)}
							type="password"
							value={token}
						/>
						<Field.Description>{t("tokenHelp")}</Field.Description>
					</Field.Root>
					<Button
						data-sprites-use-token=""
						disabled={token.trim() === ""}
						hierarchy="secondary"
						onClick={() =>
							pasting.run(async (ctx) => {
								await held.plain.keepToken({ token: token.trim() }, ctx);
								setToken("");
							})
						}
						pending={pasting.pending}
					>
						{t("tokenUse")}
					</Button>
					<ErrorLine text={pasting.error} />
				</Stack>
			) : null}
		</Stack>
	);
}

/**
 * The make step: Sign in with Sprites while the Pi has no sign-in, then the Sprite's name, with the person's Sprites
 * to pick from. The name also names the machine until the person names it otherwise.
 */
function SpriteMake({ onState, prefill, blocked }: MakeProps<SpriteMachineInput>) {
	const { t } = useMessages(messages);
	const { holding, held } = useSignIn();
	const listing = useAction(held);
	const [sprite, setSprite] = useState(prefill?.sprite ?? "");
	// The person's Sprites: `undefined` until listed, `null` when they can't be.
	const [sprites, setSprites] = useState<readonly string[] | null | undefined>(undefined);
	const signedIn = held?.data.signedIn === true;
	// Listed once the Pi is signed in (also right after signing in here).
	const listed = useRef(false);
	useEffect(() => {
		if (held === undefined || !signedIn || listed.current) return;
		listed.current = true;
		void listing
			.run(async (ctx) => {
				setSprites(await held.plain.sprites(ctx));
			})
			.then((result) => {
				if (result.kind === "failed") setSprites(null);
			});
	}, [held, signedIn, listing]);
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
		if (!signedIn) return { kind: "missing", line: t("signInNeeded"), name };
		if (name === "") return { kind: "missing", line: t("makeMissing") };
		if (name.length > 63 || !NAME.test(name)) return { kind: "missing", line: t("makeInvalid") };
		return { kind: "ready", input: { sprite: name }, name };
	}, [holding, signedIn, sprite, t]);
	if (held !== undefined && !signedIn) return <SignIn held={held} />;
	const typed = sprite.trim();
	const offered = (sprites ?? []).filter((name) => name.startsWith(typed) && name !== typed).slice(0, OFFERED);
	return (
		<Stack gap="small">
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
			<MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />
		</>
	);
}

/** The Sprites thing's Settings: how the Pi's sign-in stands, signing in, and Sign out (an owner's). */
function AccountSettings({ readOnly }: ThingSettingsProps<typeof SpritesAccount>) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { held } = useSignIn();
	const signingOut = useAction(held);
	if (held === undefined) return null;
	const status: AccountStatus | undefined = held.data.status;
	if (status === undefined || status.kind === "signedOut")
		return (
			<Stack data-sprites-account="" gap="small">
				<Text>{t("signedOut")}</Text>
				{readOnly ? null : <SignIn held={held} />}
			</Stack>
		);
	return (
		<Stack data-sprites-account="" gap="small">
			<RowHeading>{t("signedInAs")}</RowHeading>
			{status.organization === "" ? null : (
				<Text>
					{t("signedInOrg")}: {status.organization}
				</Text>
			)}
			<Text>{status.via === "browser" ? t("viaBrowser") : t("viaToken")}</Text>
			{status.problem === null ? null : <Text>{text(status.problem.message)}</Text>}
			{held.data.owner === true && !readOnly ? (
				<>
					{status.problem === null ? null : <SignIn held={held} />}
					<Button
						data-sprites-sign-out=""
						hierarchy="secondary"
						onClick={() => signingOut.run((ctx) => held.plain.signOut({}, ctx))}
						pending={signingOut.pending}
						semantic="negative"
					>
						{t("signOut")}
					</Button>
					<ErrorLine text={signingOut.error} />
				</>
			) : null}
		</Stack>
	);
}
