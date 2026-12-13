import {
	FormEvent,
	memo,
	useCallback,
	useContext,
	useEffect,
	useState,
} from 'react';
import { NavLink } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import {
	Alert,
	Button,
	Col,
	Form,
	FormCheck,
	Nav,
	OverlayTrigger,
	Row,
	Tab,
	Tooltip,
} from 'react-bootstrap';
import { Trans, useTranslation } from 'react-i18next';
import invert from 'lodash/invert';
import omit from 'lodash/omit';

import { AppContext } from '../Contexts/AppContext';
import useProfilesStore, {
	getProfilePins,
	MAX_PROFILES,
} from '../Store/useProfilesStore';

import Section from '../Components/Section';
import CustomSelect from '../Components/CustomSelect';
import CaptureButton from '../Components/CaptureButton';

import { getButtonLabels } from '../Data/Buttons';
import { BUTTON_ACTIONS, PinActionKeys } from '../Data/Pins';
import {
	getMultiValue,
	groupedOptions,
	isDisabled,
	OptionType,
	selectionToMapping,
} from '../Data/PinMappingOptions';
import './PinMapping.scss';
import { MultiValue, SingleValue } from 'react-select';
import InfoCircle from '../Icons/InfoCircle';
import WebApi from '../Services/WebApi';
import useLedsPreview from '../Hooks/useLedsPreview';
import { EXPANDER_PINS_PER_BOARD, expanderPinName } from '../Data/ExpanderPins';

const ProfileLabel = memo(function ProfileLabel({
	profileIndex,
}: {
	profileIndex: number;
}) {
	const { t } = useTranslation('');
	const setProfileLabel = useProfilesStore((state) => state.setProfileLabel);
	const profileLabel = useProfilesStore(
		(state) => state.profiles[profileIndex].profileLabel,
	);

	const onLabelChange = useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) =>
			setProfileLabel(
				profileIndex,
				event.target.value.replace(/[^\x20-\x7e]/g, ''),
			),
		[],
	);

	return (
		<div>
			<Form.Label>{t('PinMapping:profile-label-title')}</Form.Label>
			<Form.Control
				type="text"
				value={profileLabel}
				placeholder={t('PinMapping:profile-label-default', {
					profileNumber: profileIndex + 1,
				})}
				onChange={onLabelChange}
				maxLength={16}
				pattern="[\x20-\x7e]+"
			/>
			<Form.Text muted>{t('PinMapping:profile-label-description')}</Form.Text>
		</div>
	);
});

// GPIOs the keyboard matrix uses as row/column wires. They aren't inputs, so
// the pin mapping page doesn't show them. One request per page load.
let matrixWirePinsRequest: Promise<number[]> | null = null;
const useMatrixWirePins = () => {
	const [wirePins, setWirePins] = useState<number[]>([]);
	useEffect(() => {
		let active = true;
		if (!matrixWirePinsRequest)
			matrixWirePinsRequest = WebApi.getKeyMatrixOptions().then((data) =>
				data?.enabled ? [...(data.rowPins ?? []), ...(data.colPins ?? [])] : [],
			);
		matrixWirePinsRequest.then((pins) => active && setWirePins(pins));
		return () => {
			active = false;
		};
	}, []);
	return wirePins;
};

const PinSelectList = memo(function PinSelectList({
	profileIndex,
}: {
	profileIndex: number;
}) {
	const setProfilePin = useProfilesStore((state) => state.setProfilePin);
	const matrixWirePins = useMatrixWirePins();
	const { activateLedsOnId, turnOffLedTestModes } = useLedsPreview();
	const togglePinInverted = useProfilesStore(
		(state) => state.togglePinInverted,
	);
	const pins = useProfilesStore(
		useShallow((state) => getProfilePins(state.profiles[profileIndex])),
	);
	const pinInversionEnabled = useProfilesStore(
		(state) => state.profiles[profileIndex].pinInversionEnabled,
	);
	const invertedPins = useProfilesStore(
		(state) => state.profiles[profileIndex].invertedPins,
	);
	const { t } = useTranslation('');
	const { buttonLabels } = useContext(AppContext);
	const { buttonLabelType, swapTpShareLabels } = buttonLabels;
	const CURRENT_BUTTONS = getButtonLabels(buttonLabelType, swapTpShareLabels);
	const buttonNames = omit(CURRENT_BUTTONS, ['label', 'value']);

	const onChange = useCallback(
		(pin: string) =>
			(selected: MultiValue<OptionType> | SingleValue<OptionType>) =>
				setProfilePin(profileIndex, pin, selectionToMapping(selected)),
		[],
	);

	const getOptionLabel = useCallback(
		(option: OptionType) => {
			const labelKey = option.label?.split('BUTTON_PRESS_')?.pop();
			// Need to fallback as some button actions are not part of button names
			return (
				(labelKey && buttonNames[labelKey]) ||
				t(`Proto:GpioAction.${option.label}`)
			);
		},
		[buttonNames],
	);

	// pin keys are pin00, pin01...; matrix row/column wires are left out
	const shownPins = Object.entries(pins)
		.map(([pin, pinData]) => ({ pin, pinData, index: Number(pin.slice(3)) }))
		.filter(({ index }) => !matrixWirePins.includes(index));

	return (
		<div
			className="pin-grid gap-3 mt-2"
			style={{
				'--pin-count': Math.ceil(
					shownPins.length / (Object.entries(pins).length > 32 ? 4 : 2),
				),
			}}
		>
			{shownPins.map(({ pin, pinData, index }) => (
				<div key={`select-${index}`} className="d-flex align-items-center">
					<div
						className="d-flex flex-shrink-0 align-items-center gap-1"
						style={{ width: pinInversionEnabled ? '4.5rem' : '3.5rem' }}
					>
						{pinInversionEnabled && (
							<FormCheck
								className="mb-0"
								id={`invert-${profileIndex}-${pin}`}
								aria-label={t('PinMapping:pin-invert-label', { pin: index })}
								title={t('PinMapping:pin-invert-label', { pin: index })}
								checked={invertedPins?.includes(index) ?? false}
								disabled={isDisabled(pinData.action)}
								onChange={() => togglePinInverted(profileIndex, index)}
							/>
						)}
						<label>GP{index}</label>
					</div>
					<CustomSelect
						isClearable
						isMulti={!isDisabled(pinData.action)}
						options={groupedOptions}
						isDisabled={isDisabled(pinData.action)}
						getOptionLabel={getOptionLabel}
						onChange={onChange(pin)}
						value={getMultiValue(pinData)}
						onFocus={() => activateLedsOnId(index)}
						onBlur={turnOffLedTestModes}
					/>
				</div>
			))}
		</div>
	);
});

// GPIO expander pins (named E<expander>-<pin>), mapped per profile like GPIO pins.
// Only shown when the expander add-on is on.
const ExpanderPinSelectList = memo(function ExpanderPinSelectList({
	profileIndex,
}: {
	profileIndex: number;
}) {
	const { t } = useTranslation('');
	const expander = useProfilesStore((state) => state.expander);
	const setExpanderPin = useProfilesStore((state) => state.setExpanderPin);
	const expanderPins = useProfilesStore(
		(state) => state.profiles[profileIndex].expanderPins,
	);
	const { activateLedsOnId, turnOffLedTestModes } = useLedsPreview();
	const { buttonLabels } = useContext(AppContext);
	const { buttonLabelType, swapTpShareLabels } = buttonLabels;
	const CURRENT_BUTTONS = getButtonLabels(buttonLabelType, swapTpShareLabels);
	const buttonNames = omit(CURRENT_BUTTONS, ['label', 'value']);

	const getOptionLabel = useCallback(
		(option: OptionType) => {
			const labelKey = option.label?.split('BUTTON_PRESS_')?.pop();
			return (
				(labelKey && buttonNames[labelKey]) ||
				t(`Proto:GpioAction.${option.label}`)
			);
		},
		[buttonNames],
	);

	if (!expander?.enabled || !expanderPins) return null;

	const boards = expander.addresses;
	return (
		<>
			<hr />
			<h6>{t('PinMapping:expander-pins-title')}</h6>
			{boards.length === 0 && (
				<Form.Text muted>{t('PinMapping:expander-not-found')}</Form.Text>
			)}
			{boards.map((address, board) => (
				<div key={`expander-${board}`} className="mb-2">
					<Form.Text muted>
						{t('PinMapping:expander-board', {
							expander: board + 1,
							address: `0x${address.toString(16)}`,
						})}
					</Form.Text>
					<div
						className="pin-grid gap-3 mt-2"
						style={{
							'--pin-count': EXPANDER_PINS_PER_BOARD / 4,
							gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
						}}
					>
						{Array.from({ length: EXPANDER_PINS_PER_BOARD }, (_, pin) => {
							const index = board * EXPANDER_PINS_PER_BOARD + pin;
							const inputPin = expander.inputPins[index] ?? -1;
							const isOutput = expander.outputPins.includes(index);
							const unavailable = isOutput || inputPin < 0;
							return (
								<div
									key={`expander-select-${index}`}
									className="d-flex align-items-center"
								>
									<div
										className="d-flex flex-shrink-0 align-items-center gap-1"
										style={{ width: '3.5rem' }}
									>
										<label>{expanderPinName(index)}</label>
									</div>
									<CustomSelect
										isClearable
										isMulti={!unavailable}
										options={groupedOptions}
										isDisabled={unavailable}
										placeholder={
											isOutput
												? t('PinMapping:expander-pin-output')
												: inputPin < 0
													? t('PinMapping:expander-pin-no-bit')
													: undefined
										}
										getOptionLabel={getOptionLabel}
										onChange={(
											selected:
												| MultiValue<OptionType>
												| SingleValue<OptionType>,
										) =>
											setExpanderPin(
												profileIndex,
												index,
												selectionToMapping(selected),
											)
										}
										value={
											unavailable ? null : getMultiValue(expanderPins[index])
										}
										onFocus={() => inputPin >= 0 && activateLedsOnId(inputPin)}
										onBlur={turnOffLedTestModes}
									/>
								</div>
							);
						})}
					</div>
				</div>
			))}
		</>
	);
});

const PinSection = memo(function PinSection({
	profileIndex,
}: {
	profileIndex: number;
}) {
	const { t } = useTranslation('');
	const copyBaseProfile = useProfilesStore((state) => state.copyBaseProfile);
	const setProfilePin = useProfilesStore((state) => state.setProfilePin);
	const setExpanderPin = useProfilesStore((state) => state.setExpanderPin);
	const saveProfiles = useProfilesStore((state) => state.saveProfiles);
	const toggleProfileEnabled = useProfilesStore(
		(state) => state.toggleProfileEnabled,
	);
	const setPinInversionEnabled = useProfilesStore(
		(state) => state.setPinInversionEnabled,
	);
	const pinInversionEnabled = useProfilesStore(
		(state) => state.profiles[profileIndex].pinInversionEnabled,
	);
	const enabled = useProfilesStore(
		(state) => state.profiles[profileIndex].enabled,
	);
	const profileLabel =
		useProfilesStore((state) => state.profiles[profileIndex].profileLabel) ||
		t('PinMapping:profile-label-default', {
			profileNumber: profileIndex + 1,
		});

	const [activeProfile, setActiveProfile] = useState(0);

	const { updateUsedPins, buttonLabels, setLoading } = useContext(AppContext);
	const { buttonLabelType, swapTpShareLabels } = buttonLabels;
	const CURRENT_BUTTONS = getButtonLabels(buttonLabelType, swapTpShareLabels);
	const buttonNames = omit(CURRENT_BUTTONS, ['label', 'value']);

	const [saveMessage, setSaveMessage] = useState('');

	const handleSubmit = useCallback(async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		e.stopPropagation();
		try {
			await saveProfiles();
			updateUsedPins();
			setSaveMessage(t('Common:saved-success-message'));
		} catch (error) {
			setSaveMessage(t('Common:saved-error-message'));
		}
	}, []);

	useEffect(() => {
		async function getActiveProfile() {
			const { profileNumber } = await WebApi.getGamepadOptions(setLoading);
			setActiveProfile(profileNumber - 1);
		}
		getActiveProfile();
	}, []);

	return (
		<>
			<div className="alert alert-warning">
				<Trans ns="PinMapping" i18nKey="alert-text">
					Mapping buttons to pins that aren&apos;t connected or available can
					leave the device in non-functional state. To clear the invalid
					configuration go to the{' '}
					<NavLink to="/reset-settings">Reset Settings</NavLink> page.
				</Trans>
				<br />
				<br />
				{t(`PinMapping:profile-pins-warning`)}
			</div>
			<Section
				title={t('PinMapping:profile-pin-mapping-title', {
					profileLabel,
				})}
			>
				<Form onSubmit={handleSubmit}>
					<Row>
						<Col md={7}>
							<ProfileLabel profileIndex={profileIndex} />
						</Col>
						<Col className="order-first order-md-last">
							{profileIndex > 0 && (
								<FormCheck
									disabled={profileIndex === activeProfile}
									size={3}
									label={
										<OverlayTrigger
											overlay={
												<Tooltip>
													{profileIndex === activeProfile
														? t('PinMapping:profile-enabled-active-tooltip')
														: t('PinMapping:profile-enabled-tooltip')}
												</Tooltip>
											}
										>
											<div className="d-flex gap-1">
												<label>{t('Common:switch-enabled')} </label>
												<InfoCircle />
											</div>
										</OverlayTrigger>
									}
									type="switch"
									reverse
									checked={enabled}
									onChange={() => {
										toggleProfileEnabled(profileIndex);
									}}
								/>
							)}
							<FormCheck
								type="switch"
								reverse
								id={`pin-inversion-${profileIndex}`}
								checked={pinInversionEnabled ?? false}
								onChange={(e) =>
									setPinInversionEnabled(profileIndex, e.target.checked)
								}
								label={
									<OverlayTrigger
										overlay={
											<Tooltip>{t('PinMapping:pin-inversion-tooltip')}</Tooltip>
										}
									>
										<div className="d-flex gap-1">
											<label>{t('PinMapping:pin-inversion-label')}</label>
											<InfoCircle />
										</div>
									</OverlayTrigger>
								}
							/>
						</Col>
					</Row>
					<hr />

					<PinSelectList profileIndex={profileIndex} />
					<ExpanderPinSelectList profileIndex={profileIndex} />
					<div className="d-flex gap-3 my-3">
						<CaptureButton
							labels={Object.values(buttonNames)}
							onExpanderPin={(label, expanderPin) =>
								setExpanderPin(profileIndex, expanderPin, {
									action:
										BUTTON_ACTIONS[
											`BUTTON_PRESS_${invert(buttonNames)[
												label
											].toUpperCase()}` as PinActionKeys
										],
									customButtonMask: 0,
									customDpadMask: 0,
								})
							}
							onChange={(label, pin) =>
								setProfilePin(
									profileIndex,
									// Convert getHeldPins format to setPinMappings format
									pin < 10 ? `pin0${pin}` : `pin${pin}`,
									{
										// Maps current mode buttons to actions
										action:
											BUTTON_ACTIONS[
												`BUTTON_PRESS_${invert(buttonNames)[
													label
												].toUpperCase()}` as PinActionKeys
											],
										customButtonMask: 0,
										customDpadMask: 0,
									},
								)
							}
						/>
						{profileIndex > 0 && (
							<Button onClick={() => copyBaseProfile(profileIndex)}>
								{t(`PinMapping:profile-copy-base`)}
							</Button>
						)}
						<Button type="submit">{t('Common:button-save-label')}</Button>
					</div>
					{saveMessage && <Alert variant="info">{saveMessage}</Alert>}
				</Form>
			</Section>
		</>
	);
});

export default function PinMapping() {
	const fetchProfiles = useProfilesStore((state) => state.fetchProfiles);
	const addProfile = useProfilesStore((state) => state.addProfile);
	const profiles = useProfilesStore((state) => state.profiles);
	const loadingProfiles = useProfilesStore((state) => state.loadingProfiles);

	const [pressedPin, setPressedPin] = useState<number | string | null>(null);
	const { t } = useTranslation('');

	useEffect(() => {
		fetchProfiles();
	}, []);

	return (
		<Tab.Container defaultActiveKey="profile-0">
			<Row>
				<Col md={3}>
					{loadingProfiles && (
						<div className="d-flex justify-content-center">
							<span className="spinner-border"></span>
						</div>
					)}
					<Nav variant="pills" className="flex-column">
						{profiles.map(({ profileLabel, enabled }, index) => (
							<Nav.Item key={`profile-${index}`}>
								<Nav.Link eventKey={`profile-${index}`}>
									{profileLabel ||
										t('PinMapping:profile-label-default', {
											profileNumber: index + 1,
										})}

									{!enabled && index > 0 && (
										<span>{t('PinMapping:profile-disabled')}</span>
									)}
								</Nav.Link>
							</Nav.Item>
						))}
						{profiles.length !== MAX_PROFILES && (
							<Button
								type="button"
								className="mt-1"
								variant="outline"
								onClick={addProfile}
							>
								{t('PinMapping:profile-add-button')}
							</Button>
						)}
					</Nav>
					<hr />
					<p className="text-center">{t('PinMapping:sub-header-text')}</p>
					<div className="d-flex justify-content-center pb-3">
						<CaptureButton
							buttonLabel={t('PinMapping:pin-viewer')}
							labels={['']}
							onChange={(_, pin) => setPressedPin(pin)}
							onExpanderPin={(_, expanderPin) =>
								setPressedPin(expanderPinName(expanderPin))
							}
						/>
					</div>
					{pressedPin !== null && (
						<div className="alert alert-info mt-3">
							<strong>{t('PinMapping:pin-pressed', { pressedPin })}</strong>
						</div>
					)}
				</Col>
				<Col md={9}>
					<Tab.Content>
						{profiles.map((_, index) => (
							<Tab.Pane key={`profile-${index}`} eventKey={`profile-${index}`}>
								<PinSection profileIndex={index} />
							</Tab.Pane>
						))}
					</Tab.Content>
				</Col>
			</Row>
		</Tab.Container>
	);
}
