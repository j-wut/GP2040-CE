import { BUTTON_ACTIONS } from './Pins';
import type { MaskPayload } from '../Store/useProfilesStore';

// I2C GPIO expander boards (PCF8575). Expanders are numbered from 1 in I2C
// address order and their pins are named E<expander>-<pin>: E1-0 to E1-15, E2-0...
// An expander pin's index is (expander - 1) * 16 + pin.
export const EXPANDER_PINS_PER_BOARD = 16;
export const EXPANDER_MAX_BOARDS = 2;
export const EXPANDER_MAX_PINS = EXPANDER_PINS_PER_BOARD * EXPANDER_MAX_BOARDS;

export const expanderPinName = (index: number) =>
	`E${Math.floor(index / EXPANDER_PINS_PER_BOARD) + 1}-${index % EXPANDER_PINS_PER_BOARD}`;

export const UNMAPPED_EXPANDER_PIN: MaskPayload = {
	action: BUTTON_ACTIONS.NONE,
	customButtonMask: 0,
	customDpadMask: 0,
};

// What the running firmware found: I2C address of each expander, and the input
// pin bit of every expander pin index (-1: output pin, no expander or no free bit).
export type ExpanderInfo = {
	enabled: boolean;
	addresses: number[];
	inputPins: number[];
	// expander pin indexes set as outputs
	outputPins: number[];
};

// Mappings travel packed, the way the firmware saves them: action + 10 in bits
// 0-7, the d-pad mask in bits 8-15, and the button mask apart.
export type PackedExpanderProfile = {
	custom: boolean;
	actions: number[];
	buttonMasks: number[];
};

export const unpackExpanderPins = ({
	actions,
	buttonMasks,
}: PackedExpanderProfile): MaskPayload[] =>
	Array.from({ length: EXPANDER_MAX_PINS }, (_, i) =>
		i < actions.length
			? {
					action: (actions[i] & 0xff) - 10,
					customDpadMask: (actions[i] >> 8) & 0xff,
					customButtonMask: buttonMasks[i] ?? 0,
				}
			: { ...UNMAPPED_EXPANDER_PIN },
	) as MaskPayload[];

export const packExpanderPins = (
	pins: MaskPayload[],
	custom: boolean,
): PackedExpanderProfile => ({
	custom,
	actions: pins.map(
		({ action, customDpadMask }) =>
			((action + 10) & 0xff) | ((customDpadMask & 0xff) << 8),
	),
	buttonMasks: pins.map(({ customButtonMask }) => customButtonMask >>> 0),
});
