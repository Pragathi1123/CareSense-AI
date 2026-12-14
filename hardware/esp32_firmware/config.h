#ifndef CARESENSE_CONFIG_H
#define CARESENSE_CONFIG_H

// Hardware Pin Definitions (ESP32-WROOM-32)
#define I2C_SDA_PIN         21
#define I2C_SCL_PIN         22

// AD8232 ECG Module Pins (Battery-isolated patient front-end)
#define ECG_OUT_PIN         34  // ADC1_CH6 (input-only, safe while Wi-Fi active)
#define ECG_LO_PLUS_PIN     32
#define ECG_LO_MINUS_PIN    33

// Battery Voltage Divider Pin (LiPo 3.7V via 100k/100k divider)
#define BATTERY_ADC_PIN     35  // ADC1_CH7

// Sampling & Telemetry Cadence
#define VITALS_POST_MS      5000
#define ECG_SAMPLE_HZ       250
#define ECG_BATCH_SAMPLES   250 // 1-second window per POST
#define WIFI_RETRY_MS       5000

// Physiological Validity Bounds
#define MIN_VALID_IR_SIGNAL 50000
#define MIN_VALID_HR        25.0f
#define MAX_VALID_HR        240.0f
#define MIN_VALID_SPO2      60.0f
#define MAX_VALID_SPO2      100.0f
#define MIN_VALID_TEMP_C    30.0f
#define MAX_VALID_TEMP_C    44.0f

#endif
