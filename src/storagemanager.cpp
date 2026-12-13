/*
 * SPDX-License-Identifier: MIT
 * SPDX-FileCopyrightText: Copyright (c) 2024 OpenStickCommunity (gp2040-ce.info)
 */

#include "storagemanager.h"

#include "BoardConfig.h"
#include "FlashPROM.h"
#include "drivermanager.h"
#include "eventmanager.h"
#include "peripheralmanager.h"
#include "hardware/gpio.h"
#include "config.pb.h"
#include "hardware/watchdog.h"
#include "CRC32.h"
#include "types.h"

// Check for saves
#include "ps4/PS4Driver.h"

#include "config_utils.h"

void Storage::init() {
	systemFlashSize = System::getPhysicalFlash(); // System Flash Size must be called once
	EEPROM.start();
	ConfigUtils::load(config);
}

/**
 * @brief Save the config, but only if it is safe to (as in USB host is not being used.)
 */
bool Storage::save()
{
	return save(false);
}

/**
 * @brief Save the config; if forcing a save is requested, or if USB host is not enabled, this will write to flash.
 */
bool Storage::save(const bool force) {
	// Conditions for saving:
	//   1. Force = True
	//   2. Input Mode NOT (PS4/PS5 with USB enabled)
	// Save will disconnect USB host, which is okay for gamepad and keyboard hosts
	if (!force &&
		PeripheralManager::getInstance().isUSBEnabled(0) &&
		(DriverManager::getInstance().getInputMode() == INPUT_MODE_PS4 ||
			DriverManager::getInstance().getInputMode() == INPUT_MODE_PS5) &&
		((PS4Driver*)DriverManager::getInstance().getDriver())->getDongleAuthRequired() == true ) {
		return false;
	}

	return ConfigUtils::save(config);
}

void Storage::ResetSettings()
{
	EEPROM.reset();
	watchdog_reboot(0, SRAM_END, 2000);
}

bool Storage::setProfile(const uint32_t profileNum)
{
	uint32_t profileCeiling = config.profileOptions.gpioMappingsSets_count + 1;
	
	// is this profile defined?
	if (profileNum >= 1 && profileNum <= profileCeiling) {
		// is this profile enabled?
		// profile 1 (core) is always enabled, others we must check
		if (profileNum == 1 || config.profileOptions.gpioMappingsSets[profileNum-2].enabled) {
			// Update the profile number - reinit will be triggered automatically in gp2040.cpp
			this->config.gamepadOptions.profileNumber = profileNum;
			return true;
		}
	}
	// if we get here, the requested profile doesn't exist or isn't enabled, so don't change it
	return false;
}

void Storage::nextProfile()
{
	uint32_t profileCeiling = config.profileOptions.gpioMappingsSets_count + 1;
	uint32_t requestedProfile = (this->config.gamepadOptions.profileNumber % profileCeiling) + 1;
	while (!setProfile(requestedProfile)) {
		// if the set failed, try again with the next in the sequence
		requestedProfile = (requestedProfile % profileCeiling) + 1;
	}
}
void Storage::previousProfile()
{
	uint32_t profileCeiling = config.profileOptions.gpioMappingsSets_count + 1;
	uint32_t requestedProfile = this->config.gamepadOptions.profileNumber > 1 ?
			config.gamepadOptions.profileNumber - 1 : profileCeiling;
	while (!setProfile(requestedProfile)) {
		// if the set failed, try again with the next in the sequence
		requestedProfile = requestedProfile > 1 ? requestedProfile - 1 : profileCeiling;
	}
}

/**
 * @brief Return the current profile label.
 */
char* Storage::currentProfileLabel() {
	if (this->config.gamepadOptions.profileNumber < 2 ||
		this->config.gamepadOptions.profileNumber > this->config.profileOptions.gpioMappingsSets_count + 1u)
		return this->config.gpioMappings.profileLabel;
	else
		return this->config.profileOptions.gpioMappingsSets[config.gamepadOptions.profileNumber-2].profileLabel;
}

void Storage::setInvertedPins(const GpioMappings& mappings)
{
	invertedPins = 0;
	if (!mappings.pinInversionEnabled)
		return;
	for (pb_size_t i = 0; i < mappings.invertedPins_count; i++) {
		const uint32_t pin = mappings.invertedPins[i];
		if (pin < NUM_BANK0_GPIOS && functionalPinMappings[pin].action > 0)
			invertedPins |= Mask_t{1} << pin;
	}
}

Mask_t Storage::getPressedGpios() const
{
	// real GPIOs are active low; matrix row/column GPIOs are wires, so their bits
	// (and the bits above the real GPIOs) carry the matrix switches instead. GPIO
	// expander inputs borrow free bits above the real GPIOs and of idle GPIOs.
	const KeyMatrix& matrix = KeyMatrix::getInstance();
	const ExpanderInputs& expander = ExpanderInputs::getInstance();
	const Mask_t directPins = ((Mask_t{1} << NUM_BANK0_GPIOS) - 1) &
		~(matrix.getMatrixGpioMask() | expander.getBorrowedGpioMask());
	return ((~gpio_get_all64() ^ invertedPins) & directPins) | matrix.getState() | expander.getState();
}

Mask_t Storage::getPressedGpioPins() const
{
	const Mask_t directPins = ((Mask_t{1} << NUM_BANK0_GPIOS) - 1) & ~KeyMatrix::getInstance().getMatrixGpioMask();
	return (~gpio_get_all64() ^ invertedPins) & directPins;
}

void Storage::setFunctionalPinMappings()
{
	GpioMappings* profile = nullptr;
	uint32_t profileCeiling = config.profileOptions.gpioMappingsSets_count + 1;

	if (config.gamepadOptions.profileNumber >= 2 &&
			config.gamepadOptions.profileNumber <= profileCeiling) {
		if (config.profileOptions.gpioMappingsSets[config.gamepadOptions.profileNumber-2].enabled) {
			profile = &config.profileOptions.gpioMappingsSets[config.gamepadOptions.profileNumber-2];
		}
	}
	GpioMappingInfo* alts = profile ? profile->pins : nullptr;
	activeKeyboardMapping = profile ? &profile->keyboardMapping : &config.keyboardMapping;

	for (Pin_t pin = 0; pin < (Pin_t)NUM_BANK0_GPIOS; pin++) {
		// assign the functional pin to the profile pin if:
		// 1: there was a profile to load
		// 2: the new action isn't RESERVED or ASSIGNED_TO_ADDON (profiles can't affect special addons)
		// 3: the old action isn't RESERVED or ASSIGNED_TO_ADDON (profiles can't affect special addons)
		// else use whatever is in the core mapping
		if (alts != nullptr &&
				alts[pin].action != GpioAction::RESERVED &&
				alts[pin].action != GpioAction::ASSIGNED_TO_ADDON &&
				this->config.gpioMappings.pins[pin].action != GpioAction::RESERVED &&
				this->config.gpioMappings.pins[pin].action != GpioAction::ASSIGNED_TO_ADDON) {
			functionalPinMappings[pin] = alts[pin];
		} else {
			functionalPinMappings[pin] = this->config.gpioMappings.pins[pin];
		}
	}
	setVirtualPinMappings(profile);
	setInvertedPins(profile ? *profile : config.gpioMappings);
}

/**
 * @brief keyboard matrix switches are input pins too. Each profile can map them;
 * a profile without its own switch mappings uses the base profile's.
 */
const GpioMappings& Storage::getKeyMatrixMappings(const GpioMappings* profile) const
{
	if (profile != nullptr && profile->matrixSwitchActions_count > 0 &&
			profile->matrixSwitchActions_count == profile->matrixSwitchButtonMasks_count)
		return *profile;
	return config.gpioMappings;
}

const GpioMappings& Storage::getExpanderMappings(const GpioMappings* profile) const
{
	if (profile != nullptr && profile->expanderPinActions_count > 0 &&
			profile->expanderPinActions_count == profile->expanderPinButtonMasks_count)
		return *profile;
	return config.gpioMappings;
}

void Storage::setVirtualPinMappings(const GpioMappings* profile)
{
	const GpioMappings& mappings = getKeyMatrixMappings(profile);
	const KeyMatrix& matrix = KeyMatrix::getInstance();

	for (Pin_t pin = (Pin_t)NUM_BANK0_GPIOS; pin < (Pin_t)NUM_INPUT_PINS; pin++) {
		functionalPinMappings[pin] = GpioMappingInfo GpioMappingInfo_init_zero;
		functionalPinMappings[pin].action = GpioAction::NONE;
	}
	for (uint32_t i = 0; i < matrix.getSwitchCount(); i++) {
		functionalPinMappings[matrix.getSwitchPin(i)] = unpackSwitchMapping(
			i < mappings.matrixSwitchActions_count ? mappings.matrixSwitchActions[i] : 0,
			i < mappings.matrixSwitchButtonMasks_count ? mappings.matrixSwitchButtonMasks[i] : 0);
	}

	// GPIO expander inputs, mapped like matrix switches
	const GpioMappings& expanderMappings = getExpanderMappings(profile);
	const ExpanderInputs& expander = ExpanderInputs::getInstance();
	for (uint32_t i = 0; i < EXPANDER_MAX_PINS; i++) {
		const int32_t pin = expander.getInputPin(i);
		if (pin < 0)
			continue;
		functionalPinMappings[pin] = unpackSwitchMapping(
			i < expanderMappings.expanderPinActions_count ? expanderMappings.expanderPinActions[i] : 0,
			i < expanderMappings.expanderPinButtonMasks_count ? expanderMappings.expanderPinButtonMasks[i] : 0);
	}
}

/**
 * @brief constructs a temporary pin-mapping in order to correctly initialize GPIO pins before
 * selecting input mode at boot
 */
void Storage::setBootModeFunctionalPinMappings()
{
	BootModeOptions& bootModeOptions = getBootModeOptions();
	if (!bootModeOptions.enabled) {
		return;
	}
	// Relying on the assumption that all profiles share same set of RESERVED/ASSIGNED_TO_ADDON pins
	GpioMappingInfo* pins = getGpioMappings().pins;

	Mask_t mask = getBootModeMask(bootModeOptions.webConfigPinMask, bootModeOptions.webConfigPinMaskHigh) |
		getBootModeMask(bootModeOptions.usbModePinMask, bootModeOptions.usbModePinMaskHigh);
	for (size_t i = 0; i < bootModeOptions.inputModeMappings_count; i++) {
		const InputModeMapping& mapping = bootModeOptions.inputModeMappings[i];
		if (mapping.pinMask == -1) {
			continue;
		}
		mask |= getBootModeMask(mapping.pinMask, mapping.pinMaskHigh);
	}

	// keyboard matrix switches and GPIO expander inputs can be part of a boot combo too
	const KeyMatrix& matrix = KeyMatrix::getInstance();
	Mask_t switchPins = ExpanderInputs::getInstance().getInputPinMask();
	for (uint32_t i = 0; i < matrix.getSwitchCount(); i++) {
		switchPins |= Mask_t{1} << matrix.getSwitchPin(i);
	}
	for (Pin_t pin = 0; pin < (Pin_t)NUM_BANK0_GPIOS; pin++) {
		const bool isSwitch = (switchPins >> pin) & 1;
		if ((isSwitch ||
			 (pins[pin].action != GpioAction::RESERVED &&
			  pins[pin].action != GpioAction::ASSIGNED_TO_ADDON)) &&
			((mask >> pin) & 1))
		{
			// Just setting an arbitrary non-zero action
			functionalPinMappings[pin].action = GpioAction::BUTTON_PRESS_A1;
		}
	}
	for (Pin_t pin = (Pin_t)NUM_BANK0_GPIOS; pin < (Pin_t)NUM_INPUT_PINS; pin++) {
		functionalPinMappings[pin].action = ((mask & switchPins) >> pin) & 1
			? GpioAction::BUTTON_PRESS_A1 : GpioAction::NONE;
	}
	setInvertedPins(getGpioMappings());
}

void Storage::SetGamepad(Gamepad * newpad)
{
	gamepad = newpad;
}

Gamepad * Storage::GetGamepad()
{
	return gamepad;
}

void Storage::SetProcessedGamepad(Gamepad * newpad)
{
	processedGamepad = newpad;
}

Gamepad * Storage::GetProcessedGamepad()
{
	return processedGamepad;
}
