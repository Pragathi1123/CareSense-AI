import crypto from 'crypto';
import express from 'express';
import { analyzePatientReading } from './aiEngine.ts';
import {
  type AuthedRequest,
  canAccessPatient,
  canAccessWard,
  hashDeviceKey,
  hashPassword,
  loadFullAuthUser,
  recordAuditLog,
  requireAuth,
  requireDeviceAuth,
  requireRole,
  signSessionToken,
  verifyPassword,
} from './auth.ts';
import { db } from './db.ts';
import { controlSimulation, getSimulationStatus, type SimulationScenario } from './simulation.ts';

export function createApiRouter(broadcast: (event: string, payload: any) => void) {
  const router = express.Router();

  function refreshStaleDeviceStatuses(): void {
    // Real devices with no heartbeat in > 90s automatically transition to Offline
    db.prepare(`
      UPDATE devices
      SET connection_status = 'Offline', signal_quality = 0
      WHERE is_simulated = 0
        AND connection_status != 'Offline'
        AND last_seen_at IS NOT NULL
        AND datetime(last_seen_at) < datetime('now', '-90 seconds')
    `).run();

    // Update patients whose assigned real device is Offline
    db.prepare(`
      UPDATE patients
      SET monitoring_status = 'Offline'
      WHERE is_simulated = 0
        AND admission_status = 'Admitted'
        AND patient_id IN (
          SELECT patient_id FROM devices WHERE patient_id IS NOT NULL AND connection_status = 'Offline' AND is_simulated = 0
        )
    `).run();
  }

  // ==================== HEALTH ====================
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'CareSense AI Central Platform', timestamp: new Date().toISOString() });
  });

  // ==================== AUTHENTICATION ====================
  router.get('/auth/status', (_req, res) => {
    const adminRow = db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`).get() as { c: number };
    const envAdminActive = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    res.json({
      needsAdminSetup: adminRow.c === 0 && !envAdminActive,
      envAdminActive,
      hasStaffUsers: (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role != 'admin'`).get() as { c: number }).c > 0,
    });
  });

  router.post('/auth/bootstrap-admin', (req, res) => {
    const envAdminActive = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    if (envAdminActive) {
      res.status(403).json({ error: 'Admin setup is locked because ADMIN_PASSCODE is configured in environment.' });
      return;
    }
    const existingAdmin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
    if (existingAdmin) {
      res.status(409).json({ error: 'Administrator account has already been claimed.' });
      return;
    }

    const { username, full_name, email, password } = req.body || {};
    if (!username || !full_name || !password || String(password).length < 6) {
      res.status(400).json({ error: 'Username, full name, and password (minimum 6 characters) are required.' });
      return;
    }

    const cleanUsername = String(username).trim().toLowerCase();
    const { hash, salt } = hashPassword(String(password));
    const tx = db.transaction(() => {
      const checkAgain = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
      if (checkAgain) throw new Error('ALREADY_CLAIMED');
      const info = db
        .prepare(
          `INSERT INTO users (username, full_name, email, role, password_hash, password_salt, is_active)
           VALUES (?, ?, ?, 'admin', ?, ?, 1)`
        )
        .run(cleanUsername, String(full_name).trim(), String(email || `${cleanUsername}@caresense.local`).trim(), hash, salt);
      return Number(info.lastInsertRowid);
    });

    try {
      const userId = tx();
      const user = loadFullAuthUser(userId)!;
      recordAuditLog(user, 'BOOTSTRAP_ADMIN', 'User', String(userId), 'First-run Administrator account created');
      const token = signSessionToken({ userId: user.id, role: user.role, username: user.username });
      res.status(201).json({ token, user });
    } catch (err: any) {
      if (err?.message === 'ALREADY_CLAIMED') {
        res.status(409).json({ error: 'Administrator account already exists.' });
        return;
      }
      res.status(400).json({ error: 'Failed to create Administrator account.' });
    }
  });

  router.post('/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const cleanIdentifier = String(username).trim().toLowerCase();
    const envPass = process.env.ADMIN_PASSCODE?.trim();

    // Check env ADMIN_PASSCODE override if logging in as admin
    if (envPass && cleanIdentifier === 'admin') {
      const a = Buffer.from(String(password));
      const b = Buffer.from(envPass);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        let adminRow = db.prepare(`SELECT id FROM users WHERE username = 'admin' AND role = 'admin'`).get() as { id: number } | undefined;
        if (!adminRow) {
          const { hash, salt } = hashPassword(envPass);
          const info = db
            .prepare(`INSERT INTO users (username, full_name, email, role, password_hash, password_salt) VALUES ('admin', 'Hospital Administrator', 'admin@caresense.local', 'admin', ?, ?)`)
            .run(hash, salt);
          adminRow = { id: Number(info.lastInsertRowid) };
        }
        db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(adminRow.id);
        const user = loadFullAuthUser(adminRow.id)!;
        const token = signSessionToken({ userId: user.id, role: user.role, username: user.username });
        recordAuditLog(user, 'LOGIN', 'Session', String(user.id), 'Administrator signed in via environment passcode');
        res.json({ token, user });
        return;
      }
    }

    const userRow = db
      .prepare(`SELECT id, username, role, password_hash, password_salt, is_active FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?`)
      .get(cleanIdentifier, cleanIdentifier) as any;

    if (!userRow || !verifyPassword(String(password), userRow.password_hash, userRow.password_salt)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    if (!userRow.is_active) {
      res.status(403).json({ error: 'This account has been deactivated by the Administrator.' });
      return;
    }

    db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(userRow.id);
    const user = loadFullAuthUser(userRow.id)!;
    const token = signSessionToken({ userId: user.id, role: user.role, username: user.username });
    recordAuditLog(user, 'LOGIN', 'Session', String(user.id), `${user.role} signed in`);
    res.json({ token, user });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.user) {
      recordAuditLog(req.user, 'LOGOUT', 'Session', String(req.user.id), 'User signed out');
    }
    res.json({ ok: true });
  });

  // ==================== HOSPITAL OVERVIEW ====================
  router.get('/hospital/overview', requireAuth, (req: AuthedRequest, res) => {
    refreshStaleDeviceStatuses();
    const user = req.user!;

    if (user.role === 'admin') {
      const totalPatients = (db.prepare(`SELECT COUNT(*) as c FROM patients WHERE admission_status = 'Admitted'`).get() as any).c;
      const stablePatients = (db.prepare(`SELECT COUNT(*) as c FROM patients WHERE admission_status = 'Admitted' AND monitoring_status = 'Stable'`).get() as any).c;
      const attentionPatients = (db.prepare(`SELECT COUNT(*) as c FROM patients WHERE admission_status = 'Admitted' AND monitoring_status = 'Attention'`).get() as any).c;
      const urgentPatients = (db.prepare(`SELECT COUNT(*) as c FROM patients WHERE admission_status = 'Admitted' AND monitoring_status = 'Urgent'`).get() as any).c;
      const totalDoctors = (db.prepare(`SELECT COUNT(*) as c FROM doctors`).get() as any).c;
      const totalNurses = (db.prepare(`SELECT COUNT(*) as c FROM nurses`).get() as any).c;
      const totalBlocks = (db.prepare(`SELECT COUNT(*) as c FROM hospital_blocks`).get() as any).c;
      const totalWards = (db.prepare(`SELECT COUNT(*) as c FROM wards`).get() as any).c;
      const occupiedBeds = (db.prepare(`SELECT COUNT(*) as c FROM beds WHERE is_occupied = 1`).get() as any).c;
      const totalBeds = (db.prepare(`SELECT COUNT(*) as c FROM beds`).get() as any).c;
      const connectedDevices = (db.prepare(`SELECT COUNT(*) as c FROM devices WHERE connection_status = 'Connected'`).get() as any).c;
      const offlineDevices = (db.prepare(`SELECT COUNT(*) as c FROM devices WHERE connection_status = 'Offline'`).get() as any).c;
      const criticalAlerts = (db.prepare(`SELECT COUNT(*) as c FROM alerts WHERE severity = 'Urgent' AND status IN ('Active', 'Escalated')`).get() as any).c;
      const staffOnDuty = (db.prepare(`SELECT COUNT(*) as c FROM nurses WHERE duty_status = 'On Duty'`).get() as any).c;

      res.json({
        scope: 'hospital',
        totalPatients,
        stablePatients,
        attentionPatients,
        urgentPatients,
        criticalAlerts,
        connectedDevices,
        offlineDevices,
        totalDoctors,
        totalNurses,
        totalBlocks,
        totalWards,
        occupiedBeds,
        availableBeds: totalBeds - occupiedBeds,
        staffOnDuty,
      });
      return;
    }

    // Scoped overview for Doctor or Nurse
    const wardIds = user.authorized_ward_ids || [];
    let patients: any[] = [];
    if (user.role === 'doctor') {
      patients = db.prepare(`SELECT patient_id, monitoring_status FROM patients WHERE admission_status = 'Admitted' AND assigned_doctor_id = ?`).all(user.doctor_id || -1);
    } else {
      if (wardIds.length > 0) {
        const placeholders = wardIds.map(() => '?').join(',');
        patients = db.prepare(`SELECT patient_id, monitoring_status FROM patients WHERE admission_status = 'Admitted' AND ward_id IN (${placeholders})`).all(...wardIds);
      }
    }

    const pIds = patients.map((p) => p.patient_id);
    let connectedDevices = 0;
    let offlineDevices = 0;
    let criticalAlerts = 0;
    if (pIds.length > 0) {
      const ph = pIds.map(() => '?').join(',');
      connectedDevices = (db.prepare(`SELECT COUNT(*) as c FROM devices WHERE patient_id IN (${ph}) AND connection_status = 'Connected'`).get(...pIds) as any).c;
      offlineDevices = (db.prepare(`SELECT COUNT(*) as c FROM devices WHERE patient_id IN (${ph}) AND connection_status = 'Offline'`).get(...pIds) as any).c;
      criticalAlerts = (db.prepare(`SELECT COUNT(*) as c FROM alerts WHERE patient_id IN (${ph}) AND severity = 'Urgent' AND status IN ('Active', 'Escalated')`).get(...pIds) as any).c;
    }

    res.json({
      scope: user.role,
      totalPatients: patients.length,
      stablePatients: patients.filter((p) => p.monitoring_status === 'Stable').length,
      attentionPatients: patients.filter((p) => p.monitoring_status === 'Attention').length,
      urgentPatients: patients.filter((p) => p.monitoring_status === 'Urgent').length,
      criticalAlerts,
      connectedDevices,
      offlineDevices,
    });
  });

  // ==================== BLOCKS, WARDS & BEDS ====================
  router.get('/blocks', requireAuth, (req: AuthedRequest, res) => {
    const blocks = db.prepare(`SELECT * FROM hospital_blocks ORDER BY code`).all() as any[];
    const wards = db
      .prepare(
        `SELECT w.*,
          (SELECT COUNT(*) FROM beds b WHERE b.ward_id = w.id AND b.is_occupied = 1) as occupied_beds,
          (SELECT COUNT(*) FROM beds b WHERE b.ward_id = w.id) as total_beds,
          (SELECT COUNT(*) FROM patients p WHERE p.ward_id = w.id AND p.admission_status = 'Admitted') as patient_count
         FROM wards w ORDER BY w.code`
      )
      .all() as any[];

    const beds = db.prepare(`SELECT * FROM beds ORDER BY bed_number`).all() as any[];

    const user = req.user!;
    const filteredWards =
      user.role === 'nurse'
        ? wards.filter((w) => user.authorized_ward_ids?.includes(w.id))
        : wards;

    res.json({
      blocks: blocks.map((b) => ({
        ...b,
        wards: filteredWards
          .filter((w) => w.block_id === b.id)
          .map((w) => ({
            ...w,
            beds: beds.filter((bed) => bed.ward_id === w.id),
          })),
      })),
    });
  });

  router.post('/blocks', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { code, name, specialty_focus } = req.body || {};
    if (!code || !name || !specialty_focus) {
      res.status(400).json({ error: 'Block code, name, and specialty focus are required.' });
      return;
    }
    try {
      const info = db
        .prepare(`INSERT INTO hospital_blocks (code, name, specialty_focus) VALUES (?, ?, ?)`)
        .run(String(code).trim().toUpperCase(), String(name).trim(), String(specialty_focus).trim());
      recordAuditLog(req.user!, 'CREATE_BLOCK', 'HospitalBlock', String(info.lastInsertRowid), `Created block ${code} (${name})`);
      res.status(201).json(db.prepare('SELECT * FROM hospital_blocks WHERE id = ?').get(info.lastInsertRowid));
    } catch {
      res.status(400).json({ error: 'Block code already exists or invalid payload.' });
    }
  });

  router.post('/wards', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { block_id, code, name, ward_type, bed_capacity } = req.body || {};
    const cap = Math.max(1, Math.min(40, Number(bed_capacity || 6)));
    if (!block_id || !code || !name) {
      res.status(400).json({ error: 'Block, ward code, and ward name are required.' });
      return;
    }
    const cleanCode = String(code).trim().toUpperCase();
    try {
      const tx = db.transaction(() => {
        const info = db
          .prepare(`INSERT INTO wards (block_id, code, name, ward_type, bed_capacity) VALUES (?, ?, ?, ?, ?)`)
          .run(Number(block_id), cleanCode, String(name).trim(), String(ward_type || 'General'), cap);
        const wardId = Number(info.lastInsertRowid);
        const insBed = db.prepare(`INSERT INTO beds (ward_id, bed_number, is_occupied) VALUES (?, ?, 0)`);
        for (let i = 1; i <= cap; i++) {
          insBed.run(wardId, `${cleanCode}-B${String(i).padStart(2, '0')}`);
        }
        return wardId;
      });
      const wardId = tx();
      recordAuditLog(req.user!, 'CREATE_WARD', 'Ward', String(wardId), `Created ward ${cleanCode} (${name}) with ${cap} beds`);
      res.status(201).json(db.prepare('SELECT * FROM wards WHERE id = ?').get(wardId));
    } catch {
      res.status(400).json({ error: 'Ward code already exists or invalid block.' });
    }
  });

  // ==================== DOCTOR MANAGEMENT (ADMIN ONLY FOR MUTATIONS) ====================
  router.get('/doctors', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT d.*, u.username, u.full_name, u.email, u.phone, u.is_active, u.last_login_at,
          b.name as block_name,
          (SELECT COUNT(*) FROM patients p WHERE p.assigned_doctor_id = d.id AND p.admission_status = 'Admitted') as assigned_patient_count
         FROM doctors d
         JOIN users u ON u.id = d.user_id
         LEFT JOIN hospital_blocks b ON b.id = d.assigned_block_id
         ORDER BY u.full_name`
      )
      .all() as any[];

    const safe = rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      doctor_code: r.doctor_code,
      full_name: r.full_name,
      username: req.user!.role === 'admin' ? r.username : undefined,
      email: req.user!.role === 'admin' ? r.email : undefined,
      phone: req.user!.role === 'admin' ? r.phone : undefined,
      specializations: JSON.parse(r.specializations || '[]'),
      primary_specialization: r.primary_specialization,
      assigned_block_id: r.assigned_block_id,
      block_name: r.block_name,
      department: r.department,
      is_active: Boolean(r.is_active),
      last_login_at: r.last_login_at,
      assigned_patient_count: r.assigned_patient_count,
    }));
    res.json({ doctors: safe });
  });

  router.post('/doctors', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const {
      doctor_code,
      full_name,
      email,
      phone,
      username,
      password,
      specializations,
      primary_specialization,
      assigned_block_id,
      department,
    } = req.body || {};

    if (!doctor_code || !full_name || !email || !username || !password || !primary_specialization) {
      res.status(400).json({ error: 'Doctor ID, full name, email, username, temporary password, and specialization are required.' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'Temporary password must be at least 6 characters.' });
      return;
    }

    const specList = Array.isArray(specializations) && specializations.length > 0 ? specializations : [primary_specialization];
    const { hash, salt } = hashPassword(String(password));
    const cleanUser = String(username).trim().toLowerCase();

    try {
      const tx = db.transaction(() => {
        const uRes = db
          .prepare(
            `INSERT INTO users (username, full_name, email, phone, role, password_hash, password_salt, is_active)
             VALUES (?, ?, ?, ?, 'doctor', ?, ?, 1)`
          )
          .run(cleanUser, String(full_name).trim(), String(email).trim().toLowerCase(), String(phone || '').trim(), hash, salt);
        const userId = Number(uRes.lastInsertRowid);

        const dRes = db
          .prepare(
            `INSERT INTO doctors (user_id, doctor_code, specializations, primary_specialization, assigned_block_id, department)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            userId,
            String(doctor_code).trim().toUpperCase(),
            JSON.stringify(specList),
            String(primary_specialization).trim(),
            assigned_block_id ? Number(assigned_block_id) : null,
            String(department || primary_specialization).trim()
          );
        return Number(dRes.lastInsertRowid);
      });

      const docId = tx();
      recordAuditLog(req.user!, 'CREATE_DOCTOR', 'Doctor', String(docId), `Created doctor ${full_name} (${primary_specialization})`);
      res.status(201).json({ id: docId, doctor_code, full_name, primary_specialization });
    } catch (err: any) {
      res.status(400).json({ error: err?.message?.includes('UNIQUE') ? 'Username or Doctor ID already exists.' : 'Failed to create doctor.' });
    }
  });

  router.patch('/doctors/:id', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const docId = Number(req.params.id);
    const doc = db.prepare('SELECT * FROM doctors WHERE id = ?').get(docId) as any;
    if (!doc) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }
    const { full_name, email, phone, primary_specialization, specializations, assigned_block_id, department, is_active } = req.body || {};

    db.transaction(() => {
      if (full_name !== undefined || email !== undefined || phone !== undefined || is_active !== undefined) {
        const curUser = db.prepare('SELECT * FROM users WHERE id = ?').get(doc.user_id) as any;
        db.prepare(`UPDATE users SET full_name = ?, email = ?, phone = ?, is_active = ? WHERE id = ?`).run(
          full_name ?? curUser.full_name,
          email ?? curUser.email,
          phone ?? curUser.phone,
          is_active !== undefined ? (is_active ? 1 : 0) : curUser.is_active,
          doc.user_id
        );
      }
      const nextSpecs = Array.isArray(specializations) ? JSON.stringify(specializations) : doc.specializations;
      db.prepare(`UPDATE doctors SET primary_specialization = ?, specializations = ?, assigned_block_id = ?, department = ? WHERE id = ?`).run(
        primary_specialization ?? doc.primary_specialization,
        nextSpecs,
        assigned_block_id !== undefined ? assigned_block_id : doc.assigned_block_id,
        department ?? doc.department,
        docId
      );
    })();

    recordAuditLog(req.user!, 'UPDATE_DOCTOR', 'Doctor', String(docId), 'Updated doctor profile/assignments');
    res.json({ ok: true });
  });

  // ==================== NURSE MANAGEMENT & SHIFTS ====================
  router.get('/nurses', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT n.*, u.username, u.full_name, u.email, u.phone, u.is_active, u.last_login_at,
          b.name as block_name
         FROM nurses n
         JOIN users u ON u.id = n.user_id
         LEFT JOIN hospital_blocks b ON b.id = n.assigned_block_id
         ORDER BY u.full_name`
      )
      .all() as any[];

    const assignments = db
      .prepare(
        `SELECT nwa.nurse_id, nwa.ward_id, nwa.is_primary, w.name as ward_name, w.code as ward_code
         FROM nurse_ward_assignments nwa
         JOIN wards w ON w.id = nwa.ward_id`
      )
      .all() as any[];

    const nurses = rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      nurse_code: r.nurse_code,
      full_name: r.full_name,
      username: req.user!.role === 'admin' ? r.username : undefined,
      email: req.user!.role === 'admin' ? r.email : undefined,
      phone: req.user!.role === 'admin' ? r.phone : undefined,
      assigned_block_id: r.assigned_block_id,
      block_name: r.block_name,
      default_shift: r.default_shift,
      duty_status: r.duty_status,
      is_active: Boolean(r.is_active),
      assigned_wards: assignments.filter((a) => a.nurse_id === r.id),
    }));

    res.json({ nurses });
  });

  router.post('/nurses', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const {
      nurse_code,
      full_name,
      email,
      phone,
      username,
      password,
      assigned_block_id,
      ward_ids,
      default_shift,
      duty_status,
      shift_date,
      start_time,
      end_time,
    } = req.body || {};

    if (!nurse_code || !full_name || !email || !username || !password) {
      res.status(400).json({ error: 'Nurse ID, full name, email, username, and temporary password are required.' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'Temporary password must be at least 6 characters.' });
      return;
    }
    const cleanUser = String(username).trim().toLowerCase();
    const { hash, salt } = hashPassword(String(password));
    const wardsArr: number[] = Array.isArray(ward_ids) ? ward_ids.map(Number) : [];

    try {
      const tx = db.transaction(() => {
        const uRes = db
          .prepare(
            `INSERT INTO users (username, full_name, email, phone, role, password_hash, password_salt, is_active)
             VALUES (?, ?, ?, ?, 'nurse', ?, ?, 1)`
          )
          .run(cleanUser, String(full_name).trim(), String(email).trim().toLowerCase(), String(phone || '').trim(), hash, salt);
        const userId = Number(uRes.lastInsertRowid);

        const nRes = db
          .prepare(
            `INSERT INTO nurses (user_id, nurse_code, assigned_block_id, default_shift, duty_status)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(
            userId,
            String(nurse_code).trim().toUpperCase(),
            assigned_block_id ? Number(assigned_block_id) : null,
            String(default_shift || 'Morning'),
            String(duty_status || 'On Duty')
          );
        const nurseId = Number(nRes.lastInsertRowid);

        const insAssign = db.prepare(`INSERT INTO nurse_ward_assignments (nurse_id, ward_id, is_primary) VALUES (?, ?, ?)`);
        wardsArr.forEach((wId, idx) => {
          insAssign.run(nurseId, wId, idx === 0 ? 1 : 0);
        });

        if (wardsArr.length > 0 && shift_date && start_time && end_time) {
          db.prepare(
            `INSERT INTO nurse_shifts (nurse_id, ward_id, shift_type, shift_date, start_time, end_time, status)
             VALUES (?, ?, ?, ?, ?, ?, 'Active')`
          ).run(nurseId, wardsArr[0], String(default_shift || 'Morning'), String(shift_date), String(start_time), String(end_time));
        }

        return nurseId;
      });

      const nurseId = tx();
      recordAuditLog(req.user!, 'CREATE_NURSE', 'Nurse', String(nurseId), `Created nurse ${full_name} assigned to ${wardsArr.length} ward(s)`);
      res.status(201).json({ id: nurseId, nurse_code, full_name });
    } catch (err: any) {
      res.status(400).json({ error: err?.message?.includes('UNIQUE') ? 'Username or Nurse ID already exists.' : 'Failed to create nurse.' });
    }
  });

  router.patch('/nurses/:id', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const nurseId = Number(req.params.id);
    const nurse = db.prepare('SELECT * FROM nurses WHERE id = ?').get(nurseId) as any;
    if (!nurse) {
      res.status(404).json({ error: 'Nurse not found.' });
      return;
    }
    const { assigned_block_id, ward_ids, default_shift, duty_status, is_active } = req.body || {};

    db.transaction(() => {
      if (is_active !== undefined) {
        db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(is_active ? 1 : 0, nurse.user_id);
      }
      db.prepare('UPDATE nurses SET assigned_block_id = ?, default_shift = ?, duty_status = ? WHERE id = ?').run(
        assigned_block_id !== undefined ? assigned_block_id : nurse.assigned_block_id,
        default_shift ?? nurse.default_shift,
        duty_status ?? nurse.duty_status,
        nurseId
      );
      if (Array.isArray(ward_ids)) {
        db.prepare('DELETE FROM nurse_ward_assignments WHERE nurse_id = ?').run(nurseId);
        const ins = db.prepare('INSERT INTO nurse_ward_assignments (nurse_id, ward_id, is_primary) VALUES (?, ?, ?)');
        ward_ids.map(Number).forEach((wId, idx) => ins.run(nurseId, wId, idx === 0 ? 1 : 0));
      }
    })();

    recordAuditLog(req.user!, 'UPDATE_NURSE', 'Nurse', String(nurseId), 'Updated nurse ward assignments / duty status');
    res.json({ ok: true });
  });

  router.patch('/users/:id/password', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const userId = Number(req.params.id);
    const { new_password } = req.body || {};
    if (!new_password || String(new_password).length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(userId) as any;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { hash, salt } = hashPassword(String(new_password));
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, userId);
    recordAuditLog(req.user!, 'RESET_PASSWORD', 'User', String(userId), `Reset password for ${target.username} (${target.role})`);
    res.json({ ok: true });
  });

  // Shift Scheduling with Overlap Conflict Prevention
  router.get('/shifts', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    let query = `
      SELECT s.*, u.full_name as nurse_name, n.nurse_code, w.name as ward_name, w.code as ward_code, b.name as block_name
      FROM nurse_shifts s
      JOIN nurses n ON n.id = s.nurse_id
      JOIN users u ON u.id = n.user_id
      JOIN wards w ON w.id = s.ward_id
      JOIN hospital_blocks b ON b.id = w.block_id
    `;
    const params: any[] = [];
    if (user.role === 'nurse') {
      query += ' WHERE s.nurse_id = ?';
      params.push(user.nurse_id || -1);
    }
    query += ' ORDER BY s.shift_date DESC, s.start_time ASC';
    res.json({ shifts: db.prepare(query).all(...params) });
  });

  router.post('/shifts', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { nurse_id, ward_id, shift_type, shift_date, start_time, end_time } = req.body || {};
    if (!nurse_id || !ward_id || !shift_type || !shift_date || !start_time || !end_time) {
      res.status(400).json({ error: 'All shift scheduling fields are required.' });
      return;
    }

    // Check overlapping shifts on the same date for the same nurse (for standard daytime ranges)
    const existing = db
      .prepare(
        `SELECT id, start_time, end_time, ward_id FROM nurse_shifts
         WHERE nurse_id = ? AND shift_date = ? AND status != 'Cancelled'`
      )
      .all(Number(nurse_id), String(shift_date)) as any[];

    const toMins = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };
    const newStart = toMins(String(start_time));
    let newEnd = toMins(String(end_time));
    if (newEnd <= newStart) newEnd += 24 * 60; // overnight shift

    for (const s of existing) {
      const sStart = toMins(s.start_time);
      let sEnd = toMins(s.end_time);
      if (sEnd <= sStart) sEnd += 24 * 60;
      if (newStart < sEnd && newEnd > sStart) {
        res.status(409).json({ error: `Shift conflict: Nurse already has a shift (${s.start_time}–${s.end_time}) on ${shift_date}.` });
        return;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO nurse_shifts (nurse_id, ward_id, shift_type, shift_date, start_time, end_time, status)
         VALUES (?, ?, ?, ?, ?, ?, 'Scheduled')`
      )
      .run(Number(nurse_id), Number(ward_id), String(shift_type), String(shift_date), String(start_time), String(end_time));

    recordAuditLog(req.user!, 'CREATE_SHIFT', 'NurseShift', String(info.lastInsertRowid), `Scheduled ${shift_type} shift on ${shift_date}`);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  // Admin helper to quick-populate sample doctors & nurses with Admin-chosen password (never hardcoded)
  router.post('/admin/seed-demo-staff', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { staff_password } = req.body || {};
    if (!staff_password || String(staff_password).length < 6) {
      res.status(400).json({ error: 'Please specify a temporary staff password (minimum 6 characters) to initialize sample clinical accounts.' });
      return;
    }

    const existingDocs = (db.prepare('SELECT COUNT(*) as c FROM doctors').get() as any).c;
    if (existingDocs > 0) {
      res.status(409).json({ error: 'Clinical staff accounts already exist.' });
      return;
    }

    const { hash, salt } = hashPassword(String(staff_password));
    const blocks = db.prepare('SELECT id, code FROM hospital_blocks').all() as { id: number; code: string }[];
    const wards = db.prepare('SELECT id, code FROM wards').all() as { id: number; code: string }[];
    const bMap = Object.fromEntries(blocks.map((b) => [b.code, b.id]));
    const wMap = Object.fromEntries(wards.map((w) => [w.code, w.id]));

    const tx = db.transaction(() => {
      const createDoc = (code: string, name: string, username: string, email: string, specs: string[], blockCode: string, dept: string) => {
        const u = db.prepare(`INSERT INTO users (username, full_name, email, role, password_hash, password_salt) VALUES (?, ?, ?, 'doctor', ?, ?)`).run(username, name, email, hash, salt);
        const d = db.prepare(`INSERT INTO doctors (user_id, doctor_code, specializations, primary_specialization, assigned_block_id, department) VALUES (?, ?, ?, ?, ?, ?)`).run(
          Number(u.lastInsertRowid), code, JSON.stringify(specs), specs[0], bMap[blockCode] || null, dept
        );
        return Number(d.lastInsertRowid);
      };

      const createNurse = (code: string, name: string, username: string, email: string, blockCode: string, wardCodes: string[], shift: string) => {
        const u = db.prepare(`INSERT INTO users (username, full_name, email, role, password_hash, password_salt) VALUES (?, ?, ?, 'nurse', ?, ?)`).run(username, name, email, hash, salt);
        const n = db.prepare(`INSERT INTO nurses (user_id, nurse_code, assigned_block_id, default_shift, duty_status) VALUES (?, ?, ?, ?, 'On Duty')`).run(
          Number(u.lastInsertRowid), code, bMap[blockCode] || null, shift
        );
        const nurseId = Number(n.lastInsertRowid);
        wardCodes.forEach((wc, idx) => {
          if (wMap[wc]) {
            db.prepare(`INSERT INTO nurse_ward_assignments (nurse_id, ward_id, is_primary) VALUES (?, ?, ?)`).run(nurseId, wMap[wc], idx === 0 ? 1 : 0);
          }
        });
        return nurseId;
      };

      const drCardio = createDoc('DOC-001', 'Dr. Elena Vance', 'dr.vance', 'evance@caresense.local', ['Cardiologist'], 'BLK-A', 'Cardiology');
      const drNeuro = createDoc('DOC-002', 'Dr. Samuel Okafor', 'dr.okafor', 'sokafor@caresense.local', ['Neurologist'], 'BLK-B', 'Neurology');
      const drPulm = createDoc('DOC-003', 'Dr. Mei-Ling Zhou', 'dr.zhou', 'mzhou@caresense.local', ['Pulmonologist', 'General Physician'], 'BLK-C', 'Pulmonology');

      const nurseCardio = createNurse('NRS-001', 'Sarah Jenkins, RN', 'nurse.jenkins', 'sjenkins@caresense.local', 'BLK-A', ['CW-1', 'C-ICU'], 'Morning');
      const nurseNeuro = createNurse('NRS-002', 'Carlos Mendez, RN', 'nurse.mendez', 'cmendez@caresense.local', 'BLK-B', ['NW-1', 'N-ICU'], 'Night');
      const nursePulm = createNurse('NRS-003', 'Aisha Patel, RN', 'nurse.patel', 'apatel@caresense.local', 'BLK-C', ['PW-1', 'GW-1'], 'Evening');

      // Assign seeded SIM patients to matching specialists & nurses for out-of-the-box role separation
      db.prepare(`UPDATE patients SET assigned_doctor_id = ?, assigned_nurse_id = ? WHERE patient_id IN ('SIM-P001', 'SIM-P002')`).run(drCardio, nurseCardio);
      db.prepare(`UPDATE patients SET assigned_doctor_id = ?, assigned_nurse_id = ? WHERE patient_id = 'SIM-P003'`).run(drPulm, nursePulm);
      db.prepare(`UPDATE patients SET assigned_doctor_id = ?, assigned_nurse_id = ? WHERE patient_id = 'SIM-P004'`).run(drNeuro, nurseNeuro);
      db.prepare(`UPDATE patients SET assigned_doctor_id = ?, assigned_nurse_id = ? WHERE patient_id = 'SIM-P005'`).run(drPulm, nursePulm);

      const today = new Date().toISOString().slice(0, 10);
      if (wMap['CW-1']) {
        db.prepare(`INSERT INTO nurse_shifts (nurse_id, ward_id, shift_type, shift_date, start_time, end_time, status) VALUES (?, ?, 'Morning', ?, '07:00', '15:00', 'Active')`).run(nurseCardio, wMap['CW-1'], today);
      }
      if (wMap['NW-1']) {
        db.prepare(`INSERT INTO nurse_shifts (nurse_id, ward_id, shift_type, shift_date, start_time, end_time, status) VALUES (?, ?, 'Night', ?, '23:00', '07:00', 'Active')`).run(nurseNeuro, wMap['NW-1'], today);
      }
      if (wMap['PW-1']) {
        db.prepare(`INSERT INTO nurse_shifts (nurse_id, ward_id, shift_type, shift_date, start_time, end_time, status) VALUES (?, ?, 'Evening', ?, '15:00', '23:00', 'Active')`).run(nursePulm, wMap['PW-1'], today);
      }
    });

    tx();
    recordAuditLog(req.user!, 'SEED_CLINICAL_STAFF', 'Staff', 'bulk', 'Administrator initialized sample specialist doctors and ward nurses');
    res.status(201).json({ ok: true, message: 'Sample doctors (dr.vance, dr.okafor, dr.zhou) and nurses (nurse.jenkins, nurse.mendez, nurse.patel) created.' });
  });

  // ==================== PATIENTS & ADMISSIONS ====================
  router.get('/patients', requireAuth, (req: AuthedRequest, res) => {
    refreshStaleDeviceStatuses();
    const user = req.user!;
    const wardFilter = req.query.ward_id ? Number(req.query.ward_id) : null;

    let where = `WHERE p.admission_status = 'Admitted'`;
    const params: any[] = [];

    if (user.role === 'doctor') {
      where += ` AND p.assigned_doctor_id = ?`;
      params.push(user.doctor_id || -1);
    } else if (user.role === 'nurse') {
      const wIds = user.authorized_ward_ids || [];
      if (wIds.length === 0) {
        res.json({ patients: [] });
        return;
      }
      if (wardFilter) {
        if (!wIds.includes(wardFilter)) {
          res.status(403).json({ error: 'Access denied: you are not assigned to this ward.' });
          return;
        }
        where += ` AND p.ward_id = ?`;
        params.push(wardFilter);
      } else {
        where += ` AND p.ward_id IN (${wIds.map(() => '?').join(',')})`;
        params.push(...wIds);
      }
    } else if (wardFilter) {
      where += ` AND p.ward_id = ?`;
      params.push(wardFilter);
    }

    const rows = db
      .prepare(
        `SELECT p.*,
          b.name as block_name, b.code as block_code,
          w.name as ward_name, w.code as ward_code,
          bed.bed_number,
          du.full_name as doctor_name, d.primary_specialization as doctor_specialty,
          nu.full_name as nurse_name,
          dev.device_id, dev.connection_status as device_status, dev.last_seen_at as device_last_seen, dev.battery_pct, dev.signal_quality,
          (SELECT heart_rate FROM vital_readings vr WHERE vr.patient_id = p.patient_id ORDER BY vr.recorded_at DESC, vr.id DESC LIMIT 1) as latest_hr,
          (SELECT spo2 FROM vital_readings vr WHERE vr.patient_id = p.patient_id ORDER BY vr.recorded_at DESC, vr.id DESC LIMIT 1) as latest_spo2,
          (SELECT temperature_c FROM vital_readings vr WHERE vr.patient_id = p.patient_id ORDER BY vr.recorded_at DESC, vr.id DESC LIMIT 1) as latest_temp,
          (SELECT systolic_bp FROM vital_readings vr WHERE vr.patient_id = p.patient_id ORDER BY vr.recorded_at DESC, vr.id DESC LIMIT 1) as latest_sys_bp,
          (SELECT diastolic_bp FROM vital_readings vr WHERE vr.patient_id = p.patient_id ORDER BY vr.recorded_at DESC, vr.id DESC LIMIT 1) as latest_dia_bp,
          (SELECT recorded_at FROM vital_readings vr WHERE vr.patient_id = p.patient_id ORDER BY vr.recorded_at DESC, vr.id DESC LIMIT 1) as latest_reading_at,
          (SELECT COUNT(*) FROM alerts a WHERE a.patient_id = p.patient_id AND a.status IN ('Active', 'Escalated')) as active_alerts_count
         FROM patients p
         LEFT JOIN hospital_blocks b ON b.id = p.block_id
         LEFT JOIN wards w ON w.id = p.ward_id
         LEFT JOIN beds bed ON bed.id = p.bed_id
         LEFT JOIN doctors d ON d.id = p.assigned_doctor_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN nurses n ON n.id = p.assigned_nurse_id
         LEFT JOIN users nu ON nu.id = n.user_id
         LEFT JOIN devices dev ON dev.patient_id = p.patient_id
         ${where}
         ORDER BY
           CASE p.monitoring_status WHEN 'Urgent' THEN 1 WHEN 'Attention' THEN 2 WHEN 'Stable' THEN 3 ELSE 4 END,
           p.patient_id ASC`
      )
      .all(...params);

    res.json({ patients: rows });
  });

  router.post('/patients', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const {
      patient_id,
      full_name,
      age,
      gender,
      contact_phone,
      emergency_contact,
      primary_condition,
      block_id,
      ward_id,
      bed_id,
      assigned_doctor_id,
      assigned_nurse_id,
      device_id,
      is_simulated,
    } = req.body || {};

    if (!full_name || !age || !gender || !primary_condition || !block_id || !ward_id || !bed_id) {
      res.status(400).json({ error: 'Patient name, age, gender, condition, block, ward, and bed are required.' });
      return;
    }

    const ward = db.prepare('SELECT id, block_id FROM wards WHERE id = ?').get(Number(ward_id)) as any;
    if (!ward || ward.block_id !== Number(block_id)) {
      res.status(400).json({ error: 'Selected ward does not belong to the selected hospital block.' });
      return;
    }

    const bed = db.prepare('SELECT id, ward_id, is_occupied FROM beds WHERE id = ?').get(Number(bed_id)) as any;
    if (!bed || bed.ward_id !== Number(ward_id) || bed.is_occupied) {
      res.status(400).json({ error: 'Selected bed is unavailable or does not belong to this ward.' });
      return;
    }

    const finalPatientId = patient_id
      ? String(patient_id).trim().toUpperCase()
      : `P${String(Math.floor(100 + Math.random() * 900))}`;
    const mrn = `MRN-${Date.now().toString(36).toUpperCase()}`;

    try {
      db.transaction(() => {
        db.prepare(
          `INSERT INTO patients (
            patient_id, mrn, full_name, age, gender, contact_phone, emergency_contact,
            primary_condition, block_id, ward_id, bed_id, assigned_doctor_id, assigned_nurse_id,
            admission_status, monitoring_status, is_simulated
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Admitted', 'Offline', ?)`
        ).run(
          finalPatientId,
          mrn,
          String(full_name).trim(),
          Number(age),
          String(gender),
          String(contact_phone || ''),
          String(emergency_contact || ''),
          String(primary_condition).trim(),
          Number(block_id),
          Number(ward_id),
          Number(bed_id),
          assigned_doctor_id ? Number(assigned_doctor_id) : null,
          assigned_nurse_id ? Number(assigned_nurse_id) : null,
          is_simulated ? 1 : 0
        );

        db.prepare('UPDATE beds SET is_occupied = 1 WHERE id = ?').run(Number(bed_id));

        if (device_id) {
          db.prepare('UPDATE devices SET patient_id = ?, ward_id = ? WHERE device_id = ?').run(
            finalPatientId,
            Number(ward_id),
            String(device_id)
          );
        }
      })();

      recordAuditLog(req.user!, 'REGISTER_PATIENT', 'Patient', finalPatientId, `Admitted ${full_name} to ward ${ward_id}`);
      res.status(201).json({ patient_id: finalPatientId, mrn });
    } catch (err: any) {
      res.status(400).json({ error: err?.message?.includes('UNIQUE') ? 'Patient ID already exists.' : 'Failed to register patient.' });
    }
  });

  router.get('/patients/:patientId', requireAuth, (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    if (!canAccessPatient(req.user!, patientId)) {
      res.status(403).json({ error: 'Access denied: you are not authorized to view this patient record.' });
      return;
    }

    const patient = db
      .prepare(
        `SELECT p.*, b.name as block_name, w.name as ward_name, w.code as ward_code,
          bed.bed_number, du.full_name as doctor_name, d.primary_specialization as doctor_specialty,
          nu.full_name as nurse_name,
          dev.device_id, dev.connection_status as device_status, dev.last_seen_at as device_last_seen, dev.battery_pct, dev.signal_quality, dev.firmware_version
         FROM patients p
         LEFT JOIN hospital_blocks b ON b.id = p.block_id
         LEFT JOIN wards w ON w.id = p.ward_id
         LEFT JOIN beds bed ON bed.id = p.bed_id
         LEFT JOIN doctors d ON d.id = p.assigned_doctor_id
         LEFT JOIN users du ON du.id = d.user_id
         LEFT JOIN nurses n ON n.id = p.assigned_nurse_id
         LEFT JOIN users nu ON nu.id = n.user_id
         LEFT JOIN devices dev ON dev.patient_id = p.patient_id
         WHERE p.patient_id = ?`
      )
      .get(patientId);

    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }

    const transfers = db
      .prepare(
        `SELECT pt.*, fw.name as from_ward_name, tw.name as to_ward_name
         FROM patient_transfers pt
         LEFT JOIN wards fw ON fw.id = pt.from_ward_id
         LEFT JOIN wards tw ON tw.id = pt.to_ward_id
         WHERE pt.patient_id = ? ORDER BY pt.transferred_at DESC`
      )
      .all(patientId);

    res.json({ patient, transfers });
  });

  router.post('/patients/:patientId/transfer', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    const { to_block_id, to_ward_id, to_bed_id, to_doctor_id, to_nurse_id, reason } = req.body || {};
    const patient = db.prepare('SELECT * FROM patients WHERE patient_id = ?').get(patientId) as any;
    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }
    const targetBed = db.prepare('SELECT * FROM beds WHERE id = ?').get(Number(to_bed_id)) as any;
    if (!targetBed || targetBed.ward_id !== Number(to_ward_id) || (targetBed.is_occupied && targetBed.id !== patient.bed_id)) {
      res.status(400).json({ error: 'Invalid or occupied destination bed.' });
      return;
    }

    db.transaction(() => {
      if (patient.bed_id) {
        db.prepare('UPDATE beds SET is_occupied = 0 WHERE id = ?').run(patient.bed_id);
      }
      db.prepare('UPDATE beds SET is_occupied = 1 WHERE id = ?').run(Number(to_bed_id));
      db.prepare(
        `UPDATE patients SET block_id = ?, ward_id = ?, bed_id = ?, assigned_doctor_id = ?, assigned_nurse_id = ?
         WHERE patient_id = ?`
      ).run(
        Number(to_block_id),
        Number(to_ward_id),
        Number(to_bed_id),
        to_doctor_id !== undefined ? (to_doctor_id ? Number(to_doctor_id) : null) : patient.assigned_doctor_id,
        to_nurse_id !== undefined ? (to_nurse_id ? Number(to_nurse_id) : null) : patient.assigned_nurse_id,
        patientId
      );
      db.prepare('UPDATE devices SET ward_id = ? WHERE patient_id = ?').run(Number(to_ward_id), patientId);
      db.prepare(
        `INSERT INTO patient_transfers (patient_id, from_ward_id, to_ward_id, from_bed_id, to_bed_id, from_doctor_id, to_doctor_id, reason, transferred_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        patientId,
        patient.ward_id,
        Number(to_ward_id),
        patient.bed_id,
        Number(to_bed_id),
        patient.assigned_doctor_id,
        to_doctor_id ? Number(to_doctor_id) : patient.assigned_doctor_id,
        String(reason || 'Clinical ward transfer'),
        req.user!.id
      );
    })();

    recordAuditLog(req.user!, 'TRANSFER_PATIENT', 'Patient', patientId, `Transferred to ward ${to_ward_id}, doctor ${to_doctor_id || 'unchanged'}`);
    res.json({ ok: true });
  });

  router.post('/patients/:patientId/discharge', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    const patient = db.prepare('SELECT * FROM patients WHERE patient_id = ?').get(patientId) as any;
    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }
    db.transaction(() => {
      db.prepare(`UPDATE patients SET admission_status = 'Discharged', monitoring_status = 'Offline' WHERE patient_id = ?`).run(patientId);
      if (patient.bed_id) db.prepare('UPDATE beds SET is_occupied = 0 WHERE id = ?').run(patient.bed_id);
      db.prepare('UPDATE devices SET patient_id = NULL WHERE patient_id = ?').run(patientId);
    })();
    recordAuditLog(req.user!, 'DISCHARGE_PATIENT', 'Patient', patientId, 'Patient discharged and bed/device released');
    res.json({ ok: true });
  });

  // ==================== READINGS, ECG, OBSERVATIONS & REPORTS ====================
  router.get('/patients/:patientId/readings', requireAuth, (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    if (!canAccessPatient(req.user!, patientId)) {
      res.status(403).json({ error: 'Access denied to patient readings.' });
      return;
    }
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));
    const readings = db
      .prepare(`SELECT * FROM vital_readings WHERE patient_id = ? ORDER BY recorded_at DESC, id DESC LIMIT ?`)
      .all(patientId, limit);
    res.json({ readings: readings.reverse() });
  });

  router.get('/patients/:patientId/ecg', requireAuth, (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    if (!canAccessPatient(req.user!, patientId)) {
      res.status(403).json({ error: 'Access denied to patient ECG records.' });
      return;
    }
    const recordings = db
      .prepare(`SELECT * FROM ecg_recordings WHERE patient_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 10`)
      .all(patientId) as any[];
    res.json({
      recordings: recordings.map((r) => ({
        ...r,
        samples: JSON.parse(r.samples_json || '[]'),
      })),
    });
  });

  router.get('/patients/:patientId/observations', requireAuth, (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    if (!canAccessPatient(req.user!, patientId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const observations = db
      .prepare(`SELECT * FROM nursing_observations WHERE patient_id = ? ORDER BY created_at DESC`)
      .all(patientId);
    res.json({ observations });
  });

  router.post('/patients/:patientId/observations', requireAuth, (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    if (!canAccessPatient(req.user!, patientId)) {
      res.status(403).json({ error: 'Access denied: cannot post observations for unassigned patient.' });
      return;
    }
    const { note_type, content } = req.body || {};
    if (!content || String(content).trim().length < 2) {
      res.status(400).json({ error: 'Observation note content is required.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO nursing_observations (patient_id, author_user_id, author_name, author_role, note_type, content)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(patientId, req.user!.id, req.user!.full_name, req.user!.role, String(note_type || 'Observation'), String(content).trim());
    recordAuditLog(req.user!, 'ADD_OBSERVATION', 'Patient', patientId, `Added ${note_type || 'Observation'} note`);
    res.status(201).json(db.prepare('SELECT * FROM nursing_observations WHERE id = ?').get(info.lastInsertRowid));
  });

  router.get('/patients/:patientId/report-data', requireAuth, (req: AuthedRequest, res) => {
    const patientId = req.params.patientId;
    if (!canAccessPatient(req.user!, patientId)) {
      res.status(403).json({ error: 'Access denied to patient report.' });
      return;
    }
    const patient = db
      .prepare(
        `SELECT p.*, b.name as block_name, w.name as ward_name, bed.bed_number,
          du.full_name as doctor_name, d.primary_specialization as doctor_specialty
         FROM patients p
         LEFT JOIN hospital_blocks b ON b.id = p.block_id
         LEFT JOIN wards w ON w.id = p.ward_id
         LEFT JOIN beds bed ON bed.id = p.bed_id
         LEFT JOIN doctors d ON d.id = p.assigned_doctor_id
         LEFT JOIN users du ON du.id = d.user_id
         WHERE p.patient_id = ?`
      )
      .get(patientId);
    const readings = db.prepare(`SELECT * FROM vital_readings WHERE patient_id = ? ORDER BY recorded_at DESC LIMIT 40`).all(patientId);
    const alerts = db.prepare(`SELECT * FROM alerts WHERE patient_id = ? ORDER BY created_at DESC LIMIT 20`).all(patientId);
    const insights = db.prepare(`SELECT * FROM ai_insights WHERE patient_id = ? ORDER BY created_at DESC LIMIT 10`).all(patientId);
    const observations = db.prepare(`SELECT * FROM nursing_observations WHERE patient_id = ? ORDER BY created_at DESC LIMIT 15`).all(patientId);
    res.json({ patient, readings: readings.reverse(), alerts, insights, observations });
  });

  // ==================== HARDWARE & DEVICES ====================
  router.get('/devices', requireAuth, (req: AuthedRequest, res) => {
    refreshStaleDeviceStatuses();
    const user = req.user!;
    let query = `
      SELECT d.*, p.full_name as patient_name, w.name as ward_name, w.code as ward_code
      FROM devices d
      LEFT JOIN patients p ON p.patient_id = d.patient_id
      LEFT JOIN wards w ON w.id = d.ward_id
    `;
    const params: any[] = [];
    if (user.role === 'doctor') {
      query += ` WHERE p.assigned_doctor_id = ?`;
      params.push(user.doctor_id || -1);
    } else if (user.role === 'nurse') {
      const wIds = user.authorized_ward_ids || [];
      if (wIds.length === 0) {
        res.json({ devices: [] });
        return;
      }
      query += ` WHERE d.ward_id IN (${wIds.map(() => '?').join(',')})`;
      params.push(...wIds);
    }
    query += ' ORDER BY d.is_simulated ASC, d.device_id ASC';

    const rows = db.prepare(query).all(...params) as any[];
    res.json({
      devices: rows.map((r) => ({
        id: r.id,
        device_id: r.device_id,
        device_type: r.device_type,
        patient_id: r.patient_id,
        patient_name: r.patient_name,
        ward_id: r.ward_id,
        ward_name: r.ward_name,
        ward_code: r.ward_code,
        firmware_version: r.firmware_version,
        battery_pct: r.battery_pct,
        signal_quality: r.signal_quality,
        sensors_available: JSON.parse(r.sensors_available || '[]'),
        connection_status: r.connection_status,
        last_seen_at: r.last_seen_at,
        is_simulated: Boolean(r.is_simulated),
      })),
    });
  });

  router.post('/devices/register', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { device_id, device_type, patient_id, ward_id, firmware_version, sensors_available } = req.body || {};
    if (!device_id) {
      res.status(400).json({ error: 'Device ID is required.' });
      return;
    }
    const cleanId = String(device_id).trim().toUpperCase();
    const rawKey = `cs_dev_${crypto.randomBytes(18).toString('hex')}`;
    const keyHash = hashDeviceKey(rawKey);
    const sensorsJson = JSON.stringify(
      Array.isArray(sensors_available) && sensors_available.length > 0
        ? sensors_available
        : ['MAX30102', 'AD8232', 'MAX30205']
    );

    try {
      db.prepare(
        `INSERT INTO devices (device_id, device_type, patient_id, ward_id, firmware_version, sensors_available, connection_status, api_key_hash, is_simulated)
         VALUES (?, ?, ?, ?, ?, ?, 'Offline', ?, 0)`
      ).run(
        cleanId,
        String(device_type || 'CareSense Wearable ESP32-WROOM'),
        patient_id ? String(patient_id).trim() : null,
        ward_id ? Number(ward_id) : null,
        String(firmware_version || '1.4.2'),
        sensorsJson,
        keyHash
      );
      recordAuditLog(req.user!, 'REGISTER_DEVICE', 'Device', cleanId, `Registered hardware wearable ${cleanId}`);
      res.status(201).json({
        device_id: cleanId,
        device_api_key: rawKey,
        note: 'Store this key in your ESP32 firmware secrets.h (X-Device-Key header). It is shown only once.',
      });
    } catch {
      res.status(400).json({ error: 'Device ID already exists or invalid patient reference.' });
    }
  });

  router.patch('/devices/:deviceId', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const deviceId = req.params.deviceId;
    const { patient_id, ward_id } = req.body || {};
    const dev = db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId) as any;
    if (!dev) {
      res.status(404).json({ error: 'Device not found' });
      return;
    }
    db.prepare('UPDATE devices SET patient_id = ?, ward_id = ? WHERE device_id = ?').run(
      patient_id !== undefined ? patient_id : dev.patient_id,
      ward_id !== undefined ? ward_id : dev.ward_id,
      deviceId
    );
    recordAuditLog(req.user!, 'ASSIGN_DEVICE', 'Device', deviceId, `Assigned to patient ${patient_id || 'unassigned'}`);
    res.json({ ok: true });
  });

  // ESP32 Hardware Vital Ingestion Endpoint
  router.post('/patient/readings', requireDeviceAuth, (req: AuthedRequest, res) => {
    const {
      patient_id,
      device_id,
      sensor_type,
      heart_rate,
      spo2,
      temperature_c,
      systolic_bp,
      diastolic_bp,
      signal_quality,
      battery_pct,
      timestamp,
    } = req.body || {};

    if (!patient_id || !device_id || !sensor_type) {
      res.status(400).json({ error: 'patient_id, device_id, and sensor_type are required.' });
      return;
    }

    const patient = db.prepare('SELECT patient_id, is_simulated FROM patients WHERE patient_id = ?').get(String(patient_id)) as any;
    if (!patient) {
      res.status(404).json({ error: `Unknown patient_id: ${patient_id}` });
      return;
    }

    // Physiological sanity validation (reject impossible artifacts cleanly)
    const hr = heart_rate !== undefined && heart_rate !== null ? Number(heart_rate) : null;
    const ox = spo2 !== undefined && spo2 !== null ? Number(spo2) : null;
    const temp = temperature_c !== undefined && temperature_c !== null ? Number(temperature_c) : null;
    const sys = systolic_bp !== undefined && systolic_bp !== null ? Number(systolic_bp) : null;
    const dia = diastolic_bp !== undefined && diastolic_bp !== null ? Number(diastolic_bp) : null;
    const sq = signal_quality !== undefined ? Math.max(0, Math.min(100, Number(signal_quality))) : 100;

    if (hr !== null && (isNaN(hr) || hr < 20 || hr > 250)) {
      res.status(422).json({ error: 'Invalid heart_rate range (expected 20–250 BPM).' });
      return;
    }
    if (ox !== null && (isNaN(ox) || ox < 50 || ox > 100)) {
      res.status(422).json({ error: 'Invalid spo2 range (expected 50–100%).' });
      return;
    }
    if (temp !== null && (isNaN(temp) || temp < 30 || temp > 45)) {
      res.status(422).json({ error: 'Invalid temperature_c range (expected 30–45°C).' });
      return;
    }

    const recTime = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString();

    // Duplicate reading guard (same device + patient + timestamp within 1s)
    const dup = db
      .prepare(`SELECT id FROM vital_readings WHERE patient_id = ? AND device_id = ? AND recorded_at = ? LIMIT 1`)
      .get(String(patient_id), String(device_id), recTime);
    if (dup) {
      res.status(200).json({ ok: true, deduplicated: true });
      return;
    }

    // Update hardware device status
    db.prepare(
      `UPDATE devices
       SET connection_status = ?, signal_quality = ?, battery_pct = COALESCE(?, battery_pct), last_seen_at = ?
       WHERE device_id = ?`
    ).run(sq < 50 ? 'Degraded' : 'Connected', sq, battery_pct !== undefined ? Number(battery_pct) : null, recTime, String(device_id));

    const rInfo = db
      .prepare(
        `INSERT INTO vital_readings (
          patient_id, device_id, sensor_type, heart_rate, spo2, temperature_c,
          systolic_bp, diastolic_bp, signal_quality, data_quality_note, is_simulated, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        String(patient_id),
        String(device_id),
        String(sensor_type),
        hr,
        ox,
        temp,
        sys,
        dia,
        sq,
        sq < 50 ? 'Degraded hardware signal quality' : 'Live ESP32 Hardware Capture',
        recTime
      );

    const outcome = analyzePatientReading({
      patient_id: String(patient_id),
      device_id: String(device_id),
      heart_rate: hr,
      spo2: ox,
      temperature_c: temp,
      systolic_bp: sys,
      diastolic_bp: dia,
      signal_quality: sq,
      is_simulated: 0,
    });

    broadcast('reading:new', {
      readingId: Number(rInfo.lastInsertRowid),
      patient_id,
      device_id,
      heart_rate: hr,
      spo2: ox,
      temperature_c: temp,
      systolic_bp: sys,
      diastolic_bp: dia,
      signal_quality: sq,
      monitoring_status: outcome.monitoringStatus,
      is_simulated: 0,
      recorded_at: recTime,
    });
    if (outcome.generatedAlert) broadcast('alert:new', outcome.generatedAlert);

    res.status(201).json({
      ok: true,
      reading_id: Number(rInfo.lastInsertRowid),
      monitoring_status: outcome.monitoringStatus,
      baseline: outcome.baselineSummary,
    });
  });

  // ESP32 AD8232 ECG Batch Ingestion Endpoint
  router.post('/patient/ecg', requireDeviceAuth, (req: AuthedRequest, res) => {
    const { patient_id, device_id, sampling_rate_hz, samples, lead_off, signal_quality, estimated_hr, timestamp } = req.body || {};
    if (!patient_id || !device_id || !Array.isArray(samples)) {
      res.status(400).json({ error: 'patient_id, device_id, and samples[] array are required.' });
      return;
    }
    const cleanSamples = samples.slice(0, 1000).map(Number).filter((n) => !isNaN(n));
    const sq = signal_quality !== undefined ? Number(signal_quality) : lead_off ? 0 : 95;
    const recTime = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString();

    db.prepare(`UPDATE devices SET connection_status = ?, signal_quality = ?, last_seen_at = ? WHERE device_id = ?`).run(
      lead_off ? 'Degraded' : 'Connected',
      sq,
      recTime,
      String(device_id)
    );

    const info = db
      .prepare(
        `INSERT INTO ecg_recordings (
          patient_id, device_id, sampling_rate_hz, samples_json, lead_off, signal_quality, estimated_hr, rhythm_note, is_simulated, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        String(patient_id),
        String(device_id),
        Number(sampling_rate_hz || 250),
        JSON.stringify(cleanSamples),
        lead_off ? 1 : 0,
        sq,
        estimated_hr ? Number(estimated_hr) : null,
        lead_off ? 'AD8232 Electrode Lead-Off Detected' : 'AD8232 Single-Lead Hardware Capture (Non-diagnostic)',
        recTime
      );

    broadcast('ecg:new', {
      id: Number(info.lastInsertRowid),
      patient_id,
      device_id,
      sampling_rate_hz: Number(sampling_rate_hz || 250),
      samples: cleanSamples,
      lead_off: Boolean(lead_off),
      signal_quality: sq,
      estimated_hr: estimated_hr || null,
      recorded_at: recTime,
    });

    res.status(201).json({ ok: true, recording_id: Number(info.lastInsertRowid) });
  });

  // ==================== ALERTS & AI INSIGHTS ====================
  router.get('/alerts', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    let where = '';
    const params: any[] = [];
    if (user.role === 'doctor') {
      where = 'WHERE p.assigned_doctor_id = ?';
      params.push(user.doctor_id || -1);
    } else if (user.role === 'nurse') {
      const wIds = user.authorized_ward_ids || [];
      if (wIds.length === 0) {
        res.json({ alerts: [] });
        return;
      }
      where = `WHERE p.ward_id IN (${wIds.map(() => '?').join(',')})`;
      params.push(...wIds);
    }

    const rows = db
      .prepare(
        `SELECT a.*, p.full_name as patient_name, w.name as ward_name, bed.bed_number,
          ack_u.full_name as acknowledged_by_name, res_u.full_name as resolved_by_name
         FROM alerts a
         JOIN patients p ON p.patient_id = a.patient_id
         LEFT JOIN wards w ON w.id = p.ward_id
         LEFT JOIN beds bed ON bed.id = p.bed_id
         LEFT JOIN users ack_u ON ack_u.id = a.acknowledged_by_user_id
         LEFT JOIN users res_u ON res_u.id = a.resolved_by_user_id
         ${where}
         ORDER BY
           CASE a.status WHEN 'Escalated' THEN 1 WHEN 'Active' THEN 2 WHEN 'Acknowledged' THEN 3 ELSE 4 END,
           a.created_at DESC
         LIMIT 120`
      )
      .all(...params);

    res.json({ alerts: rows });
  });

  router.post('/alerts/:alertId/acknowledge', requireAuth, (req: AuthedRequest, res) => {
    const alertId = Number(req.params.alertId);
    const alert = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as any;
    if (!alert) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    if (!canAccessPatient(req.user!, alert.patient_id)) {
      res.status(403).json({ error: 'Access denied to acknowledge this alert.' });
      return;
    }
    db.prepare(`UPDATE alerts SET status = 'Acknowledged', acknowledged_by_user_id = ?, acknowledged_at = datetime('now') WHERE id = ?`).run(
      req.user!.id,
      alertId
    );
    recordAuditLog(req.user!, 'ACKNOWLEDGE_ALERT', 'Alert', alert.alert_code, `Acknowledged alert for ${alert.patient_id}`);
    broadcast('alert:updated', { id: alertId, status: 'Acknowledged' });
    res.json({ ok: true });
  });

  router.post('/alerts/:alertId/escalate', requireAuth, (req: AuthedRequest, res) => {
    const alertId = Number(req.params.alertId);
    const alert = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as any;
    if (!alert) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    if (!canAccessPatient(req.user!, alert.patient_id)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    db.prepare(`UPDATE alerts SET status = 'Escalated', severity = 'Urgent' WHERE id = ?`).run(alertId);
    recordAuditLog(req.user!, 'ESCALATE_ALERT', 'Alert', alert.alert_code, `Escalated alert for ${alert.patient_id}`);
    broadcast('alert:updated', { id: alertId, status: 'Escalated' });
    res.json({ ok: true });
  });

  router.post('/alerts/:alertId/resolve', requireAuth, (req: AuthedRequest, res) => {
    const alertId = Number(req.params.alertId);
    const alert = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as any;
    if (!alert) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    if (!canAccessPatient(req.user!, alert.patient_id)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const note = String(req.body?.resolution_note || 'Reviewed and cleared by clinical staff');
    db.prepare(
      `UPDATE alerts SET status = 'Resolved', resolved_by_user_id = ?, resolved_at = datetime('now'), resolution_note = ? WHERE id = ?`
    ).run(req.user!.id, note, alertId);
    recordAuditLog(req.user!, 'RESOLVE_ALERT', 'Alert', alert.alert_code, note);
    broadcast('alert:updated', { id: alertId, status: 'Resolved' });
    res.json({ ok: true });
  });

  router.get('/ai-insights', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    let where = '';
    const params: any[] = [];
    if (user.role === 'doctor') {
      where = 'WHERE p.assigned_doctor_id = ?';
      params.push(user.doctor_id || -1);
    } else if (user.role === 'nurse') {
      const wIds = user.authorized_ward_ids || [];
      if (wIds.length === 0) {
        res.json({ insights: [] });
        return;
      }
      where = `WHERE p.ward_id IN (${wIds.map(() => '?').join(',')})`;
      params.push(...wIds);
    }

    const rows = db
      .prepare(
        `SELECT ai.*, p.full_name as patient_name, w.name as ward_name
         FROM ai_insights ai
         JOIN patients p ON p.patient_id = ai.patient_id
         LEFT JOIN wards w ON w.id = p.ward_id
         ${where}
         ORDER BY ai.created_at DESC LIMIT 60`
      )
      .all(...params) as any[];

    res.json({
      insights: rows.map((r) => ({
        ...r,
        parameters_involved: JSON.parse(r.parameters_involved || '[]'),
      })),
    });
  });

  router.post('/ai-insights/:id/confirm', requireAuth, requireRole(['admin', 'doctor']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const insight = db.prepare('SELECT * FROM ai_insights WHERE id = ?').get(id) as any;
    if (!insight) {
      res.status(404).json({ error: 'Insight not found' });
      return;
    }
    if (!canAccessPatient(req.user!, insight.patient_id)) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    db.prepare(`UPDATE ai_insights SET category = 'clinician_confirmed' WHERE id = ?`).run(id);
    recordAuditLog(req.user!, 'CONFIRM_INSIGHT', 'AIInsight', String(id), `Clinician confirmed review of AI insight for ${insight.patient_id}`);
    res.json({ ok: true });
  });

  // ==================== SHIFT HANDOVERS & AUDIT LOGS ====================
  router.get('/handovers', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const wardId = req.query.ward_id ? Number(req.query.ward_id) : null;
    if (wardId && !canAccessWard(user, wardId)) {
      res.status(403).json({ error: 'Access denied to ward handovers.' });
      return;
    }
    let query = `
      SELECT h.*, w.name as ward_name, w.code as ward_code
      FROM shift_handovers h
      JOIN wards w ON w.id = h.ward_id
    `;
    const params: any[] = [];
    if (wardId) {
      query += ' WHERE h.ward_id = ?';
      params.push(wardId);
    } else if (user.role === 'nurse') {
      const wIds = user.authorized_ward_ids || [];
      if (wIds.length === 0) {
        res.json({ handovers: [] });
        return;
      }
      query += ` WHERE h.ward_id IN (${wIds.map(() => '?').join(',')})`;
      params.push(...wIds);
    }
    query += ' ORDER BY h.handover_at DESC LIMIT 30';
    res.json({ handovers: db.prepare(query).all(...params) });
  });

  router.post('/handovers', requireAuth, requireRole(['admin', 'nurse']), (req: AuthedRequest, res) => {
    const { ward_id, incoming_nurse_name, summary_notes, pending_tasks } = req.body || {};
    if (!ward_id || !incoming_nurse_name || !summary_notes) {
      res.status(400).json({ error: 'Ward, incoming nurse name, and handover summary are required.' });
      return;
    }
    if (!canAccessWard(req.user!, Number(ward_id))) {
      res.status(403).json({ error: 'Access denied: you are not assigned to this ward.' });
      return;
    }

    const unackAlerts = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM alerts a JOIN patients p ON p.patient_id = a.patient_id
           WHERE p.ward_id = ? AND a.status IN ('Active', 'Escalated')`
        )
        .get(Number(ward_id)) as any
    ).c;

    const devIssues = (
      db
        .prepare(`SELECT COUNT(*) as c FROM devices WHERE ward_id = ? AND connection_status != 'Connected'`)
        .get(Number(ward_id)) as any
    ).c;

    const info = db
      .prepare(
        `INSERT INTO shift_handovers (
          ward_id, outgoing_nurse_id, outgoing_nurse_name, incoming_nurse_name,
          summary_notes, pending_tasks, unacknowledged_alerts_count, device_issues_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        Number(ward_id),
        req.user!.nurse_id || null,
        req.user!.full_name,
        String(incoming_nurse_name).trim(),
        String(summary_notes).trim(),
        String(pending_tasks || 'Routine hourly vital checks'),
        unackAlerts,
        devIssues
      );

    recordAuditLog(req.user!, 'SHIFT_HANDOVER', 'Ward', String(ward_id), `Handover logged to ${incoming_nurse_name}`);
    const created = db
      .prepare(`SELECT h.*, w.name as ward_name, w.code as ward_code FROM shift_handovers h JOIN wards w ON w.id = h.ward_id WHERE h.id = ?`)
      .get(info.lastInsertRowid);
    broadcast('handover:updated', created);
    res.status(201).json(created);
  });

  router.post('/handovers/:id/resolve', requireAuth, requireRole(['admin', 'nurse']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const handover = db.prepare(`SELECT * FROM shift_handovers WHERE id = ?`).get(id) as any;
    if (!handover) {
      res.status(404).json({ error: 'Handover record not found.' });
      return;
    }
    if (!canAccessWard(req.user!, Number(handover.ward_id))) {
      res.status(403).json({ error: 'Access denied: you are not assigned to this ward.' });
      return;
    }
    const note = String(req.body?.resolution_note || 'Completed pending handover tasks').trim();
    db.prepare(
      `UPDATE shift_handovers
       SET status = 'Resolved', resolved_by_name = ?, resolved_at = datetime('now'), resolution_note = ?
       WHERE id = ?`
    ).run(req.user!.full_name, note, id);

    recordAuditLog(req.user!, 'RESOLVE_HANDOVER', 'ShiftHandover', String(id), `Resolved shift handover in ward ${handover.ward_id}`);
    const updated = db
      .prepare(`SELECT h.*, w.name as ward_name, w.code as ward_code FROM shift_handovers h JOIN wards w ON w.id = h.ward_id WHERE h.id = ?`)
      .get(id);
    broadcast('handover:updated', updated);
    res.json(updated);
  });

  router.get('/audit-logs', requireAuth, requireRole(['admin']), (_req, res) => {
    const logs = db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 150`).all();
    res.json({ logs });
  });

  // ==================== ISOLATED DEMO / SIMULATION MODE ====================
  router.get('/simulation/status', requireAuth, (_req, res) => {
    res.json(getSimulationStatus());
  });

  router.post('/simulation/control', requireAuth, (req: AuthedRequest, res) => {
    const { action, scenario } = req.body || {};
    if (!['start', 'stop', 'tick'].includes(action)) {
      res.status(400).json({ error: 'Action must be start, stop, or tick.' });
      return;
    }
    const next = controlSimulation(action, scenario as SimulationScenario | undefined);
    recordAuditLog(req.user!, 'SIMULATION_CONTROL', 'Simulation', action, `Scenario: ${next.scenario}`);
    res.json(next);
  });

  return router;
}
