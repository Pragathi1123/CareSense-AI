#ifndef SENSOR_MAX30102_H
#define SENSOR_MAX30102_H

#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
#include "spo2_algorithm.h"
#include "config.h"

struct Max30102Reading {
  bool initialized;
  bool fingerPresent;
  bool valid;
  float heartRate;
  float spo2;
  int signalQuality;
};

class CareSenseMax30102 {
private:
  MAX30105 particleSensor;
  bool ready = false;
  uint32_t irBuffer[100];
  uint32_t redBuffer[100];

public:
  bool begin() {
    if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
      ready = false;
      return false;
    }
    particleSensor.setup(60, 4, 2, 100, 411, 4096);
    ready = true;
    return true;
  }

  Max30102Reading readVitals() {
    Max30102Reading out = { ready, false, false, 0.0f, 0.0f, 0 };
    if (!ready) return out;

    uint32_t irVal = particleSensor.getIR();
    if (irVal < MIN_VALID_IR_SIGNAL) {
      out.fingerPresent = false;
      out.signalQuality = 0;
      return out;
    }
    out.fingerPresent = true;

    for (byte i = 0; i < 100; i++) {
      while (!particleSensor.available()) {
        particleSensor.check();
      }
      redBuffer[i] = particleSensor.getRed();
      irBuffer[i] = particleSensor.getIR();
      particleSensor.nextSample();
    }

    int32_t spo2Val = 0;
    int8_t validSPO2 = 0;
    int32_t hrVal = 0;
    int8_t validHR = 0;

    maxim_heart_rate_and_oxygen_saturation(
      irBuffer, 100, redBuffer, &spo2Val, &validSPO2, &hrVal, &validHR
    );

    if (validHR && validSPO2 &&
        hrVal >= MIN_VALID_HR && hrVal <= MAX_VALID_HR &&
        spo2Val >= MIN_VALID_SPO2 && spo2Val <= MAX_VALID_SPO2) {
      out.valid = true;
      out.heartRate = (float)hrVal;
      out.spo2 = (float)spo2Val;
      out.signalQuality = 92;
    } else {
      out.valid = false;
      out.signalQuality = 35;
    }
    return out;
  }
};

#endif
