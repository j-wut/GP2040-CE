#include "expanderinputs.h"
#include "keymatrix.h"
#include "storagemanager.h"
#include "peripheralmanager.h"

void ExpanderInputs::setup() {
    const PCF8575Options& options = Storage::getInstance().getAddonOptions().pcf8575Options;

    for (uint32_t i = 0; i < EXPANDER_MAX_PINS; i++) inputPins[i] = -1;
    for (uint32_t b = 0; b < EXPANDER_MAX_BOARDS; b++) boardInputPins[b] = 0;
    inputPinMask = 0;
    state = 0;
    pressedExpanderPins = 0;

    if (!options.enabled)
        return;

    // find the expanders, lowest I2C address first: that one is expander 1
    if (boardCount == 0) {
        PCF8575 probe;
        for (uint8_t address : probe.getDeviceAddresses()) {
            if (boardCount >= EXPANDER_MAX_BOARDS)
                break;
            PeripheralI2CScanResult result = PeripheralManager::getInstance().scanForI2CDevice({address});
            if (result.address < 0)
                continue;
            PCF8575* pcf = new PCF8575();
            pcf->setAddress(result.address);
            pcf->setI2C(PeripheralManager::getInstance().getI2C(result.block));
            // all pins high: inputs read, outputs idle (the PCF8575 has no direction register)
            pcf->begin();
            boardAddresses[boardCount] = result.address;
            boards[boardCount++] = pcf;
        }
    }
    if (boardCount == 0)
        return;

    // bits the keyboard matrix already uses
    const KeyMatrix& matrix = KeyMatrix::getInstance();
    Mask_t usedBits = matrix.getMatrixGpioMask();
    for (uint32_t i = 0; i < matrix.getSwitchCount(); i++)
        usedBits |= Mask_t{1} << matrix.getSwitchPin(i);

    // a GPIO is idle when no profile maps it to a button
    const GpioMappings& base = Storage::getInstance().getGpioMappings();
    const ProfileOptions& profiles = Storage::getInstance().getProfileOptions();
    const auto isIdleGpio = [&](uint32_t pin) -> bool {
        if (pin < base.pins_count && base.pins[pin].action > 0)
            return false;
        for (pb_size_t p = 0; p < profiles.gpioMappingsSets_count; p++) {
            const GpioMappings& profile = profiles.gpioMappingsSets[p];
            if (pin < profile.pins_count && profile.pins[pin].action > 0)
                return false;
        }
        return true;
    };

    // free bits: above the real GPIOs first, then the bits of idle GPIOs
    uint8_t freeBits[NUM_INPUT_PINS];
    uint32_t freeCount = 0;
    for (uint32_t pin = NUM_BANK0_GPIOS; pin < NUM_INPUT_PINS; pin++)
        if (!(usedBits & (Mask_t{1} << pin))) freeBits[freeCount++] = (uint8_t)pin;
    for (uint32_t pin = 0; pin < NUM_BANK0_GPIOS; pin++)
        if (!(usedBits & (Mask_t{1} << pin)) && isIdleGpio(pin)) freeBits[freeCount++] = (uint8_t)pin;

    uint32_t nextBit = 0;
    const uint32_t pinCount = (uint32_t)boardCount * EXPANDER_PINS_PER_BOARD;
    for (uint32_t i = 0; i < pinCount && i < options.pins_count && nextBit < freeCount; i++) {
        if (options.pins[i].direction != GpioDirection::GPIO_DIRECTION_INPUT)
            continue;
        inputPins[i] = (int8_t)freeBits[nextBit++];
        inputPinMask |= Mask_t{1} << inputPins[i];
        boardInputPins[i / EXPANDER_PINS_PER_BOARD] |= 1u << (i % EXPANDER_PINS_PER_BOARD);
    }
}

void ExpanderInputs::scan() {
    Mask_t pressed = 0;
    uint32_t pressedPins = 0;
    for (uint8_t b = 0; b < boardCount; b++) {
        if (boardInputPins[b] == 0)
            continue;
        uint16_t levels;
        // a bus error or unplugged board reads as nothing pressed
        if (!boards[b]->read(levels))
            continue;
        // inputs are active low, like the GPIO buttons
        const uint16_t boardPressed = ~levels & boardInputPins[b];
        pressedPins |= (uint32_t)boardPressed << (b * EXPANDER_PINS_PER_BOARD);
    }
    for (uint32_t pins = pressedPins; pins != 0; pins &= pins - 1)
        pressed |= Mask_t{1} << inputPins[__builtin_ctz(pins)];
    pressedExpanderPins = pressedPins;
    state = pressed;
}
