#include "pcf8575.h"

#include <cstring>

void PCF8575::begin() {
    reset();
}

void PCF8575::reset(){
    send(initialValue);
}

void PCF8575::send(uint16_t value) {
    dataSent = value;
    uc[0] = ((dataSent >> 0) & 0x00FF);
    uc[1] = ((dataSent >> 8) & 0x00FF);
    i2c->write(address, uc, 2);
}

void PCF8575::write(uint16_t mask, uint16_t bits) {
    send((dataSent & ~mask) | (bits & mask));
}

uint16_t PCF8575::receive() {
    uint16_t value;
    read(value);
    return dataReceived;
}

bool PCF8575::read(uint16_t& value) {
    uint8_t readBytes[2];
    if (i2c->read(address, readBytes, 2) != 2)
        return false;
    dataReceived = ((readBytes[0] << 0) | (readBytes[1] << 8));
    value = dataReceived;
    return true;
}

void PCF8575::setPin(uint8_t pinNumber, uint8_t value) {
    if (pinNumber < 16) {
        if (value == 0) {
            dataSent &= ~(1 << pinNumber);
        } else {
            dataSent |= (1 << pinNumber);
        }
        send(dataSent);
    }
}

bool PCF8575::getPin(uint8_t pinNumber) {
    uint16_t value = receive();

    return (value & (1 << pinNumber)) > 0;
}