import { useEffect, useState } from 'react';
import WebApi from '../Services/WebApi';

// Input pins the firmware tracks: the real GPIOs plus keyboard matrix switches.
export const NUM_INPUT_PINS = 64;

export type MatrixSwitch = {
	pin: number;
	row: number;
	col: number;
};

export const matrixSwitchName = ({ row, col }: MatrixSwitch) =>
	`R${row}C${col}`;

// one request per page load, shared by every user of the hooks
type KeyMatrixData = {
	enabled?: boolean;
	rowPins?: number[];
	colPins?: number[];
	switchPins?: number[];
} | null;
let optionsRequest: Promise<KeyMatrixData> | null = null;
const fetchOptions = () => {
	if (!optionsRequest) optionsRequest = WebApi.getKeyMatrixOptions();
	return optionsRequest;
};

let switchesRequest: Promise<MatrixSwitch[]> | null = null;
const fetchSwitches = () => {
	if (!switchesRequest) {
		switchesRequest = fetchOptions().then((data) => {
			if (!data?.enabled) return [];
			const cols = Math.max(1, data.colPins?.length ?? 1);
			const pins: number[] = data.switchPins ?? [];
			return pins.map((pin, index) => ({
				pin,
				row: Math.floor(index / cols) + 1,
				col: (index % cols) + 1,
			}));
		});
	}
	return switchesRequest;
};

// The keyboard matrix switches of the running firmware, with the input pin each
// one uses. Empty when the matrix is off.
export const useKeyMatrixSwitches = () => {
	const [switches, setSwitches] = useState<MatrixSwitch[]>([]);
	useEffect(() => {
		let active = true;
		fetchSwitches().then((result) => {
			if (active) setSwitches(result);
		});
		return () => {
			active = false;
		};
	}, []);
	return switches;
};

// Labels for the GPIOs the keyboard matrix uses as wires: R1, R2... for rows
// and C1, C2... for columns, by GPIO number. Empty when the matrix is off.
export const useKeyMatrixLineLabels = () => {
	const [labels, setLabels] = useState<{ [pin: number]: string }>({});
	useEffect(() => {
		let active = true;
		fetchOptions().then((data) => {
			if (!active || !data?.enabled) return;
			const result: { [pin: number]: string } = {};
			(data.rowPins ?? []).forEach((pin: number, i: number) => {
				result[pin] = `R${i + 1}`;
			});
			(data.colPins ?? []).forEach((pin: number, i: number) => {
				result[pin] = `C${i + 1}`;
			});
			setLabels(result);
		});
		return () => {
			active = false;
		};
	}, []);
	return labels;
};
