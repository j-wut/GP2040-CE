#include "addons/i2c_gpio_pcf8575.h"
#include "expanderinputs.h"
#include "storagemanager.h"
#include "helper.h"
#include "config.pb.h"

// Expander input pins are input pins of the firmware (see expanderinputs.h),
// mapped on the pin mapping page. This add-on drives the output pins.
bool PCF8575Addon::available() {
    const PCF8575Options& options = Storage::getInstance().getAddonOptions().pcf8575Options;
    const uint32_t pinCount = (uint32_t)ExpanderInputs::getInstance().getBoardCount() * EXPANDER_PINS_PER_BOARD;
    if (!options.enabled)
        return false;
    for (uint32_t i = 0; i < options.pins_count && i < pinCount; i++) {
        const GpioMappingInfo& pin = options.pins[i];
        if (pin.direction == GpioDirection::GPIO_DIRECTION_OUTPUT && pin.action > 0)
            return true;
    }
    return false;
}

void PCF8575Addon::setup() {
    const PCF8575Options& options = Storage::getInstance().getAddonOptions().pcf8575Options;
    const uint32_t pinCount = (uint32_t)ExpanderInputs::getInstance().getBoardCount() * EXPANDER_PINS_PER_BOARD;
    for (uint32_t i = 0; i < options.pins_count && i < pinCount; i++) {
        const GpioMappingInfo& pin = options.pins[i];
        if (pin.direction == GpioDirection::GPIO_DIRECTION_OUTPUT && pin.action > 0)
            pinRef.emplace(i, pin);
    }
}

// true while the gamepad has the output pin's button pressed
static bool isPressed(const Gamepad* gamepad, GpioAction action) {
    switch (action) {
        case GpioAction::BUTTON_PRESS_UP:    return gamepad->state.dpad & GAMEPAD_MASK_UP;
        case GpioAction::BUTTON_PRESS_DOWN:  return gamepad->state.dpad & GAMEPAD_MASK_DOWN;
        case GpioAction::BUTTON_PRESS_LEFT:  return gamepad->state.dpad & GAMEPAD_MASK_LEFT;
        case GpioAction::BUTTON_PRESS_RIGHT: return gamepad->state.dpad & GAMEPAD_MASK_RIGHT;
        case GpioAction::BUTTON_PRESS_B1:    return gamepad->state.buttons & GAMEPAD_MASK_B1;
        case GpioAction::BUTTON_PRESS_B2:    return gamepad->state.buttons & GAMEPAD_MASK_B2;
        case GpioAction::BUTTON_PRESS_B3:    return gamepad->state.buttons & GAMEPAD_MASK_B3;
        case GpioAction::BUTTON_PRESS_B4:    return gamepad->state.buttons & GAMEPAD_MASK_B4;
        case GpioAction::BUTTON_PRESS_L1:    return gamepad->state.buttons & GAMEPAD_MASK_L1;
        case GpioAction::BUTTON_PRESS_R1:    return gamepad->state.buttons & GAMEPAD_MASK_R1;
        case GpioAction::BUTTON_PRESS_L2:    return gamepad->state.buttons & GAMEPAD_MASK_L2;
        case GpioAction::BUTTON_PRESS_R2:    return gamepad->state.buttons & GAMEPAD_MASK_R2;
        case GpioAction::BUTTON_PRESS_S1:    return gamepad->state.buttons & GAMEPAD_MASK_S1;
        case GpioAction::BUTTON_PRESS_S2:    return gamepad->state.buttons & GAMEPAD_MASK_S2;
        case GpioAction::BUTTON_PRESS_L3:    return gamepad->state.buttons & GAMEPAD_MASK_L3;
        case GpioAction::BUTTON_PRESS_R3:    return gamepad->state.buttons & GAMEPAD_MASK_R3;
        case GpioAction::BUTTON_PRESS_A1:    return gamepad->state.buttons & GAMEPAD_MASK_A1;
        case GpioAction::BUTTON_PRESS_A2:    return gamepad->state.buttons & GAMEPAD_MASK_A2;
        default:                             return false;
    }
}

void PCF8575Addon::process()
{
    const Gamepad * gamepad = Storage::getInstance().GetGamepad();
    ExpanderInputs& expanders = ExpanderInputs::getInstance();

    // outputs are active low. Only output pins are written, so input pins stay
    // high (readable) and pins other features drive keep their state.
    uint16_t values[EXPANDER_MAX_BOARDS] = {};
    uint16_t masks[EXPANDER_MAX_BOARDS] = {};
    for (const auto& pin : pinRef) {
        const uint8_t board = pin.first / EXPANDER_PINS_PER_BOARD;
        const uint16_t bit = 1u << (pin.first % EXPANDER_PINS_PER_BOARD);
        masks[board] |= bit;
        if (!isPressed(gamepad, pin.second.action))
            values[board] |= bit;
    }
    // one bus write per expander, and only when one of its outputs changes
    for (uint8_t b = 0; b < expanders.getBoardCount(); b++) {
        if (masks[b] != 0 && values[b] != lastSent[b]) {
            expanders.getBoard(b)->write(masks[b], values[b]);
            lastSent[b] = values[b];
        }
    }
}
