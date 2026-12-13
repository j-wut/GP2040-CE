#ifndef _EXPANDERINPUTS_H_
#define _EXPANDERINPUTS_H_

#include <stdint.h>
#include "pico.h"
#include "types.h"
#include "config.pb.h"
#include "pcf8575.h"

/**
 * Input pins of I2C GPIO expander boards (PCF8575).
 *
 * Expanders are numbered from 1 in I2C address order (the lowest address found
 * is expander 1), and their pins are named E<expander>-<pin>: E1-0 to E1-15, E2-0...
 * An expander pin's index is (expander - 1) * 16 + pin.
 *
 * Like keyboard matrix switches, every expander input shows up to the rest of
 * the firmware as an input pin: it gets a bit of the 64-bit pin mask (Mask_t)
 * and is mapped per profile, debounced and used exactly like a real button pin.
 * Expander inputs take, in order:
 *   1. the bits above the real GPIOs that the keyboard matrix left free, then
 *   2. the bits of GPIOs that no profile maps to a button (I2C, LED, USB host
 *      and unused pins). Those GPIOs are left alone; only their bit is borrowed.
 * Inputs that find no free bit are not read.
 *
 * Expander output pins stay with the PCF8575 add-on.
 */

#define EXPANDER_PINS_PER_BOARD 16
#define EXPANDER_MAX_BOARDS 2
#define EXPANDER_MAX_PINS (EXPANDER_PINS_PER_BOARD * EXPANDER_MAX_BOARDS)

class ExpanderInputs {
public:
    static ExpanderInputs& getInstance() {
        static ExpanderInputs instance;
        return instance;
    }

    // Find the expanders and give their input pins bits of the pin mask. Call
    // after I2C is up and the keyboard matrix is set up.
    void setup();

    // Read the expander input pins. No-op when there is no expander.
    void scan();

    // Pressed expander inputs, as bits of their input pins.
    Mask_t getState() const { return state; }
    // Pressed expander input pins, by expander pin index.
    uint32_t getPressedExpanderPins() const { return pressedExpanderPins; }

    uint8_t getBoardCount() const { return boardCount; }
    PCF8575* getBoard(uint8_t board) { return board < boardCount ? boards[board] : nullptr; }
    // I2C address of expander N (counted from 0), or -1
    int32_t getBoardAddress(uint8_t board) const { return board < boardCount ? boardAddresses[board] : -1; }

    // Input pin of expander pin index N, or -1 (an output pin, no expander, or no free bit).
    int32_t getInputPin(uint32_t expanderPin) const {
        return expanderPin < EXPANDER_MAX_PINS ? inputPins[expanderPin] : -1;
    }
    // Every input pin bit the expanders use.
    Mask_t getInputPinMask() const { return inputPinMask; }
    // The bits below the real GPIO count that carry an expander input instead of their GPIO.
    Mask_t getBorrowedGpioMask() const { return inputPinMask & ((Mask_t{1} << NUM_BANK0_GPIOS) - 1); }

private:
    ExpanderInputs() {
        for (uint32_t i = 0; i < EXPANDER_MAX_PINS; i++) inputPins[i] = -1;
    }

    PCF8575* boards[EXPANDER_MAX_BOARDS] = {};
    uint8_t boardAddresses[EXPANDER_MAX_BOARDS] = {};
    uint8_t boardCount = 0;
    int8_t inputPins[EXPANDER_MAX_PINS];
    uint16_t boardInputPins[EXPANDER_MAX_BOARDS] = {};
    Mask_t inputPinMask = 0;
    Mask_t state = 0;
    uint32_t pressedExpanderPins = 0;
};

#endif
