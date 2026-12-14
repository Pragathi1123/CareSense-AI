#ifndef SENSOR_MAX30205_H
#define SENSOR_MAX30205_H

#include <Wire.h>
#include "config.h"

#define MAX30205_I2C_ADDR 0x48
#define MAX30205_TEMP_REG 0x00

struct TempReading {
  bool initialized;
  bool valid;
  float temperatureC;
};

class CareSenseMax30205 {
private:
  bool ready = false;

public:
  bool begin() {
    Wire.beginTransmission(MAX30205_I2C_ADDR);
    ready = (Wire.endTransmission() == 0);
    return ready;
  }

  TempReading readTemperature() {
    TempReading out = { ready, false, 0.0f };
    if (!ready) return out;

    Wire.beginTransmission(MAX30205_I2C_ADDR);
    Wire.write(MAX30205_TEMP_REG);
    if (Wire.endTransmission(false) != 0) return out;

    Wire.requestFrom(MAX30205_I2C_ADDR, 2);
    if (Wire.available() < 2) return out;

    int16_t raw = (Wire.read() << 8) | Wire.read();
    float tempC = raw * 0.00390625f; // 1/256 °C resolution per MAX30205 datasheet

    if (tempC >= MIN_VALID_TEMP_C && tempC <= MAX_VALID_TEMP_C) {
      out.valid = true;
      out.temperatureC = tempC;
    }
    return out;
  }
};

#endif
