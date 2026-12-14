import assert from 'assert';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
const testDbFile = path.join(dataDir, 'test_verify.db');
for (const ext of ['', '-wal', '-shm']) {
  if (fs.existsSync(testDbFile + ext)) fs.unlinkSync(testDbFile + ext);
}
process.env.CARESENSE_DB_PATH = testDbFile;

const { initDatabase, db } = await import('../server/db.ts');
const { createApiRouter } = await import('../server/routes.ts');

initDatabase();

const app = express();
app.use(express.json());
app.use('/api/v1', createApiRouter(() => {}));

const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address() as { port: number };
const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

async function req(method: string, route: string, body?: any, token?: string, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

try {
  // 1. Bootstrap Admin
  const boot = await req('POST', '/auth/bootstrap-admin', {
    username: 'admin',
    full_name: 'Test Admin',
    email: 'admin@test.local',
    password: 'AdminPass123!',
  });
  assert.strictEqual(boot.status, 201, 'Admin bootstrap should succeed');
  const adminToken = boot.data.token;

  // Verify second bootstrap is locked
  const boot2 = await req('POST', '/auth/bootstrap-admin', {
    username: 'evil',
    full_name: 'Evil',
    password: 'Password123!',
  });
  assert.strictEqual(boot2.status, 409, 'Second admin bootstrap must be locked');

  // 2. Fetch blocks & wards
  const blkRes = await req('GET', '/blocks', undefined, adminToken);
  const blocks = blkRes.data.blocks;
  const cardioBlock = blocks.find((b: any) => b.code === 'BLK-A');
  const neuroBlock = blocks.find((b: any) => b.code === 'BLK-B');
  const cw1 = cardioBlock.wards.find((w: any) => w.code === 'CW-1');
  const nw1 = neuroBlock.wards.find((w: any) => w.code === 'NW-1');

  // 3. Create Cardiologist & Neurologist
  const docCardio = await req('POST', '/doctors', {
    doctor_code: 'DOC-C1',
    full_name: 'Dr. Cardio',
    email: 'cardio@test.local',
    username: 'dr.cardio',
    password: 'StaffPass123!',
    primary_specialization: 'Cardiologist',
    assigned_block_id: cardioBlock.id,
    department: 'Cardiology',
  }, adminToken);
  assert.strictEqual(docCardio.status, 201);

  const docNeuro = await req('POST', '/doctors', {
    doctor_code: 'DOC-N1',
    full_name: 'Dr. Neuro',
    email: 'neuro@test.local',
    username: 'dr.neuro',
    password: 'StaffPass123!',
    primary_specialization: 'Neurologist',
    assigned_block_id: neuroBlock.id,
    department: 'Neurology',
  }, adminToken);
  assert.strictEqual(docNeuro.status, 201);

  // 4. Create Cardiology Nurse & Neurology Nurse + Shift conflict test
  const nurseCardio = await req('POST', '/nurses', {
    nurse_code: 'NRS-C1',
    full_name: 'Nurse Cardio',
    email: 'nc@test.local',
    username: 'nurse.cardio',
    password: 'StaffPass123!',
    assigned_block_id: cardioBlock.id,
    ward_ids: [cw1.id],
    default_shift: 'Morning',
  }, adminToken);
  assert.strictEqual(nurseCardio.status, 201);

  const nurseNeuro = await req('POST', '/nurses', {
    nurse_code: 'NRS-N1',
    full_name: 'Nurse Neuro',
    email: 'nn@test.local',
    username: 'nurse.neuro',
    password: 'StaffPass123!',
    assigned_block_id: neuroBlock.id,
    ward_ids: [nw1.id],
    default_shift: 'Night',
  }, adminToken);
  assert.strictEqual(nurseNeuro.status, 201);

  // Schedule shift + verify overlap rejection
  const sh1 = await req('POST', '/shifts', {
    nurse_id: nurseCardio.data.id,
    ward_id: cw1.id,
    shift_type: 'Morning',
    shift_date: '2026-12-15',
    start_time: '07:00',
    end_time: '15:00',
  }, adminToken);
  assert.strictEqual(sh1.status, 201);
  const shConflict = await req('POST', '/shifts', {
    nurse_id: nurseCardio.data.id,
    ward_id: cw1.id,
    shift_type: 'Custom',
    shift_date: '2026-12-15',
    start_time: '12:00',
    end_time: '18:00',
  }, adminToken);
  assert.strictEqual(shConflict.status, 409, 'Overlapping shift must be rejected');

  // 5. Admit cardiac patient & neuro patient on free beds
  const freeCardioBed = cw1.beds.find((b: any) => !b.is_occupied);
  const freeNeuroBed = nw1.beds.find((b: any) => !b.is_occupied);

  const patC = await req('POST', '/patients', {
    patient_id: 'P101',
    full_name: 'Cardiac Patient',
    age: 62,
    gender: 'Male',
    primary_condition: 'Arrhythmia',
    block_id: cardioBlock.id,
    ward_id: cw1.id,
    bed_id: freeCardioBed.id,
    assigned_doctor_id: docCardio.data.id,
    assigned_nurse_id: nurseCardio.data.id,
  }, adminToken);
  assert.strictEqual(patC.status, 201);

  const patN = await req('POST', '/patients', {
    patient_id: 'P102',
    full_name: 'Neuro Patient',
    age: 54,
    gender: 'Female',
    primary_condition: 'Post-stroke monitoring',
    block_id: neuroBlock.id,
    ward_id: nw1.id,
    bed_id: freeNeuroBed.id,
    assigned_doctor_id: docNeuro.data.id,
    assigned_nurse_id: nurseNeuro.data.id,
  }, adminToken);
  assert.strictEqual(patN.status, 201);

  // 6. Login as Doctors & Nurses (by both username AND email) and verify strict RBAC isolation
  const loginCardioDoc = await req('POST', '/auth/login', { username: 'cardio@test.local', password: 'StaffPass123!' });
  assert.strictEqual(loginCardioDoc.status, 200, 'Doctor must be able to login with email');
  const loginNeuroDoc = await req('POST', '/auth/login', { username: 'dr.neuro', password: 'StaffPass123!' });
  assert.strictEqual(loginNeuroDoc.status, 200, 'Doctor must be able to login with username');
  const loginCardioNurse = await req('POST', '/auth/login', { username: 'nc@test.local', password: 'StaffPass123!' });
  assert.strictEqual(loginCardioNurse.status, 200, 'Nurse must be able to login with email');
  const loginAdminAgain = await req('POST', '/auth/login', { username: 'admin@test.local', password: 'AdminPass123!' });
  assert.strictEqual(loginAdminAgain.status, 200, 'Admin must be able to re-login with email after logout');

  const cDocPatients = await req('GET', '/patients', undefined, loginCardioDoc.data.token);
  assert.deepStrictEqual(cDocPatients.data.patients.map((p: any) => p.patient_id), ['P101']);

  const nDocPatients = await req('GET', '/patients', undefined, loginNeuroDoc.data.token);
  assert.deepStrictEqual(nDocPatients.data.patients.map((p: any) => p.patient_id), ['P102']);

  // Doctor trying to access unassigned patient must get 403
  const forbiddenDocRead = await req('GET', '/patients/P102', undefined, loginCardioDoc.data.token);
  assert.strictEqual(forbiddenDocRead.status, 403, 'Cardiologist must be blocked from Neuro patient');

  // Cardiology nurse trying to access Neurology ward or patient must get 403
  const forbiddenNurseWard = await req('GET', `/patients?ward_id=${nw1.id}`, undefined, loginCardioNurse.data.token);
  assert.strictEqual(forbiddenNurseWard.status, 403, 'Cardiology nurse must be blocked from Neurology ward');

  // Nurse trying to create doctor account must get 403
  const forbiddenStaffCreate = await req('POST', '/doctors', { full_name: 'Hack' }, loginCardioNurse.data.token);
  assert.strictEqual(forbiddenStaffCreate.status, 403, 'Nurse must not be able to create staff');

  // 7. ESP32 Hardware Device Registration + Real Vital & ECG Ingestion + AI Alert Trigger
  const devReg = await req('POST', '/devices/register', {
    device_id: 'ESP32-HW-TEST',
    patient_id: 'P101',
    ward_id: cw1.id,
  }, adminToken);
  assert.strictEqual(devReg.status, 201);
  const devKey = devReg.data.device_api_key;

  // Post 6 baseline readings + 1 urgent tachycardia/hypoxemia spike
  for (let i = 0; i < 6; i++) {
    const r = await req(
      'POST',
      '/patient/readings',
      {
        device_id: 'ESP32-HW-TEST',
        patient_id: 'P101',
        sensor_type: 'MAX30102+MAX30205',
        heart_rate: 74 + i,
        spo2: 98,
        temperature_c: 36.7,
        signal_quality: 96,
        timestamp: new Date(Date.now() - (6 - i) * 5000).toISOString(),
      },
      undefined,
      { 'X-Device-Key': devKey }
    );
    assert.strictEqual(r.status, 201);
  }

  const spike = await req(
    'POST',
    '/patient/readings',
    {
      device_id: 'ESP32-HW-TEST',
      patient_id: 'P101',
      sensor_type: 'MAX30102+MAX30205',
      heart_rate: 126,
      spo2: 88.5,
      temperature_c: 38.6,
      signal_quality: 95,
    },
    undefined,
    { 'X-Device-Key': devKey }
  );
  assert.strictEqual(spike.status, 201);
  assert.strictEqual(spike.data.monitoring_status, 'Urgent', 'AI/Rule engine should classify urgent vitals');

  const ecgPost = await req(
    'POST',
    '/patient/ecg',
    {
      device_id: 'ESP32-HW-TEST',
      patient_id: 'P101',
      sampling_rate_hz: 250,
      samples: [0.1, 0.2, -0.1, 1.1, -0.3, 0.25, 0.05],
      lead_off: false,
      signal_quality: 94,
      estimated_hr: 126,
    },
    undefined,
    { 'X-Device-Key': devKey }
  );
  assert.strictEqual(ecgPost.status, 201);

  // 8. Patient transfer updates visibility
  const freeNeuroBed2 = nw1.beds.find((b: any) => !b.is_occupied && b.id !== freeNeuroBed.id);
  const transfer = await req('POST', '/patients/P101/transfer', {
    to_block_id: neuroBlock.id,
    to_ward_id: nw1.id,
    to_bed_id: freeNeuroBed2.id,
    to_doctor_id: docNeuro.data.id,
    to_nurse_id: nurseNeuro.data.id,
    reason: 'Neurological telemetry transfer',
  }, adminToken);
  assert.strictEqual(transfer.status, 200);

  const afterTransferCardioDoc = await req('GET', '/patients', undefined, loginCardioDoc.data.token);
  assert.strictEqual(afterTransferCardioDoc.data.patients.length, 0, 'Transferred patient no longer visible to old doctor');

  // 9. Nursing Shift Handover & Resolution (Ward-scoped RBAC check)
  const loginNeuroNurse = await req('POST', '/auth/login', { username: 'nurse.neuro', password: 'StaffPass123!' });
  assert.strictEqual(loginNeuroNurse.status, 200);

  const handoverCreate = await req('POST', '/handovers', {
    ward_id: cw1.id,
    incoming_nurse_name: 'Meena',
    summary_notes: 'All vitals stable except BP check due',
    pending_tasks: 'Check BP for patient P101',
  }, loginCardioNurse.data.token);
  assert.strictEqual(handoverCreate.status, 201);
  assert.strictEqual(handoverCreate.data.status, 'Pending', 'New handover should start as Pending');

  const forbiddenResolve = await req('POST', `/handovers/${handoverCreate.data.id}/resolve`, {
    resolution_note: 'Unauthorized ward attempt',
  }, loginNeuroNurse.data.token);
  assert.strictEqual(forbiddenResolve.status, 403, 'Out-of-ward nurse must be blocked from resolving handover');

  const handoverResolve = await req('POST', `/handovers/${handoverCreate.data.id}/resolve`, {
    resolution_note: 'BP checked and documented as stable',
  }, loginCardioNurse.data.token);
  assert.strictEqual(handoverResolve.status, 200);
  assert.strictEqual(handoverResolve.data.status, 'Resolved');
  assert.strictEqual(handoverResolve.data.resolved_by_name, 'Nurse Cardio');

  // 10. Audit log check
  const logs = await req('GET', '/audit-logs', undefined, adminToken);
  assert.ok(logs.data.logs.length >= 10, 'Audit logs recorded all actions');

  console.log('ALL CARESENSE AI ACCEPTANCE & RBAC SECURITY TESTS PASSED!');
} finally {
  server.close();
  db.close();
  for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(testDbFile + ext)) fs.unlinkSync(testDbFile + ext);
  }
}
