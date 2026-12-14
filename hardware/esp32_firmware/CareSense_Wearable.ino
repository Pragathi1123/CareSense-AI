#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include "config.h"
#include "secrets.h"
#include "sensor_max30102.h"
#include "sensor_ad8232.h"
#include "sensor_max30205.h"
#include "oled_display.h"

CareSenseMax30102 max30102;
CareSenseAd8232 ad8232;
CareSenseMax30205 max30205;
CareSenseOled oled;

unsigned long lastVitalsPost = 0;
unsigned long lastWifiAttempt = 0;

int readBatteryPercent() {
  int raw = analogRead(BATTERY_ADC_PIN);
  float voltage = ((float)raw / 4095.0f) * 3.3f * 2.0f; // 1:1 voltage divider
  int pct = (int)(((voltage - 3.3f) / (4.2f - 3.3f)) * 100.0f);
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return pct;
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;
  unsigned long now = millis();
  if (now - lastWifiAttempt < WIFI_RETRY_MS) return;
  lastWifiAttempt = now;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

bool postJson(const char* path, const String& body) {
  if (WiFi.status() != WL_CONNECTED) return false;
  HTTPClient http;
  String url = String(SERVER_BASE_URL) + path;
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_API_KEY);
  int code = http.POST(body);
  http.end();
  return (code >= 200 && code < 300);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);

  oled.begin();
  ad8232.begin();
  bool oxOk = max30102.begin();
  bool tmpOk = max30205.begin();

  Serial.printf("CareSense Wearable Boot | MAX30102:%d MAX30205:%d\n", oxOk, tmpOk);
  ensureWifiConnected();
}

void loop() {
  ensureWifiConnected();
  unsigned long now = millis();

  if (now - lastVitalsPost >= VITALS_POST_MS) {
    lastVitalsPost = now;

    Max30102Reading ox = max30102.readVitals();
    TempReading tp = max30205.readTemperature();
    EcgBatch ecg = ad8232.captureWindow();
    int batt = readBatteryPercent();

    const char* notice = "Live telemetry OK";
    if (!ox.initialized) notice = "Err: MAX30102 missing";
    else if (!ox.fingerPresent) notice = "Place finger clip";
    else if (ecg.leadOff) notice = "ECG leads off";

    oled.renderStatus(
      WiFi.status() == WL_CONNECTED,
      batt,
      ox.valid,
      ox.heartRate,
      ox.spo2,
      tp.valid,
      tp.temperatureC,
      notice
    );

    // Transmit ONLY validated real sensor values (never fabricate readings)
    if (ox.valid || tp.valid) {
      StaticJsonDocument<512> doc;
      doc["patient_id"] = PATIENT_ID;
      doc["device_id"] = DEVICE_ID;
      doc["sensor_type"] = "MAX30102+MAX30205";
      if (ox.valid) {
        doc["heart_rate"] = ox.heartRate;
        doc["spo2"] = ox.spo2;
      }
      if (tp.valid) {
        doc["temperature_c"] = tp.temperatureC;
      }
      doc["signal_quality"] = ox.valid ? ox.signalQuality : 40;
      doc["battery_pct"] = batt;

      String payload;
      serializeJson(doc, payload);
      postJson("/api/v1/patient/readings", payload);
    }

    // Transmit AD8232 ECG batch if electrodes are properly attached
    if (!ecg.leadOff) {
      DynamicJsonDocument ecgDoc(4096);
      ecgDoc["patient_id"] = PATIENT_ID;
      ecgDoc["device_id"] = DEVICE_ID;
      ecgDoc["sampling_rate_hz"] = ECG_SAMPLE_HZ;
      ecgDoc["lead_off"] = false;
      ecgDoc["signal_quality"] = ecg.signalQuality;
      if (ecg.estimatedHr > 0) ecgDoc["estimated_hr"] = ecg.estimatedHr;
      JsonArray arr = ecgDoc.createNestedArray("samples");
      for (int i = 0; i < ECG_BATCH_SAMPLES; i++) {
        arr.add(ecg.samples[i]);
      }
      String ecgPayload;
      serializeJson(ecgDoc, ecgPayload);
      postJson("/api/v1/patient/ecg", ecgPayload);
    }
  }
}
