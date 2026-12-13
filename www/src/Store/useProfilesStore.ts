import { create } from 'zustand';
import omit from 'lodash/omit';
import WebApi from '../Services/WebApi';
import { PinActionValues } from '../Data/Pins';
import {
	ExpanderInfo,
	PackedExpanderProfile,
	packExpanderPins,
	unpackExpanderPins,
} from '../Data/ExpanderPins';

// Max number of profiles that can be created, including the base profile
export const MAX_PROFILES = 6;

type CustomMasks = {
	customButtonMask: number;
	customDpadMask: number;
};

export type MaskPayload = {
	action: PinActionValues;
} & CustomMasks;

export type PinsType = {
	pin00: MaskPayload;
	pin01: MaskPayload;
	pin02: MaskPayload;
	pin03: MaskPayload;
	pin04: MaskPayload;
	pin05: MaskPayload;
	pin06: MaskPayload;
	pin07: MaskPayload;
	pin08: MaskPayload;
	pin09: MaskPayload;
	pin10: MaskPayload;
	pin11: MaskPayload;
	pin12: MaskPayload;
	pin13: MaskPayload;
	pin14: MaskPayload;
	pin15: MaskPayload;
	pin16: MaskPayload;
	pin17: MaskPayload;
	pin18: MaskPayload;
	pin19: MaskPayload;
	pin20: MaskPayload;
	pin21: MaskPayload;
	pin22: MaskPayload;
	pin23: MaskPayload;
	pin24: MaskPayload;
	pin25: MaskPayload;
	pin26: MaskPayload;
	pin27: MaskPayload;
	pin28: MaskPayload;
	pin29: MaskPayload;
	profileLabel: string;
	enabled: boolean;
	pinInversionEnabled: boolean;
	invertedPins: number[];
	// GPIO expander pin mappings, by expander pin index
	expanderPins: MaskPayload[];
};

export const getProfilePins = (profile: PinsType) =>
	omit(profile, [
		'profileLabel',
		'enabled',
		'pinInversionEnabled',
		'invertedPins',
		'expanderPins',
	]);

type State = {
	profiles: PinsType[];
	loadingProfiles: boolean;
	// the GPIO expanders the running firmware found (null if not loaded)
	expander: ExpanderInfo | null;
};

export type SetProfilePinType = (
	profileIndex: number,
	pin: string,
	{ action, customButtonMask, customDpadMask }: MaskPayload,
) => void;

type Actions = {
	addProfile: () => void;
	copyBaseProfile: (profileIndex: number) => void;
	fetchProfiles: () => void;
	saveProfiles: () => Promise<object>;
	setProfileLabel: (profileIndex: number, profileLabel: string) => void;
	setProfilePin: SetProfilePinType;
	setExpanderPin: (
		profileIndex: number,
		expanderPin: number,
		mapping: MaskPayload,
	) => void;
	setPinInversionEnabled: (profileIndex: number, enabled: boolean) => void;
	togglePinInverted: (profileIndex: number, pin: number) => void;
	toggleProfileEnabled: (profileIndex: number) => void;
};

const INITIAL_STATE: State = {
	profiles: [
		// Profiles will be populated dynamically
	],
	loadingProfiles: false,
	expander: null,
};

const useProfilesStore = create<State & Actions>()((set, get) => ({
	...INITIAL_STATE,
	addProfile: () => {
		if (get().profiles.length < MAX_PROFILES) {
			set((state) => ({
				profiles: [
					...state.profiles,
					{
						...state.profiles[0],
						profileLabel: `Profile ${state.profiles.length + 1}`,
						enabled: true,
					},
				],
			}));
		}
	},
	fetchProfiles: async () => {
		set({ loadingProfiles: true });

		// TODO, unify baseProfile with other profiles when done in web api
		const baseProfile = await WebApi.getPinMappings();
		const profiles = await WebApi.getProfileOptions();
		const expanderData = await WebApi.getExpanderInputs();

		// expander pin mappings: profiles without their own use profile 1's
		const packed: PackedExpanderProfile[] = expanderData?.profiles ?? [];
		const baseExpanderPins = unpackExpanderPins(
			packed[0] ?? { custom: true, actions: [], buttonMasks: [] },
		);
		const withExpanderPins = (profile: PinsType, index: number) => ({
			...profile,
			expanderPins: packed[index]?.custom
				? unpackExpanderPins(packed[index])
				: baseExpanderPins.map((pin) => ({ ...pin })),
		});

		set((state) => ({
			...state,
			profiles: [baseProfile, ...profiles].map(withExpanderPins),
			expander: expanderData
				? {
						enabled: Boolean(expanderData.enabled),
						addresses: expanderData.addresses ?? [],
						inputPins: expanderData.inputPins ?? [],
						outputPins: expanderData.outputPins ?? [],
					}
				: null,
			loadingProfiles: false,
		}));
	},
	copyBaseProfile: (profileIndex) =>
		set((state) => ({
			...state,
			profiles: state.profiles.map((profile, index) =>
				index === profileIndex
					? {
							...profile,
							...state.profiles[0],
							profileLabel: profile.profileLabel,
						}
					: profile,
			),
		})),
	setProfilePin: (
		profileIndex,
		pin,
		{ action, customButtonMask = 0, customDpadMask = 0 },
	) =>
		set((state) => {
			const profiles = [...state.profiles];
			profiles[profileIndex] = {
				...profiles[profileIndex],
				[pin]: {
					action,
					customButtonMask,
					customDpadMask,
				},
			};
			return { profiles };
		}),
	setExpanderPin: (profileIndex, expanderPin, mapping) =>
		set((state) => {
			const profiles = [...state.profiles];
			const expanderPins = [...profiles[profileIndex].expanderPins];
			expanderPins[expanderPin] = { ...mapping };
			profiles[profileIndex] = { ...profiles[profileIndex], expanderPins };
			return { profiles };
		}),
	setProfileLabel: (profileIndex, profileLabel) =>
		set((state) => {
			const profiles = [...state.profiles];
			profiles[profileIndex] = { ...profiles[profileIndex], profileLabel };
			return { profiles };
		}),
	saveProfiles: async () => {
		const [baseProfile, ...profiles] = get().profiles;
		await WebApi.setPinMappings(omit(baseProfile, ['expanderPins']));
		const result = await WebApi.setProfileOptions(
			profiles.map((profile) => omit(profile, ['expanderPins'])),
		);
		// every saved profile keeps its own expander pin mappings
		if (get().expander) {
			await WebApi.setExpanderInputs({
				profiles: get().profiles.map(({ expanderPins }) =>
					packExpanderPins(expanderPins, true),
				),
			});
		}
		return result;
	},
	setPinInversionEnabled: (profileIndex, pinInversionEnabled) =>
		set((state) => {
			const profiles = [...state.profiles];
			profiles[profileIndex] = {
				...profiles[profileIndex],
				pinInversionEnabled,
			};
			return { profiles };
		}),
	togglePinInverted: (profileIndex, pin) =>
		set((state) => {
			const profiles = [...state.profiles];
			const invertedPins = profiles[profileIndex].invertedPins ?? [];
			profiles[profileIndex] = {
				...profiles[profileIndex],
				invertedPins: invertedPins.includes(pin)
					? invertedPins.filter((invertedPin) => invertedPin !== pin)
					: [...invertedPins, pin],
			};
			return { profiles };
		}),
	toggleProfileEnabled: (profileIndex) =>
		set((state) => {
			const profiles = [...state.profiles];
			profiles[profileIndex] = {
				...profiles[profileIndex],
				enabled: !profiles[profileIndex].enabled,
			};
			return { ...state, profiles };
		}),
}));

export default useProfilesStore;
