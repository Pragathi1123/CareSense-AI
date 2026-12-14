# CareSense AI — Wearable Patient Monitoring Hardware Guide

> **Mandatory Safety Notice**: This wearable prototype is strictly battery-powered (3.7 V LiPo) for electrical isolation during educational demonstrations. Never connect patient-attached ECG electrodes while the ESP32 is plugged into mains-powered USB equipment. Not a clinical diagnostic or emergency-monitoring device.

## 1. Bill of Materials (BOM)
1. **ESP32-WROOM-32 DevKit** (Wi-Fi + BLE MCU)
2. **MAX30102** Optical Pulse Oximeter & Heart Rate Sensor (finger-clip enclosure, 4-pin JST-SH removable cable)
3. **AD8232** Single-Lead ECG Front-End Module + 3-lead Ag/AgCl snap electrodes (RA, LA, RL)
4. **MAX30205** Clinical-Accuracy Human Body Temperature Sensor (±0.1°C, I2C)
5. **SSD1306 0.96" OLED** Display (128×64, I2C `0x3C`)
6. **3.7V 1200mAh LiPo Battery** + **TP4056** USB-C Charge/Protection Board + **MCP1700-3302E** 3.3V LDO
7. **Wrist Enclosure**: 3D-printed matte PETG wrist housing with OLED window, strain-relief grommet for removable finger sensor cable, and Velcro medical wrist strap.

## 2. ESP32 Pinout & Wiring Table

| Module | Signal | ESP32 Pin | Notes |
|---|---|---|---|
| **I2C Bus (MAX30102, MAX30205, OLED)** | SDA | GPIO 21 | 4.7 kΩ pull-ups to 3.3 V |
| **I2C Bus (MAX30102, MAX30205, OLED)** | SCL | GPIO 22 | 4.7 kΩ pull-ups to 3.3 V |
| **AD8232 ECG** | OUTPUT | GPIO 34 | ADC1 (works alongside Wi-Fi) |
| **AD8232 ECG** | LO+ | GPIO 32 | Lead-off positive detection |
| **AD8232 ECG** | LO- | GPIO 33 | Lead-off negative detection |
| **Battery Monitor** | VBAT_ADC | GPIO 35 | 100 kΩ / 100 kΩ divider from LiPo+ |
| **Power Rail** | 3.3V / GND | 3V3 / GND | Regulated 3.3V battery rail |

## 3. Firmware Setup & Registration
1. Log into CareSense AI as **Administrator** → **Device Management** → **Register Hardware Device**.
2. Copy the generated `device_api_key` (shown once).
3. Copy `hardware/esp32_firmware/secrets.h.example` to `secrets.h` and insert Wi-Fi credentials, server URL, `DEVICE_ID`, `PATIENT_ID`, and `DEVICE_API_KEY`.
4. Flash `CareSense_Wearable.ino` using Arduino IDE or PlatformIO (`SparkFun MAX3010x`, `Adafruit SSD1306`, `ArduinoJson`).
5. Disconnect USB programming cable and switch to **Battery Power** before placing finger clip or ECG electrodes on the test subject.
