import { useContext, useEffect, useMemo, useState } from 'react';
import { MultiValue } from 'react-select';
import { Alert, Button, Col, Form, FormCheck, Row } from 'react-bootstrap';
import { useTranslation } from 'react-i18next';
import omit from 'lodash/omit';

import { AppContext } from '../Contexts/AppContext';
import Section from '../Components/Section';
import CustomSelect from '../Components/CustomSelect';
import WebApi from '../Services/WebApi';
import { getButtonLabels } from '../Data/Buttons';
import { BUTTON_ACTIONS } from '../Data/Pins';
import {
	getMultiValue,
	groupedOptions,
	OptionType,
	selectionToMapping,
} from '../Data/PinMappingOptions';
import useProfilesStore, {
	MAX_PROFILES,
	MaskPayload,
	PinsType,
} from '../Store/useProfilesStore';
import { NUM_INPUT_PINS } from '../Data/KeyMatrixSwitches';

const UNMAPPED: MaskPayload = {
	action: BUTTON_ACTIONS.NONE,
	customButtonMask: 0,
	customDpadMask: 0,
};

// Switch mappings travel packed, the way the firmware saves them:
// action + 10 in bits 0-7, the d-pad mask in bits 8-15, and the button mask apart.
type PackedProfile = {
	custom: boolean;
	actions: number[];
	buttonMasks: number[];
};

// Profile 1 always has its own mappings. Profiles 2-6 either have their own
// ("custom") or use profile 1's.
type MatrixProfile = {
	custom: boolean;
	mappings: MaskPayload[];
};

type KeyMatrixOptions = {
	enabled: boolean;
	settleMicros: number;
	rowDelayMicros: number;
	firstVirtualPin: number;
	rowPins: number[];
	colPins: number[];
	profiles: MatrixProfile[];
};

const unpackProfile = ({ custom, actions, buttonMasks }: PackedProfile) => ({
	custom,
	mappings: actions.map((packed, i) => ({
		action: (packed & 0xff) - 10,
		customDpadMask: (packed >> 8) & 0xff,
		customButtonMask: buttonMasks[i] ?? 0,
	})),
});

const packProfile = ({ custom, mappings }: MatrixProfile): PackedProfile => ({
	custom,
	actions: mappings.map(
		({ action, customDpadMask }) =>
			((action + 10) & 0xff) | ((customDpadMask & 0xff) << 8),
	),
	buttonMasks: mappings.map(({ customButtonMask }) => customButtonMask >>> 0),
});

type PinOption = {
	value: number;
	isDisabled: boolean;
};

const NUM_GPIOS = 30;

// GPIOs a row/column list can use: any GPIO that isn't reserved or given to
// another add-on (the matrix's own saved pins count as free), and isn't in the
// other list.
const getPinOptions = (
	basePins: PinsType | undefined,
	savedMatrixPins: number[],
	otherList: number[],
): PinOption[] =>
	Array.from({ length: NUM_GPIOS }, (_, pin) => {
		const mapping = basePins?.[
			`pin${String(pin).padStart(2, '0')}` as keyof PinsType
		] as MaskPayload | undefined;
		const taken =
			(mapping?.action === BUTTON_ACTIONS.RESERVED ||
				mapping?.action === BUTTON_ACTIONS.ASSIGNED_TO_ADDON) &&
			!savedMatrixPins.includes(pin);
		return { value: pin, isDisabled: taken || otherList.includes(pin) };
	});

// Typed pins: numbers split by commas or spaces ("16, 17 18").
const parseTypedPins = (text: string) =>
	text
		.split(/[\s,]+/)
		.filter((part) => /^\d+$/.test(part))
		.map((part) => parseInt(part, 10));

type PinListSelectProps = {
	inputId: string;
	prefix: string;
	pins: number[];
	pinOptions: PinOption[];
	placeholder: string;
	onChange: (pins: number[]) => void;
};

// An ordered list of GPIOs, picked from the dropdown or typed, like the
// button selects on the pin mapping page. Selection order is scan order.
const PinListSelect = ({
	inputId,
	prefix,
	pins,
	pinOptions,
	placeholder,
	onChange,
}: PinListSelectProps) => {
	const [input, setInput] = useState('');
	const { t } = useTranslation();

	const addTyped = (typed: number[]) => {
		const usable = typed.filter(
			(pin) =>
				pinOptions[pin] && !pinOptions[pin].isDisabled && !pins.includes(pin),
		);
		const added = usable.filter((pin, i) => usable.indexOf(pin) === i);
		if (added.length) onChange([...pins, ...added]);
	};

	return (
		<CustomSelect<PinOption, true>
			inputId={inputId}
			isMulti
			isClearable
			closeMenuOnSelect={false}
			placeholder={placeholder}
			options={pinOptions}
			value={pins.map(
				(pin) => pinOptions[pin] ?? { value: pin, isDisabled: false },
			)}
			getOptionValue={(option) => String(option.value)}
			getOptionLabel={(option) =>
				t('KeyMatrix:gpio-option', { pin: option.value })
			}
			formatOptionLabel={(option, { context }) =>
				context === 'value'
					? `${prefix}${pins.indexOf(option.value) + 1}: ${option.value}`
					: option.isDisabled && !pins.includes(option.value)
						? t('KeyMatrix:gpio-option-used', { pin: option.value })
						: t('KeyMatrix:gpio-option', { pin: option.value })
			}
			// typing "16" finds GPIO 16 (not 1 or 6)
			filterOption={(option, text) =>
				!text.trim() || String(option.value).startsWith(text.trim())
			}
			inputValue={input}
			// a space separates typed pins; don't let it pick the highlighted option
			onKeyDown={(event) => {
				if (event.key === ' ') event.preventDefault();
				if (event.key === ' ' && input) {
					addTyped(parseTypedPins(input));
					setInput('');
				}
			}}
			onInputChange={(text, { action }) => {
				if (action !== 'input-change') {
					if (action === 'input-blur') {
						addTyped(parseTypedPins(input));
						setInput('');
					}
					return;
				}
				// a comma or space finishes each typed pin
				const parts = text.split(/[\s,]+/);
				const last = parts.pop() ?? '';
				if (parts.length) addTyped(parseTypedPins(parts.join(',')));
				setInput(last);
			}}
			onChange={(selected: MultiValue<PinOption>) =>
				onChange(selected.map((option) => option.value))
			}
		/>
	);
};

// Same order the firmware uses: the row/column GPIOs' own pin bits first,
// then the pins above the real GPIOs.
const getSwitchPins = (
	rowPins: number[],
	colPins: number[],
	firstVirtualPin: number,
) => {
	const matrixPins = new Set([...rowPins, ...colPins]);
	const wanted = rowPins.length * colPins.length;
	const pins: number[] = [];
	for (let pin = 0; pin < NUM_INPUT_PINS && pins.length < wanted; pin++) {
		if (pin >= firstVirtualPin || matrixPins.has(pin)) pins.push(pin);
	}
	return pins;
};

const KeyMatrix = () => {
	const { t } = useTranslation();
	const { buttonLabels, updateUsedPins } = useContext(AppContext);
	const [options, setOptions] = useState<KeyMatrixOptions | null>(null);
	const [rowPins, setRowPins] = useState<number[]>([]);
	const [colPins, setColPins] = useState<number[]>([]);
	const [message, setMessage] = useState('');
	const [profileIndex, setProfileIndex] = useState(0);
	const { profiles: pinProfiles, fetchProfiles } = useProfilesStore();

	const { buttonLabelType, swapTpShareLabels } = buttonLabels;
	const buttonNames = omit(
		getButtonLabels(buttonLabelType, swapTpShareLabels),
		['label', 'value'],
	);

	useEffect(() => {
		fetchProfiles();
		WebApi.getKeyMatrixOptions().then((data) => {
			if (!data) return;
			const profiles: MatrixProfile[] = Array.from(
				{ length: MAX_PROFILES },
				(_, i) =>
					data.profiles?.[i]
						? unpackProfile(data.profiles[i])
						: { custom: i === 0, mappings: [] },
			);
			profiles[0].custom = true;
			setOptions({ ...data, profiles });
			setRowPins(data.rowPins);
			setColPins(data.colPins);
		});
	}, []);

	const firstVirtualPin = options?.firstVirtualPin ?? 0;
	const switchPins = useMemo(
		() =>
			firstVirtualPin > 0
				? getSwitchPins(rowPins, colPins, firstVirtualPin)
				: [],
		[rowPins, colPins, firstVirtualPin],
	);
	const savedMatrixPins = useMemo(
		() => (options ? [...options.rowPins, ...options.colPins] : []),
		[options?.rowPins, options?.colPins],
	);
	const rowOptions = useMemo(
		() => getPinOptions(pinProfiles[0], savedMatrixPins, colPins),
		[pinProfiles, savedMatrixPins, colPins],
	);
	const colOptions = useMemo(
		() => getPinOptions(pinProfiles[0], savedMatrixPins, rowPins),
		[pinProfiles, savedMatrixPins, rowPins],
	);

	if (!options) return null;

	const setProfile = (index: number, profile: MatrixProfile) => {
		const profiles = [...options.profiles];
		profiles[index] = profile;
		setOptions({ ...options, profiles });
	};

	const profile = options.profiles[profileIndex];
	// a profile without its own mappings shows (and starts from) profile 1's
	const shownMappings = profile.custom
		? profile.mappings
		: options.profiles[0].mappings;

	const setMapping = (index: number, mapping: MaskPayload) => {
		const mappings = [...shownMappings];
		while (mappings.length < index) mappings.push(UNMAPPED);
		mappings[index] = mapping;
		setProfile(profileIndex, { custom: true, mappings });
	};

	const getProfileName = (index: number) =>
		pinProfiles[index]?.profileLabel ||
		t('KeyMatrix:profile-option', { number: index + 1 });

	const getOptionLabel = (option: OptionType) => {
		const key = option.label?.split('BUTTON_PRESS_')?.pop();
		// Need to fallback as some button actions are not part of button names
		return (key && buttonNames[key]) || t(`Proto:GpioAction.${option.label}`);
	};

	const save = async () => {
		try {
			const response = await WebApi.setKeyMatrixOptions({
				...options,
				rowPins,
				colPins,
				profiles: options.profiles.map(packProfile),
			});
			if (response?.data?.error) {
				setMessage(response.data.error);
				return;
			}
			setOptions({ ...options, rowPins, colPins });
			setMessage(t('Common:saved-success-message'));
			updateUsedPins();
		} catch (error) {
			setMessage(t('Common:saved-error-message'));
		}
	};

	const rows = rowPins.length;
	const cols = colPins.length;

	return (
		<Section title={t('KeyMatrix:header-text')}>
			<div hidden={!options.enabled}>
				<div className="alert alert-info" role="alert">
					{t('KeyMatrix:sub-header-text')}
				</div>
				<p>{t('KeyMatrix:pin-note', { firstVirtual: firstVirtualPin })}</p>
				<Row className="mb-3">
					<Form.Group as={Col} sm={4}>
						<Form.Label htmlFor="KeyMatrixRowPins">
							{t('KeyMatrix:row-pins-label')}
						</Form.Label>
						<PinListSelect
							inputId="KeyMatrixRowPins"
							prefix="R"
							pins={rowPins}
							pinOptions={rowOptions}
							placeholder={t('KeyMatrix:pins-placeholder')}
							onChange={setRowPins}
						/>
					</Form.Group>
					<Form.Group as={Col} sm={4}>
						<Form.Label htmlFor="KeyMatrixColPins">
							{t('KeyMatrix:col-pins-label')}
						</Form.Label>
						<PinListSelect
							inputId="KeyMatrixColPins"
							prefix="C"
							pins={colPins}
							pinOptions={colOptions}
							placeholder={t('KeyMatrix:pins-placeholder')}
							onChange={setColPins}
						/>
					</Form.Group>
					<Form.Group as={Col} sm={2}>
						<Form.Label>{t('KeyMatrix:settle-label')}</Form.Label>
						<Form.Control
							size="sm"
							type="number"
							min={1}
							max={1000}
							value={options.settleMicros}
							onChange={(e) =>
								setOptions({
									...options,
									settleMicros: parseInt(e.target.value, 10) || 1,
								})
							}
						/>
					</Form.Group>
					<Form.Group as={Col} sm={2}>
						<Form.Label>{t('KeyMatrix:row-delay-label')}</Form.Label>
						<Form.Control
							size="sm"
							type="number"
							min={0}
							max={1000}
							value={options.rowDelayMicros}
							onChange={(e) =>
								setOptions({
									...options,
									rowDelayMicros: Math.max(
										0,
										parseInt(e.target.value, 10) || 0,
									),
								})
							}
						/>
					</Form.Group>
				</Row>
				<p className="text-secondary small">{t('KeyMatrix:pin-order-note')}</p>
				<p className="text-secondary small">{t('KeyMatrix:timing-note')}</p>
				<p>
					{switchPins.length < rows * cols
						? t('KeyMatrix:switch-count-capped', {
								rows,
								cols,
								wanted: rows * cols,
								count: switchPins.length,
							})
						: t('KeyMatrix:switch-count', {
								rows,
								cols,
								count: switchPins.length,
							})}
				</p>
				<Row className="mb-3 align-items-end">
					<Form.Group as={Col} sm={4}>
						<Form.Label>{t('KeyMatrix:profile-label')}</Form.Label>
						<Form.Select
							size="sm"
							value={profileIndex}
							onChange={(e) => setProfileIndex(parseInt(e.target.value, 10))}
						>
							{options.profiles.map((_, index) => (
								<option key={`matrix-profile-${index}`} value={index}>
									{getProfileName(index)}
									{pinProfiles[index] && !pinProfiles[index].enabled
										? ` (${t('KeyMatrix:profile-disabled')})`
										: ''}
								</option>
							))}
						</Form.Select>
					</Form.Group>
					{profileIndex > 0 && (
						<Col sm={8}>
							<FormCheck
								type="switch"
								id="KeyMatrixProfileCustom"
								label={t('KeyMatrix:profile-custom-label', {
									base: getProfileName(0),
								})}
								checked={profile.custom}
								onChange={() =>
									setProfile(profileIndex, {
										custom: !profile.custom,
										mappings: [...options.profiles[0].mappings],
									})
								}
							/>
						</Col>
					)}
				</Row>
				<div
					className="d-grid gap-2 mb-3"
					style={{
						gridTemplateColumns: 'repeat(auto-fill, minmax(14rem, 1fr))',
					}}
				>
					{switchPins.map((pin, index) => {
						const mapping = shownMappings[index] ?? UNMAPPED;
						return (
							<div
								key={`matrix-switch-${index}`}
								className="d-flex align-items-center gap-2"
							>
								<div className="flex-shrink-0 small" style={{ width: '5rem' }}>
									{t('KeyMatrix:switch-label', {
										row: Math.floor(index / cols) + 1,
										col: (index % cols) + 1,
									})}
									<br />
									<span className="text-secondary">
										{t('KeyMatrix:pin-label', { pin })}
									</span>
								</div>
								<div className="flex-grow-1">
									<CustomSelect
										inputId={`matrix-switch-${index}`}
										isClearable
										isMulti
										options={groupedOptions}
										value={getMultiValue(mapping)}
										getOptionLabel={getOptionLabel}
										onChange={(selected) =>
											setMapping(index, selectionToMapping(selected))
										}
									/>
								</div>
							</div>
						);
					})}
				</div>
			</div>
			<FormCheck
				label={t('Common:switch-enabled')}
				type="switch"
				id="KeyMatrixAddonButton"
				reverse
				isInvalid={false}
				checked={Boolean(options.enabled)}
				onChange={() => setOptions({ ...options, enabled: !options.enabled })}
			/>
			<Button type="button" onClick={save} className="mt-3">
				{t('KeyMatrix:save-label')}
			</Button>
			{message && (
				<Alert variant="secondary" className="mt-3">
					{message}
				</Alert>
			)}
		</Section>
	);
};

export default KeyMatrix;
