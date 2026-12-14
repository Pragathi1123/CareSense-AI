# CareSense AI — Intelligent Patient Monitoring & Early Warning System

**Tagline:** *See Beyond the Numbers. Detect Changes Earlier. Support Better Care.*

CareSense AI is a full-stack hospital monitoring, early warning, and wearable IoT telemetry platform combining:
- **ESP32 Wearable Hardware** (`MAX30102` pulse oximetry/HR, `AD8232` single-lead ECG, `MAX30205` clinical skin temperature, `SSD1306` OLED display)
- **Central Express + WebSocket + SQLite Backend** (`server.ts`, `server/`)
- **Data-Driven AI Risk Engine** (`server/aiEngine.ts`: individual rolling baselines, linear trend slopes, Z-scores, Isolation Forest anomaly scoring, and 5-part explainable clinical insights)
- **Role-Based & Assignment-Scoped Hospital Administration** (Administrator, Doctor, Nurse)

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure optional environment variables (see `.env.example`):
   - `ADMIN_PASSCODE` (optional override; if unset, CareSense AI presents a secure First-Run Administrator Setup screen)
   - `DEVICE_INGEST_KEY` (optional shared hardware lab ingestion key)
3. Start the full-stack server (port `3000`):
   ```bash
   npm run dev
   ```
4. Build for production:
   ```bash
   npm run build
   ```

## ESP32 Wearable Hardware Integration
Modular firmware and safety documentation are located in:
- `hardware/esp32_firmware/CareSense_Wearable.ino`
- `hardware/esp32_firmware/sensor_max30102.h`
- `hardware/esp32_firmware/sensor_ad8232.h`
- `hardware/esp32_firmware/sensor_max30205.h`
- `hardware/esp32_firmware/oled_display.h`
- `hardware/README.md` (BOM, pinout wiring diagram, electrical isolation safety instructions)

## Role-Based & Assignment-Based Access Control
- **Administrator:** Manages hospital blocks, wards, beds, doctor/nurse accounts, shift schedules (with overlap conflict checks), patient admissions/transfers/discharges, hardware device registration, and audit logs.
- **Doctor:** Views strictly assigned patients within authorized medical specializations and departments.
- **Nurse:** Selects from administrator-authorized wards, monitors ward patients, records bedside observations, acknowledges alerts, and logs explicit shift handovers.
