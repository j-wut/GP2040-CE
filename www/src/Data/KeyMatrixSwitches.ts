import { useEffect, useState } from 'react';
import WebApi from '../Services/WebApi';

// Input pins the firmware tracks: the real GPIOs plus keyboard matrix switches.
export const NUM_INPUT_PINS = 64;

export type MatrixSwitch = {
	// switch number from 0, row by row
	index: number;
	pin: number;
	row: number;
	col: number;
};

// Matrix switches are named M1, M2, ... row by row; real GPIOs are GP0, GP1, ...
export const matrixSwitchName = ({ index }: Pick<MatrixSwitch, 'index'>) =>
	`M${index + 1}`;

export type KeyMatrixInfo = {
	switches: MatrixSwitch[];
	// GPIOs used as matrix rows and columns: wires, not inputs
	wirePins: number[];
};

const NO_MATRIX: KeyMatrixInfo = { switches: [], wirePins: [] };

// one request per page load, shared by every user of the hook
let matrixRequest: Promise<KeyMatrixInfo> | null = null;
const fetchMatrix = () => {
	if (!matrixRequest) {
		matrixRequest = WebApi.getKeyMatrixOptions().then((data) => {
			if (!data?.enabled) return NO_MATRIX;
			const cols = Math.max(1, data.colPins?.length ?? 1);
			const pins: number[] = data.switchPins ?? [];
			return {
				switches: pins.map((pin, index) => ({
					index,
					pin,
					row: Math.floor(index / cols) + 1,
					col: (index % cols) + 1,
				})),
				wirePins: [...(data.rowPins ?? []), ...(data.colPins ?? [])],
			};
		});
	}
	return matrixRequest;
};

// The keyboard matrix switches of the running firmware, with the input pin each
// one uses, and the row/column GPIOs. Empty when the matrix is off.
export const useKeyMatrix = () => {
	const [matrix, setMatrix] = useState<KeyMatrixInfo>(NO_MATRIX);
	useEffect(() => {
		let active = true;
		fetchMatrix().then((result) => {
			if (active) setMatrix(result);
		});
		return () => {
			active = false;
		};
	}, []);
	return matrix;
};
