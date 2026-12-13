import { useCallback, useContext, useEffect, useState } from 'react';

import { AppContext } from '../Contexts/AppContext';
import useExpansionPinStore from '../Store/useExpansionPinStore';

import { useTranslation } from 'react-i18next';
import { Alert, Button, FormCheck, Row } from 'react-bootstrap';
import * as yup from 'yup';
import invert from 'lodash/invert';
import omit from 'lodash/omit';

import Section from '../Components/Section';
import CustomSelect from '../Components/CustomSelect';

import { getButtonLabels } from '../Data/Buttons';
import './PCF8575.scss';

import {
	BUTTON_ACTIONS,
	PIN_DIRECTIONS,
	PinActionValues,
	PinDirectionValues,
} from '../Data/Pins';
import { AddonPropTypes } from '../Pages/AddonsConfigPage';

// Only provide gamepad inputs for now
const SELECTABLE_BUTTON_ACTIONS = [
	-10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
];

const isSelectable = (value) => SELECTABLE_BUTTON_ACTIONS.includes(value);

export const pcf8575Scheme = {
	PCF8575AddonEnabled: yup
		.number()
		.required()
		.label('PCF8575 IO Add-On Enabled'),
};

export const pcf8575State = {
	PCF8575AddonEnabled: 0,
};

const getOption = (foo, actionId) => {
	return {
		label: invert(BUTTON_ACTIONS)[actionId],
		value: actionId,
	};
};

const getPinDirection = (dir) => ({
	label: invert(PIN_DIRECTIONS)[dir],
	value: dir,
});

const pinDirections = Object.entries(PIN_DIRECTIONS).map(([key, value]) => ({
	label: key,
	value,
}));

const options = Object.entries(BUTTON_ACTIONS)
	.filter(([, value]) => isSelectable(value))
	.map(([key, value]) => ({
		label: key,
		value,
	}));

type ExpansionPinsFormTypes = {
	savePins: () => void;
	pins: {
		[key: string]: [
			{
				[key: string]: {
					option: PinActionValues;
					direction: PinDirectionValues;
				};
			},
		];
	};
	setPinAction: (
		expansion: string,
		index: number,
		pin: string,
		action: PinActionValues,
	) => void;
	setPinDirection: (
		expansion: string,
		index: number,
		pin: string,
		dir: PinDirectionValues,
	) => void;
	expansionType: string;
};

const ExpansionPinsForm = ({
	savePins,
	pins,
	setPinAction,
	setPinDirection,
	expansionType,
}: ExpansionPinsFormTypes) => {
	const { buttonLabels } = useContext(AppContext);
	const [saveMessage, setSaveMessage] = useState('');

	const { buttonLabelType, swapTpShareLabels } = buttonLabels;
	const CURRENT_BUTTONS = getButtonLabels(buttonLabelType, swapTpShareLabels);
	const buttonNames = omit(CURRENT_BUTTONS, ['label', 'value']);
	const { t } = useTranslation('');

	const handleSave = async (e) => {
		e.preventDefault();
		e.stopPropagation();
		try {
			await savePins();
			setSaveMessage(t('Common:saved-success-message'));
		} catch (error) {
			setSaveMessage(t('Common:saved-error-message'));
		}
	};
	return (
		<div>
			<p className="text-muted">{t('PCF8575:input-pins-note')}</p>
			{pins[expansionType].map((boardPins, board) => (
				<div key={`expander-${board}`}>
					<h6 className="mt-3">
						{t('PCF8575:expander-title', { expander: board + 1 })}
					</h6>
					<div className="pin-grid-PCF8575 gap-3 mt-2">
						{Object.entries(boardPins).map(([pin, pinData], index) => (
							<div
								key={`select-${board}-${index}`}
								className="d-flex align-items-center gap-2"
							>
								<div className="d-flex flex-shrink-0" style={{ width: '3rem' }}>
									<label
										htmlFor={`${board}-${pin}`}
									>{`E${board + 1}-${index}`}</label>
								</div>
								<div className="w-20">
									<CustomSelect
										inputId={`pinMode${board}-${pin}`}
										isSearchable={false}
										isClearable={false}
										options={pinDirections}
										value={getPinDirection(pinData.direction)}
										getOptionLabel={(option) =>
											t(`Proto:GpioDirection.${option.label}`)
										}
										onChange={(change) =>
											setPinDirection(
												expansionType,
												board,
												pin,
												change?.value === undefined ? -10 : change.value, // On clear set to -10
											)
										}
									/>
								</div>
								{pinData.direction === PIN_DIRECTIONS.GPIO_DIRECTION_OUTPUT ? (
									<CustomSelect
										inputId={`${board}-${pin}`}
										isClearable
										isSearchable
										options={options}
										value={getOption(pinData, pinData.option)}
										isDisabled={!isSelectable(pinData.option)}
										getOptionLabel={(option) => {
											const labelKey = option.label
												.split('BUTTON_PRESS_')
												.pop();
											// Need to fallback as some button actions are not part of button names
											return (
												(labelKey && buttonNames[labelKey]) ||
												t(`Proto:GpioAction.${option.label}`)
											);
										}}
										onChange={(change) =>
											setPinAction(
												expansionType,
												board,
												pin,
												change?.value === undefined ? -10 : change.value, // On clear set to -10
											)
										}
									/>
								) : (
									<span className="text-muted small">
										{t('PCF8575:input-pin-mapped')}
									</span>
								)}
							</div>
						))}
					</div>
				</div>
			))}
			<Button type="button" onClick={handleSave} className="my-4">
				{t('Common:button-save-label')}
			</Button>
			{saveMessage && <Alert variant="secondary">{saveMessage}</Alert>}
		</div>
	);
};

const PCF8575 = ({ values, handleChange, handleCheckbox }: AddonPropTypes) => {
	const { getAvailablePeripherals } = useContext(AppContext);
	const { fetchPins, pins, savePins, setPinAction, setPinDirection } =
		useExpansionPinStore();
	const { t } = useTranslation();

	const expansionType = 'pcf8575';

	useEffect(() => {
		fetchPins();
	}, []);

	const saveAll = useCallback(() => {
		savePins();
	}, [savePins]);

	return (
		<Section
			title={
				<a
					href="https://gp2040-ce.info/add-ons/pcf8575-io-expander"
					target="_blank"
					className="text-reset text-decoration-none"
				>
					{t('PCF8575:header-text')}
				</a>
			}
		>
			<div
				id="PCF8575AddonOptions"
				hidden={!(values.PCF8575AddonEnabled && getAvailablePeripherals('i2c'))}
			>
				<Row className="mb-2">
					<ExpansionPinsForm
						pins={pins}
						expansionType={expansionType}
						savePins={saveAll}
						setPinAction={setPinAction}
						setPinDirection={setPinDirection}
					/>
				</Row>
			</div>
			<FormCheck
				label={t('Common:switch-enabled')}
				type="switch"
				id="PCF8575AddonButton"
				reverse
				isInvalid={false}
				checked={Boolean(values.PCF8575AddonEnabled)}
				onChange={(e) => {
					handleCheckbox('PCF8575AddonEnabled');
					handleChange(e);
				}}
			/>
		</Section>
	);
};

export default PCF8575;
