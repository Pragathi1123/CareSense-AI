import { analyzePatientReading } from './aiEngine.ts';
import { db } from './db.ts';

export type SimulationScenario =
  | 'normal'
  | 'gradual_deterioration'
  | 'respiratory_drop'
  | 'fever_tachycardia'
  | 'sensor_disconnect';

interface SimState {
  running: boolean;
  scenario: SimulationScenario;
  tickCount: number;
  intervalMs: number;
  lastTickAt: string | null;
}

const state: SimState = {
  running: false,
  scenario: 'normal',
  tickCount: 0,
  intervalMs: 4000,
  lastTickAt: null,
};

let timer: NodeJS.Timeout | null = null;
let broadcastFn: ((event: string, payload: any) => void) | null = null;

export function setSimulationBroadcaster(fn: (event: string, payload: any) => void): void {
  broadcastFn = fn;
}

export function getSimulationStatus(): SimState {
  return { ...state };
}

function runSimulationTick(): void {
  state.tickCount += 1;
  state.lastTickAt = new Date().toISOString();

  const simPatients = db
    .prepare(
      `SELECT p.patient_id, p.ward_id, d.device_id
       FROM patients p
       LEFT JOIN devices d ON d.patient_id = p.patient_id
       WHERE p.is_simulated = 1 AND p.admission_status = 'Admitted'`
    )
    .all() as { patient_id: string; ward_id: number | null; device_id: string | null }[];

  for (const p of simPatients) {
    const devId = p.device_id || `SIM-DEV-${p.patient_id}`;
    const last = db
      .prepare(
        `SELECT heart_rate, spo2, temperature_c, systolic_bp, diastolic_bp
         FROM vital_readings WHERE patient_id = ? AND is_simulated = 1
         ORDER BY recorded_at DESC, id DESC LIMIT 1`
      )
      .get(p.patient_id) as any;

    if (state.scenario === 'sensor_disconnect' && p.patient_id === 'SIM-P005') {
      db.prepare(`UPDATE devices SET connection_status = 'Offline', signal_quality = 0 WHERE device_id = ?`).run(devId);
      db.prepare(`UPDATE patients SET monitoring_status = 'Offline' WHERE patient_id = ?`).run(p.patient_id);
      if (broadcastFn) {
        broadcastFn('device:status', { device_id: devId, patient_id: p.patient_id, connection_status: 'Offline' });
      }
      continue;
    }

    let hr = Number(last?.heart_rate ?? 76) + (Math.random() - 0.5) * 3;
    let spo2 = Number(last?.spo2 ?? 97.5) + (Math.random() - 0.5) * 0.6;
    let temp = Number(last?.temperature_c ?? 36.8) + (Math.random() - 0.5) * 0.1;
    let sys = Number(last?.systolic_bp ?? 122) + (Math.random() - 0.5) * 3;
    let dia = Number(last?.diastolic_bp ?? 78) + (Math.random() - 0.5) * 2;
    let sq = 95;

    if (p.patient_id === 'SIM-P001') {
      hr = Math.max(66, Math.min(82, hr));
      spo2 = Math.max(96, Math.min(99, spo2));
      temp = Math.max(36.4, Math.min(37.0, temp));
    } else if (p.patient_id === 'SIM-P002') {
      if (state.scenario === 'gradual_deterioration') {
        hr = Math.min(134, Math.max(88, Number(last?.heart_rate ?? 98) + 2.4));
        spo2 = Math.max(87.5, Number(last?.spo2 ?? 93.5) - 0.45);
        temp = Math.min(38.9, Number(last?.temperature_c ?? 37.6) + 0.08);
      } else if (state.scenario === 'normal') {
        hr = Math.max(74, Number(last?.heart_rate ?? 95) - 1.5);
        spo2 = Math.min(97.5, Number(last?.spo2 ?? 93) + 0.4);
      }
    } else if (p.patient_id === 'SIM-P003') {
      if (state.scenario === 'respiratory_drop') {
        spo2 = Math.max(88.0, Number(last?.spo2 ?? 93) - 0.6);
        hr = Math.min(115, Number(last?.heart_rate ?? 92) + 1.4);
      } else {
        spo2 = Math.max(91.5, Math.min(95.5, spo2));
      }
    } else if (p.patient_id === 'SIM-P004') {
      if (state.scenario === 'fever_tachycardia') {
        temp = Math.min(39.1, Number(last?.temperature_c ?? 37.3) + 0.18);
        hr = Math.min(122, Number(last?.heart_rate ?? 84) + 3.1);
      } else {
        hr = Math.max(64, Math.min(78, hr));
        spo2 = Math.max(97, Math.min(99.5, spo2));
        temp = Math.max(36.4, Math.min(37.0, temp));
      }
    } else if (p.patient_id === 'SIM-P005') {
      // Reconnect SIM-P005 when scenario is not sensor_disconnect
      hr = 79 + (Math.random() - 0.5) * 4;
      spo2 = 97.2 + (Math.random() - 0.5) * 0.5;
    }

    hr = Math.round(hr * 10) / 10;
    spo2 = Math.round(Math.min(100, Math.max(70, spo2)) * 10) / 10;
    temp = Math.round(temp * 10) / 10;
    sys = Math.round(sys);
    dia = Math.round(dia);

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE devices
       SET connection_status = 'Connected', signal_quality = ?, last_seen_at = ?, battery_pct = MAX(15, battery_pct - 0)
       WHERE device_id = ?`
    ).run(sq, nowIso, devId);

    const rRes = db
      .prepare(
        `INSERT INTO vital_readings (
          patient_id, device_id, sensor_type, heart_rate, spo2, temperature_c,
          systolic_bp, diastolic_bp, signal_quality, data_quality_note, is_simulated, recorded_at
        ) VALUES (?, ?, 'MAX30102+MAX30205+BP', ?, ?, ?, ?, ?, ?, 'SIMULATED DATA — Live Demo Stream', 1, ?)`
      )
      .run(p.patient_id, devId, hr, spo2, temp, sys, dia, sq, nowIso);

    const outcome = analyzePatientReading({
      patient_id: p.patient_id,
      device_id: devId,
      heart_rate: hr,
      spo2,
      temperature_c: temp,
      systolic_bp: sys,
      diastolic_bp: dia,
      signal_quality: sq,
      is_simulated: 1,
    });

    if (broadcastFn) {
      broadcastFn('reading:new', {
        readingId: Number(rRes.lastInsertRowid),
        patient_id: p.patient_id,
        device_id: devId,
        heart_rate: hr,
        spo2,
        temperature_c: temp,
        systolic_bp: sys,
        diastolic_bp: dia,
        signal_quality: sq,
        monitoring_status: outcome.monitoringStatus,
        is_simulated: 1,
        recorded_at: nowIso,
      });
      if (outcome.generatedAlert) {
        broadcastFn('alert:new', outcome.generatedAlert);
      }
    }
  }
}

export function controlSimulation(action: 'start' | 'stop' | 'tick', scenario?: SimulationScenario): SimState {
  if (scenario) {
    state.scenario = scenario;
  }
  if (action === 'start') {
    if (!state.running) {
      state.running = true;
      runSimulationTick();
      timer = setInterval(runSimulationTick, state.intervalMs);
    }
  } else if (action === 'stop') {
    state.running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  } else if (action === 'tick') {
    runSimulationTick();
  }
  if (broadcastFn) {
    broadcastFn('simulation:status', getSimulationStatus());
  }
  return getSimulationStatus();
}
