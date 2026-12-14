#ifndef SENSOR_AD8232_H
#define SENSOR_AD8232_H

#include <Arduino.h>
#include "config.h"

struct EcgBatch {
  bool leadOff;
  int signalQuality;
  float samples[ECG_BATCH_SAMPLES];
  float estimatedHr;
};

class CareSenseAd8232 {
public:
  void begin() {
    pinMode(ECG_LO_PLUS_PIN, INPUT);
    pinMode(ECG_LO_MINUS_PIN, INPUT);
    analogReadResolution(12);
  }

  bool isLeadOff() {
    return (digitalRead(ECG_LO_PLUS_PIN) == 1) || (digitalRead(ECG_LO_MINUS_PIN) == 1);
  }

  EcgBatch captureWindow() {
    EcgBatch batch;
    batch.leadOff = isLeadOff();
    batch.estimatedHr = 0.0f;

    if (batch.leadOff) {
      batch.signalQuality = 0;
      for (int i = 0; i < ECG_BATCH_SAMPLES; i++) batch.samples[i] = 0.0f;
      return batch;
    }

    const unsigned long intervalUs = 1000000UL / ECG_SAMPLE_HZ;
    float mean = 0.0f;
    for (int i = 0; i < ECG_BATCH_SAMPLES; i++) {
      unsigned long t0 = micros();
      int raw = analogRead(ECG_OUT_PIN);
      // Convert 12-bit ADC [0..4095] to normalized mV-equivalent centered around 0
      float mv = ((float)raw / 4095.0f) * 3.3f - 1.65f;
      batch.samples[i] = mv;
      mean += mv;
      while ((micros() - t0) < intervalUs) { /* precision sample pacing */ }
    }
    mean /= ECG_BATCH_SAMPLES;

    // Simple baseline removal & R-peak threshold crossing count
    int peaks = 0;
    bool above = false;
    for (int i = 0; i < ECG_BATCH_SAMPLES; i++) {
      batch.samples[i] -= mean;
      if (batch.samples[i] > 0.45f && !above) {
        peaks++;
        above = true;
      } else if (batch.samples[i] < 0.20f) {
        above = false;
      }
    }
    batch.signalQuality = 90;
    batch.estimatedHr = peaks > 0 ? (float)peaks * 60.0f : 0.0f;
    return batch;
  }
};

#endif
