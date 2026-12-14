import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = process.env.CARESENSE_DB_PATH
  ? path.resolve(process.env.CARESENSE_DB_PATH)
  : path.join(dataDir, 'caresense.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('admin', 'doctor', 'nurse')),
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS hospital_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      specialty_focus TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      block_id INTEGER NOT NULL,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      ward_type TEXT NOT NULL DEFAULT 'General',
      bed_capacity INTEGER NOT NULL DEFAULT 6,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (block_id) REFERENCES hospital_blocks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS beds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ward_id INTEGER NOT NULL,
      bed_number TEXT NOT NULL,
      is_occupied INTEGER NOT NULL DEFAULT 0,
      UNIQUE(ward_id, bed_number),
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL,
      doctor_code TEXT UNIQUE NOT NULL,
      specializations TEXT NOT NULL, -- JSON array of authorized specializations
      primary_specialization TEXT NOT NULL,
      assigned_block_id INTEGER,
      department TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_block_id) REFERENCES hospital_blocks(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS nurses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL,
      nurse_code TEXT UNIQUE NOT NULL,
      assigned_block_id INTEGER,
      default_shift TEXT NOT NULL DEFAULT 'Morning',
      duty_status TEXT NOT NULL DEFAULT 'On Duty',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_block_id) REFERENCES hospital_blocks(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS nurse_ward_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nurse_id INTEGER NOT NULL,
      ward_id INTEGER NOT NULL,
      is_primary INTEGER NOT NULL DEFAULT 0,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(nurse_id, ward_id),
      FOREIGN KEY (nurse_id) REFERENCES nurses(id) ON DELETE CASCADE,
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS nurse_shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nurse_id INTEGER NOT NULL,
      ward_id INTEGER NOT NULL,
      shift_type TEXT NOT NULL CHECK(shift_type IN ('Morning', 'Evening', 'Night', 'Custom')),
      shift_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Scheduled' CHECK(status IN ('Scheduled', 'Active', 'Completed', 'Cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (nurse_id) REFERENCES nurses(id) ON DELETE CASCADE,
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT UNIQUE NOT NULL,
      mrn TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      contact_phone TEXT DEFAULT '',
      emergency_contact TEXT DEFAULT '',
      primary_condition TEXT NOT NULL,
      block_id INTEGER,
      ward_id INTEGER,
      bed_id INTEGER,
      assigned_doctor_id INTEGER,
      assigned_nurse_id INTEGER,
      admission_date TEXT NOT NULL DEFAULT (datetime('now')),
      admission_status TEXT NOT NULL DEFAULT 'Admitted' CHECK(admission_status IN ('Admitted', 'Discharged', 'Transferred')),
      monitoring_status TEXT NOT NULL DEFAULT 'Offline' CHECK(monitoring_status IN ('Stable', 'Attention', 'Urgent', 'Offline')),
      is_simulated INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (block_id) REFERENCES hospital_blocks(id) ON DELETE SET NULL,
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE SET NULL,
      FOREIGN KEY (bed_id) REFERENCES beds(id) ON DELETE SET NULL,
      FOREIGN KEY (assigned_doctor_id) REFERENCES doctors(id) ON DELETE SET NULL,
      FOREIGN KEY (assigned_nurse_id) REFERENCES nurses(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS patient_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT NOT NULL,
      from_ward_id INTEGER,
      to_ward_id INTEGER,
      from_bed_id INTEGER,
      to_bed_id INTEGER,
      from_doctor_id INTEGER,
      to_doctor_id INTEGER,
      reason TEXT NOT NULL,
      transferred_by_user_id INTEGER,
      transferred_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT UNIQUE NOT NULL,
      device_type TEXT NOT NULL DEFAULT 'CareSense Wearable ESP32-v1',
      patient_id TEXT,
      ward_id INTEGER,
      firmware_version TEXT NOT NULL DEFAULT '1.4.2',
      battery_pct INTEGER DEFAULT 100,
      signal_quality INTEGER DEFAULT 100,
      sensors_available TEXT NOT NULL DEFAULT '["MAX30102","AD8232","MAX30205"]',
      connection_status TEXT NOT NULL DEFAULT 'Offline' CHECK(connection_status IN ('Connected', 'Degraded', 'Offline')),
      last_seen_at TEXT,
      api_key_hash TEXT NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE SET NULL,
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS vital_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      sensor_type TEXT NOT NULL,
      heart_rate REAL,
      spo2 REAL,
      temperature_c REAL,
      systolic_bp REAL,
      diastolic_bp REAL,
      signal_quality INTEGER DEFAULT 100,
      data_quality_note TEXT DEFAULT 'Valid',
      is_simulated INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ecg_recordings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      sampling_rate_hz INTEGER NOT NULL DEFAULT 250,
      samples_json TEXT NOT NULL,
      lead_off INTEGER NOT NULL DEFAULT 0,
      signal_quality INTEGER NOT NULL DEFAULT 100,
      estimated_hr REAL,
      rhythm_note TEXT DEFAULT 'Sinus rhythm waveform trace — non-diagnostic hardware capture',
      is_simulated INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_code TEXT UNIQUE NOT NULL,
      patient_id TEXT NOT NULL,
      device_id TEXT,
      severity TEXT NOT NULL CHECK(severity IN ('Informational', 'Attention', 'Urgent')),
      title TEXT NOT NULL,
      triggering_metrics TEXT NOT NULL,
      explanation TEXT NOT NULL,
      baseline_comparison TEXT NOT NULL,
      recommended_review TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'Rule+AI',
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Acknowledged', 'Escalated', 'Resolved')),
      acknowledged_by_user_id INTEGER,
      acknowledged_at TEXT,
      resolved_by_user_id INTEGER,
      resolved_at TEXT,
      resolution_note TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_insights (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('observation', 'statistical_anomaly', 'risk_indicator', 'clinician_confirmed')),
      severity TEXT NOT NULL CHECK(severity IN ('Informational', 'Attention', 'Urgent')),
      parameters_involved TEXT NOT NULL,
      what_changed TEXT NOT NULL,
      baseline_comparison TEXT NOT NULL,
      why_generated TEXT NOT NULL,
      review_guidance TEXT NOT NULL,
      anomaly_score REAL NOT NULL DEFAULT 0,
      z_score_max REAL NOT NULL DEFAULT 0,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS nursing_observations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT NOT NULL,
      author_user_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      note_type TEXT NOT NULL DEFAULT 'Observation',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shift_handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ward_id INTEGER NOT NULL,
      outgoing_nurse_id INTEGER,
      outgoing_nurse_name TEXT NOT NULL,
      incoming_nurse_id INTEGER,
      incoming_nurse_name TEXT NOT NULL,
      summary_notes TEXT NOT NULL,
      pending_tasks TEXT NOT NULL,
      unacknowledged_alerts_count INTEGER NOT NULL DEFAULT 0,
      device_issues_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Resolved')),
      resolved_by_name TEXT,
      resolved_at TEXT,
      resolution_note TEXT,
      handover_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_username TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_readings_patient_time ON vital_readings(patient_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ecg_patient_time ON ecg_recordings(patient_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_patient_status ON alerts(patient_id, status);
    CREATE INDEX IF NOT EXISTS idx_patients_ward ON patients(ward_id);
    CREATE INDEX IF NOT EXISTS idx_patients_doctor ON patients(assigned_doctor_id);
    CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at DESC);
  `);

  // Safe migration for existing databases created prior to handover resolution tracking
  const handoverCols = (db.prepare(`PRAGMA table_info(shift_handovers)`).all() as { name: string }[]).map((c) => c.name);
  if (!handoverCols.includes('status')) {
    db.exec(`ALTER TABLE shift_handovers ADD COLUMN status TEXT NOT NULL DEFAULT 'Pending'`);
  }
  if (!handoverCols.includes('resolved_by_name')) {
    db.exec(`ALTER TABLE shift_handovers ADD COLUMN resolved_by_name TEXT`);
  }
  if (!handoverCols.includes('resolved_at')) {
    db.exec(`ALTER TABLE shift_handovers ADD COLUMN resolved_at TEXT`);
  }
  if (!handoverCols.includes('resolution_note')) {
    db.exec(`ALTER TABLE shift_handovers ADD COLUMN resolution_note TEXT`);
  }

  seedHospitalInfrastructure();
}

function seedHospitalInfrastructure(): void {
  const blockCount = db.prepare('SELECT COUNT(*) as c FROM hospital_blocks').get() as { c: number };
  if (blockCount.c > 0) return;

  const insertBlock = db.prepare('INSERT INTO hospital_blocks (code, name, specialty_focus) VALUES (?, ?, ?)');
  const insertWard = db.prepare('INSERT INTO wards (block_id, code, name, ward_type, bed_capacity) VALUES (?, ?, ?, ?, ?)');
  const insertBed = db.prepare('INSERT INTO beds (ward_id, bed_number, is_occupied) VALUES (?, ?, ?)');

  const blocks = [
    {
      code: 'BLK-A',
      name: 'Block A — Cardiology',
      specialty: 'Cardiology',
      wards: [
        { code: 'CW-1', name: 'Cardiac Ward 1', type: 'Step-Down', beds: 6 },
        { code: 'CW-2', name: 'Cardiac Ward 2', type: 'Telemetry', beds: 6 },
        { code: 'C-ICU', name: 'Cardiac ICU', type: 'ICU', beds: 4 },
      ],
    },
    {
      code: 'BLK-B',
      name: 'Block B — Neurology',
      specialty: 'Neurology',
      wards: [
        { code: 'NW-1', name: 'Neurology Ward 1', type: 'Telemetry', beds: 6 },
        { code: 'N-ICU', name: 'Neuro ICU', type: 'ICU', beds: 4 },
      ],
    },
    {
      code: 'BLK-C',
      name: 'Block C — Pulmonology',
      specialty: 'Pulmonology',
      wards: [
        { code: 'PW-1', name: 'Pulmonary Ward 1', type: 'Respiratory', beds: 6 },
        { code: 'R-ICU', name: 'Respiratory ICU', type: 'ICU', beds: 4 },
      ],
    },
    {
      code: 'BLK-D',
      name: 'Block D — General Medicine',
      specialty: 'General Medicine',
      wards: [
        { code: 'GW-1', name: 'General Ward 1', type: 'General', beds: 8 },
      ],
    },
  ];

  const wardIdByCode: Record<string, number> = {};
  const blockIdByCode: Record<string, number> = {};

  const tx = db.transaction(() => {
    for (const b of blocks) {
      const bRes = insertBlock.run(b.code, b.name, b.specialty);
      const bId = Number(bRes.lastInsertRowid);
      blockIdByCode[b.code] = bId;
      for (const w of b.wards) {
        const wRes = insertWard.run(bId, w.code, w.name, w.type, w.beds);
        const wId = Number(wRes.lastInsertRowid);
        wardIdByCode[w.code] = wId;
        for (let i = 1; i <= w.beds; i++) {
          insertBed.run(wId, `${w.code}-B${String(i).padStart(2, '0')}`, 0);
        }
      }
    }

    // Seed isolated demonstration patients (explicitly marked is_simulated = 1)
    const demoPatients = [
      {
        patient_id: 'SIM-P001',
        mrn: 'MRN-DEMO-1001',
        full_name: 'Arthur Pendelton',
        age: 64,
        gender: 'Male',
        contact_phone: '+1-555-0141',
        emergency_contact: 'Claire Pendelton (+1-555-0142)',
        condition: 'Post-operative Atrial Fibrillation Monitoring',
        blockCode: 'BLK-A',
        wardCode: 'CW-1',
        bedNum: 'CW-1-B01',
        status: 'Stable',
        device: 'SIM-ESP32-01',
        baseHr: 74,
        baseSpo2: 98,
        baseTemp: 36.7,
        baseSys: 124,
        baseDia: 78,
      },
      {
        patient_id: 'SIM-P002',
        mrn: 'MRN-DEMO-1002',
        full_name: 'Elena Rostova',
        age: 58,
        gender: 'Female',
        contact_phone: '+1-555-0155',
        emergency_contact: 'Viktor Rostov (+1-555-0156)',
        condition: 'Acute Coronary Syndrome Observation',
        blockCode: 'BLK-A',
        wardCode: 'C-ICU',
        bedNum: 'C-ICU-B01',
        status: 'Urgent',
        device: 'SIM-ESP32-02',
        baseHr: 112,
        baseSpo2: 91,
        baseTemp: 37.9,
        baseSys: 148,
        baseDia: 92,
      },
      {
        patient_id: 'SIM-P003',
        mrn: 'MRN-DEMO-1003',
        full_name: 'Marcus Vance',
        age: 71,
        gender: 'Male',
        contact_phone: '+1-555-0168',
        emergency_contact: 'Hannah Vance (+1-555-0169)',
        condition: 'COPD Exacerbation & Nocturnal Hypoxemia',
        blockCode: 'BLK-C',
        wardCode: 'PW-1',
        bedNum: 'PW-1-B01',
        status: 'Attention',
        device: 'SIM-ESP32-03',
        baseHr: 92,
        baseSpo2: 92.5,
        baseTemp: 37.4,
        baseSys: 134,
        baseDia: 84,
      },
      {
        patient_id: 'SIM-P004',
        mrn: 'MRN-DEMO-1004',
        full_name: 'Priya Nair',
        age: 46,
        gender: 'Female',
        contact_phone: '+1-555-0174',
        emergency_contact: 'Rohan Nair (+1-555-0175)',
        condition: 'Post-Ischemic Stroke Telemetry',
        blockCode: 'BLK-B',
        wardCode: 'NW-1',
        bedNum: 'NW-1-B01',
        status: 'Stable',
        device: 'SIM-ESP32-04',
        baseHr: 68,
        baseSpo2: 99,
        baseTemp: 36.6,
        baseSys: 118,
        baseDia: 74,
      },
      {
        patient_id: 'SIM-P005',
        mrn: 'MRN-DEMO-1005',
        full_name: 'David Morales',
        age: 53,
        gender: 'Male',
        contact_phone: '+1-555-0182',
        emergency_contact: 'Sofia Morales (+1-555-0183)',
        condition: 'Sepsis Recovery & Fever Surveillance',
        blockCode: 'BLK-D',
        wardCode: 'GW-1',
        bedNum: 'GW-1-B01',
        status: 'Offline',
        device: 'SIM-ESP32-05',
        baseHr: 80,
        baseSpo2: 97,
        baseTemp: 36.9,
        baseSys: 122,
        baseDia: 79,
      },
    ];

    const insertPatient = db.prepare(`
      INSERT INTO patients (
        patient_id, mrn, full_name, age, gender, contact_phone, emergency_contact,
        primary_condition, block_id, ward_id, bed_id, monitoring_status, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const insertDevice = db.prepare(`
      INSERT INTO devices (
        device_id, device_type, patient_id, ward_id, firmware_version,
        battery_pct, signal_quality, connection_status, last_seen_at, api_key_hash, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const insertReading = db.prepare(`
      INSERT INTO vital_readings (
        patient_id, device_id, sensor_type, heart_rate, spo2, temperature_c,
        systolic_bp, diastolic_bp, signal_quality, data_quality_note, is_simulated, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const insertEcg = db.prepare(`
      INSERT INTO ecg_recordings (
        patient_id, device_id, sampling_rate_hz, samples_json, lead_off,
        signal_quality, estimated_hr, rhythm_note, is_simulated, recorded_at
      ) VALUES (?, ?, 250, ?, 0, ?, ?, ?, 1, ?)
    `);

    const now = Date.now();
    for (const p of demoPatients) {
      const bId = blockIdByCode[p.blockCode];
      const wId = wardIdByCode[p.wardCode];
      const bed = db.prepare('SELECT id FROM beds WHERE ward_id = ? AND bed_number = ?').get(wId, p.bedNum) as { id: number };
      db.prepare('UPDATE beds SET is_occupied = 1 WHERE id = ?').run(bed.id);

      insertPatient.run(
        p.patient_id, p.mrn, p.full_name, p.age, p.gender,
        p.contact_phone, p.emergency_contact, p.condition,
        bId, wId, bed.id, p.status
      );

      const isOffline = p.status === 'Offline';
      const lastSeen = isOffline
        ? new Date(now - 25 * 60 * 1000).toISOString()
        : new Date(now - 5 * 1000).toISOString();

      insertDevice.run(
        p.device,
        'CareSense Wearable ESP32-WROOM (SIMULATED)',
        p.patient_id,
        wId,
        '1.4.2-demo',
        isOffline ? 14 : 84,
        isOffline ? 0 : 96,
        isOffline ? 'Offline' : 'Connected',
        lastSeen,
        'SIMULATED_DEVICE_NO_HARDWARE_KEY'
      );

      // Generate 24 historical points over past 2 hours (every 5 min)
      for (let i = 23; i >= 0; i--) {
        const ts = new Date(now - i * 5 * 60 * 1000 - (isOffline ? 25 * 60 * 1000 : 0)).toISOString();
        const drift = p.patient_id === 'SIM-P002' ? (23 - i) * 1.4 : p.patient_id === 'SIM-P003' ? (23 - i) * 0.45 : 0;
        const spo2Drift = p.patient_id === 'SIM-P002' ? -(23 - i) * 0.25 : p.patient_id === 'SIM-P003' ? -(23 - i) * 0.16 : 0;
        const hrBase = p.patient_id === 'SIM-P002' ? 78 : p.patient_id === 'SIM-P003' ? 82 : p.baseHr;
        const spo2Base = p.patient_id === 'SIM-P002' ? 97 : p.patient_id === 'SIM-P003' ? 96 : p.baseSpo2;

        const hr = Math.round((hrBase + drift + Math.sin(i * 0.7) * 2.5) * 10) / 10;
        const spo2 = Math.min(100, Math.round((spo2Base + spo2Drift + Math.cos(i * 0.5) * 0.4) * 10) / 10);
        const temp = Math.round((p.baseTemp + (p.patient_id === 'SIM-P002' ? (23 - i) * 0.04 : 0) + Math.sin(i * 0.4) * 0.1) * 10) / 10;
        const sys = Math.round(p.baseSys + (p.patient_id === 'SIM-P002' ? (23 - i) * 0.7 : 0));
        const dia = Math.round(p.baseDia + (p.patient_id === 'SIM-P002' ? (23 - i) * 0.3 : 0));

        insertReading.run(
          p.patient_id,
          p.device,
          'MAX30102+MAX30205+BP',
          hr,
          spo2,
          temp,
          sys,
          dia,
          isOffline ? 68 : 96,
          'SIMULATED DATA — Demonstration Stream',
          ts
        );
      }

      // Generate a realistic PQRST synthetic demo ECG trace for simulated patients
      const ecgSamples: number[] = [];
      const beatPeriod = Math.round((60 / p.baseHr) * 250);
      for (let s = 0; s < 500; s++) {
        const phase = (s % beatPeriod) / beatPeriod;
        let val = 0;
        if (phase > 0.12 && phase < 0.2) val = 0.15 * Math.sin(((phase - 0.12) / 0.08) * Math.PI); // P wave
        else if (phase >= 0.24 && phase < 0.26) val = -0.18; // Q
        else if (phase >= 0.26 && phase < 0.30) val = 1.25 * Math.sin(((phase - 0.26) / 0.04) * Math.PI); // R
        else if (phase >= 0.30 && phase < 0.33) val = -0.32; // S
        else if (phase >= 0.42 && phase < 0.56) val = 0.28 * Math.sin(((phase - 0.42) / 0.14) * Math.PI); // T
        val += (Math.sin(s * 0.3) * 0.02);
        ecgSamples.push(Math.round(val * 1000) / 1000);
      }
      insertEcg.run(
        p.patient_id,
        p.device,
        JSON.stringify(ecgSamples),
        isOffline ? 0 : 95,
        p.baseHr,
        'SIMULATED DEMO WAVEFORM — For demonstration only; not a clinical cardiac diagnosis',
        lastSeen
      );
    }

    // Seed initial explainable alerts & AI insights for SIM-P002 & SIM-P003
    db.prepare(`
      INSERT INTO alerts (
        alert_code, patient_id, device_id, severity, title, triggering_metrics,
        explanation, baseline_comparison, recommended_review, source_type, status, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', 1)
    `).run(
      'ALT-DEMO-001',
      'SIM-P002',
      'SIM-ESP32-02',
      'Urgent',
      'Combined Tachycardia & SpO₂ Desaturation Trend',
      JSON.stringify({ heart_rate: 110.2, spo2: 91.2, temperature_c: 37.9 }),
      'SIMULATED DEMO: Patient SIM-P002 showed a progressive heart rate elevation (+32 BPM across 2h) paired with falling blood oxygen saturation (SpO₂ down to 91.2%) and mild temperature rise.',
      'Baseline HR 80.4 BPM (±4.1) vs current 110.2 BPM (Z=+7.2); Baseline SpO₂ 96.4% vs 91.2%.',
      'Promptly review patient oxygenation, respiratory rate, ECG trace, and bedside sensor placement.',
      'Statistical Baseline + Multi-Parameter Rule'
    );

    db.prepare(`
      INSERT INTO alerts (
        alert_code, patient_id, device_id, severity, title, triggering_metrics,
        explanation, baseline_comparison, recommended_review, source_type, status, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', 1)
    `).run(
      'ALT-DEMO-002',
      'SIM-P003',
      'SIM-ESP32-03',
      'Attention',
      'Gradual Oxygen Saturation Decline',
      JSON.stringify({ heart_rate: 92.4, spo2: 92.3, temperature_c: 37.4 }),
      'SIMULATED DEMO: Patient SIM-P003 oxygen saturation drifted downward from 96.0% to 92.3% over the past 115 minutes alongside moderate heart rate elevation.',
      'Baseline SpO₂ 95.3% (±1.1) vs current 92.3% (Z=-2.7).',
      'Assess respiratory comfort, verify finger-clip MAX30102 placement, and review supplemental oxygen orders.',
      'Trend Slope + Threshold Rule'
    );

    db.prepare(`
      INSERT INTO ai_insights (
        patient_id, category, severity, parameters_involved, what_changed,
        baseline_comparison, why_generated, review_guidance, anomaly_score, z_score_max, is_simulated
      ) VALUES (?, 'risk_indicator', 'Urgent', ?, ?, ?, ?, ?, 0.89, 7.2, 1)
    `).run(
      'SIM-P002',
      JSON.stringify(['Heart Rate', 'SpO2', 'Temperature']),
      'Heart rate rose steadily from 78 BPM to 110 BPM while SpO2 dropped from 97% to 91.2% and temperature climbed to 37.9°C.',
      'Current HR exceeds individual 2-hour rolling baseline (80.4 ± 4.1 BPM) by +7.2 standard deviations.',
      'Triggered by multi-parameter divergence (positive HR trend slope +0.28 BPM/min combined with SpO2 < 93% threshold and isolation anomaly score 0.89).',
      'Clinical staff should perform an immediate bedside check, verify finger oximeter contact, and review cardiac/respiratory status.'
    );
  });

  tx();
}
