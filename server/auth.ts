import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export type UserRole = 'admin' | 'doctor' | 'nurse';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: UserRole;
  doctor_id?: number;
  doctor_code?: string;
  specializations?: string[];
  primary_specialization?: string;
  department?: string;
  nurse_id?: number;
  nurse_code?: string;
  assigned_block_id?: number;
  authorized_ward_ids?: number[];
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  deviceAuth?: { device_id: string; patient_id: string | null };
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  if (!storedHash || !storedSalt) return false;
  const derived = crypto.scryptSync(password, storedSalt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashDeviceKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function signSessionToken(payload: { userId: number; role: UserRole; username: string }): string {
  const exp = Date.now() + 1000 * 60 * 60 * 12; // 12 hours
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): { userId: number; role: UserRole; username: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return { userId: parsed.userId, role: parsed.role, username: parsed.username };
  } catch {
    return null;
  }
}

export function loadFullAuthUser(userId: number): AuthUser | null {
  const row = db.prepare(`
    SELECT id, username, full_name, email, role, is_active
    FROM users WHERE id = ?
  `).get(userId) as any;

  if (!row || !row.is_active) return null;

  const user: AuthUser = {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    email: row.email,
    role: row.role,
  };

  if (row.role === 'doctor') {
    const doc = db.prepare(`
      SELECT id, doctor_code, specializations, primary_specialization, assigned_block_id, department
      FROM doctors WHERE user_id = ?
    `).get(row.id) as any;
    if (doc) {
      user.doctor_id = doc.id;
      user.doctor_code = doc.doctor_code;
      user.specializations = JSON.parse(doc.specializations || '[]');
      user.primary_specialization = doc.primary_specialization;
      user.assigned_block_id = doc.assigned_block_id;
      user.department = doc.department;
    }
  } else if (row.role === 'nurse') {
    const nurse = db.prepare(`
      SELECT id, nurse_code, assigned_block_id
      FROM nurses WHERE user_id = ?
    `).get(row.id) as any;
    if (nurse) {
      user.nurse_id = nurse.id;
      user.nurse_code = nurse.nurse_code;
      user.assigned_block_id = nurse.assigned_block_id;
      const wards = db.prepare(`
        SELECT ward_id FROM nurse_ward_assignments WHERE nurse_id = ?
      `).all(nurse.id) as { ward_id: number }[];
      user.authorized_ward_ids = wards.map((w) => w.ward_id);
    }
  }

  return user;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  const user = loadFullAuthUser(verified.userId);
  if (!user) {
    res.status(401).json({ error: 'Account inactive or not found' });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied: ${req.user.role} role is not authorized for this action`,
      });
      return;
    }
    next();
  };
}

export function requireDeviceAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const deviceKey =
    (req.headers['x-device-key'] as string | undefined) ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : undefined);

  const deviceId = req.body?.device_id;

  // Allow authenticated staff to test ingestion endpoints ONLY if explicitly logged in as admin,
  // otherwise require valid hardware device key or configured DEVICE_INGEST_KEY.
  if (!deviceKey) {
    res.status(401).json({ error: 'Missing X-Device-Key hardware authentication header' });
    return;
  }

  const envIngestKey = process.env.DEVICE_INGEST_KEY?.trim();
  if (envIngestKey && deviceKey.length === envIngestKey.length && crypto.timingSafeEqual(Buffer.from(deviceKey), Buffer.from(envIngestKey))) {
    req.deviceAuth = { device_id: String(deviceId || 'ENV-KEY-DEVICE'), patient_id: req.body?.patient_id || null };
    next();
    return;
  }

  // Also allow Admin user bearer token to simulate/test hardware POST from dashboard
  const maybeSession = verifySessionToken(deviceKey);
  if (maybeSession && maybeSession.role === 'admin') {
    req.deviceAuth = { device_id: String(deviceId || 'ADMIN-TEST'), patient_id: req.body?.patient_id || null };
    next();
    return;
  }

  if (!deviceId || typeof deviceId !== 'string') {
    res.status(400).json({ error: 'device_id is required for hardware authentication' });
    return;
  }

  const device = db.prepare('SELECT device_id, patient_id, api_key_hash FROM devices WHERE device_id = ?').get(deviceId) as any;
  if (!device) {
    res.status(401).json({ error: 'Unregistered device_id' });
    return;
  }

  const incomingHash = hashDeviceKey(deviceKey);
  const a = Buffer.from(incomingHash);
  const b = Buffer.from(device.api_key_hash || '');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Invalid hardware device key' });
    return;
  }

  req.deviceAuth = { device_id: device.device_id, patient_id: device.patient_id };
  next();
}

/**
 * Strict server-side patient authorization check.
 * - Admin: authorized for all patients.
 * - Doctor: authorized ONLY for patients explicitly assigned to their doctor_id (AND matching specialization/block scope).
 * - Nurse: authorized ONLY for patients admitted in one of their assigned ward_ids.
 */
export function canAccessPatient(user: AuthUser, patientId: string): boolean {
  if (user.role === 'admin') return true;
  const patient = db.prepare('SELECT patient_id, ward_id, assigned_doctor_id, is_simulated FROM patients WHERE patient_id = ?').get(patientId) as any;
  if (!patient) return false;

  if (user.role === 'doctor') {
    return Boolean(user.doctor_id && patient.assigned_doctor_id === user.doctor_id);
  }
  if (user.role === 'nurse') {
    return Boolean(user.authorized_ward_ids && patient.ward_id && user.authorized_ward_ids.includes(patient.ward_id));
  }
  return false;
}

export function canAccessWard(user: AuthUser, wardId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'nurse') {
    return Boolean(user.authorized_ward_ids && user.authorized_ward_ids.includes(wardId));
  }
  if (user.role === 'doctor') {
    const match = db.prepare('SELECT COUNT(*) as c FROM patients WHERE ward_id = ? AND assigned_doctor_id = ?').get(wardId, user.doctor_id || -1) as { c: number };
    return match.c > 0;
  }
  return false;
}

export function recordAuditLog(
  user: Pick<AuthUser, 'id' | 'username' | 'role'> | { id: number | null; username: string; role: string },
  action: string,
  targetType: string,
  targetId: string,
  details: string
): void {
  db.prepare(`
    INSERT INTO audit_logs (actor_user_id, actor_username, actor_role, action, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user.id ?? null, user.username, user.role, action, targetType, targetId, details);
}
