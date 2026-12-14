import React, { useEffect, useState } from 'react';
import { Building2, UserPlus, CalendarClock, ArrowRightLeft, ShieldCheck, ClipboardList, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AlertItem,
  AuthUser,
  DeviceRecord,
  DoctorRecord,
  HospitalBlock,
  NurseRecord,
  PatientRecord,
  ShiftItem,
  WardItem,
} from '../types';
import { formatShortTime } from './StatusBadge';

const SPECIALIZATIONS = [
  'Cardiologist',
  'Neurologist',
  'Pulmonologist',
  'General Physician',
  'Orthopedic Specialist',
  'Nephrologist',
  'Gastroenterologist',
  'Endocrinologist',
  'Oncologist',
  'Other',
];

export function HospitalAdminView({
  blocks,
  doctors,
  nurses,
  patients,
  devices,
  shifts,
  onRefresh,
}: {
  blocks: HospitalBlock[];
  doctors: DoctorRecord[];
  nurses: NurseRecord[];
  patients: PatientRecord[];
  devices: DeviceRecord[];
  shifts: ShiftItem[];
  onRefresh: () => void;
}) {
  const [subTab, setSubTab] = useState<'doctors' | 'nurses' | 'patients' | 'wards' | 'shifts' | 'audit'>('doctors');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [resetTarget, setResetTarget] = useState<{ userId: number; name: string } | null>(null);
  const [resetNewPass, setResetNewPass] = useState('');

  // Quick-populate sample clinical staff (Admin sets password, never hardcoded)
  const [staffSeedPass, setStaffSeedPass] = useState('');

  // Doctor form
  const [docForm, setDocForm] = useState({
    doctor_code: 'DOC-101',
    full_name: '',
    email: '',
    phone: '',
    username: '',
    password: '',
    primary_specialization: 'Cardiologist',
    assigned_block_id: '',
    department: 'Cardiology',
  });

  // Nurse form + filters
  const [nurseForm, setNurseForm] = useState({
    nurse_code: 'NRS-101',
    full_name: '',
    email: '',
    phone: '',
    username: '',
    password: '',
    assigned_block_id: '',
    ward_ids: [] as number[],
    default_shift: 'Morning',
  });
  const [nurseFilterWard, setNurseFilterWard] = useState('');
  const [nurseFilterShift, setNurseFilterShift] = useState('');

  // Patient form + Transfer form
  const [patForm, setPatForm] = useState({
    patient_id: '',
    full_name: '',
    age: '55',
    gender: 'Male',
    contact_phone: '',
    emergency_contact: '',
    primary_condition: '',
    block_id: '',
    ward_id: '',
    bed_id: '',
    assigned_doctor_id: '',
    assigned_nurse_id: '',
    device_id: '',
  });
  const [transferTarget, setTransferTarget] = useState({
    patient_id: '',
    to_block_id: '',
    to_ward_id: '',
    to_bed_id: '',
    to_doctor_id: '',
    to_nurse_id: '',
    reason: 'Step-down clinical transfer',
  });

  // Block & Ward forms
  const [blockForm, setBlockForm] = useState({ code: '', name: '', specialty_focus: '' });
  const [wardForm, setWardForm] = useState({ block_id: '', code: '', name: '', ward_type: 'Telemetry', bed_capacity: '6' });

  // Shift form
  const [shiftForm, setShiftForm] = useState({
    nurse_id: '',
    ward_id: '',
    shift_type: 'Morning',
    shift_date: new Date().toISOString().slice(0, 10),
    start_time: '07:00',
    end_time: '15:00',
  });

  const allWards: (WardItem & { block_name: string })[] = blocks.flatMap((b) =>
    b.wards.map((w) => ({ ...w, block_name: b.name }))
  );

  useEffect(() => {
    if (subTab === 'audit') {
      apiFetch<{ logs: any[] }>('/api/v1/audit-logs')
        .then((r) => setAuditLogs(r.logs || []))
        .catch(() => {});
    }
  }, [subTab]);

  const runAction = async (fn: () => Promise<void>, successText: string) => {
    setError('');
    setMessage('');
    try {
      await fn();
      setMessage(successText);
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const patSelectedWard = allWards.find((w) => String(w.id) === patForm.ward_id);
  const transferSelectedWard = allWards.find((w) => String(w.id) === transferTarget.to_ward_id);

  const filteredNurses = nurses.filter((n) => {
    if (nurseFilterShift && n.default_shift !== nurseFilterShift) return false;
    if (nurseFilterWard && !n.assigned_wards.some((w) => String(w.ward_id) === nurseFilterWard)) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            Hospital Administration & Access Governance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Exclusive Administrator console for creating staff accounts, managing blocks/wards, admitting/transferring patients, and shift scheduling
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          {[
            { id: 'doctors', label: 'Doctors' },
            { id: 'nurses', label: 'Nurses' },
            { id: 'patients', label: 'Patients & Transfers' },
            { id: 'wards', label: 'Blocks & Wards' },
            { id: 'shifts', label: 'Shift Schedule' },
            { id: 'audit', label: 'Audit Logs' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as any)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-white dark:bg-[#101B2D] text-[#101B2D] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Sample Clinical Staff Initialization (Admin sets the staff password explicitly) */}
      {doctors.length === 0 && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div>
            <p className="font-semibold text-[#101B2D] dark:text-white">
              Quick-Initialize Sample Doctors & Ward Nurses
            </p>
            <p className="text-slate-600 dark:text-slate-300 mt-0.5">
              Populate Cardiologist (dr.vance), Neurologist (dr.okafor), Pulmonologist (dr.zhou) & 3 Ward Nurses using a temporary password you choose.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={staffSeedPass}
              onChange={(e) => setStaffSeedPass(e.target.value)}
              placeholder="Staff password (min 6 chars)"
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#09111E]"
            />
            <button
              type="button"
              onClick={() =>
                runAction(async () => {
                  await apiFetch('/api/v1/admin/seed-demo-staff', {
                    method: 'POST',
                    body: JSON.stringify({ staff_password: staffSeedPass }),
                  });
                }, 'Sample doctors and ward nurses created and linked to demo wards.')
              }
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
            >
              Initialize Clinical Staff
            </button>
          </div>
        </div>
      )}

      {message && (
        <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* ==================== DOCTORS ==================== */}
      {subTab === 'doctors' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await apiFetch('/api/v1/doctors', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...docForm,
                    assigned_block_id: docForm.assigned_block_id ? Number(docForm.assigned_block_id) : null,
                    specializations: [docForm.primary_specialization],
                  }),
                });
                setDocForm({ ...docForm, doctor_code: `DOC-${Math.floor(102 + Math.random() * 800)}`, full_name: '', email: '', username: '', password: '' });
              }, 'Doctor account created successfully.');
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 text-xs"
          >
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-blue-600" /> Add Doctor Account
            </h3>
            <input required placeholder="Doctor ID (e.g. DOC-101)" value={docForm.doctor_code} onChange={(e) => setDocForm({ ...docForm, doctor_code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <input required placeholder="Full Name" value={docForm.full_name} onChange={(e) => setDocForm({ ...docForm, full_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <input required type="email" placeholder="Email Address" value={docForm.email} onChange={(e) => setDocForm({ ...docForm, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <input placeholder="Phone Number" value={docForm.phone} onChange={(e) => setDocForm({ ...docForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <div className="grid grid-cols-2 gap-2">
              <input required placeholder="Username" value={docForm.username} onChange={(e) => setDocForm({ ...docForm, username: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              <input required type="password" minLength={6} placeholder="Temp Password" value={docForm.password} onChange={(e) => setDocForm({ ...docForm, password: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            </div>
            <select value={docForm.primary_specialization} onChange={(e) => setDocForm({ ...docForm, primary_specialization: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              {SPECIALIZATIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select value={docForm.assigned_block_id} onChange={(e) => setDocForm({ ...docForm, assigned_block_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="">Assign Hospital Block...</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <input required placeholder="Department" value={docForm.department} onChange={(e) => setDocForm({ ...docForm, department: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <button type="submit" className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer">
              Create Doctor Account
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-3 px-4">Doctor ID</th>
                  <th className="py-3 px-4">Name & Username</th>
                  <th className="py-3 px-4">Specialization</th>
                  <th className="py-3 px-4">Block / Dept</th>
                  <th className="py-3 px-4 text-right">Patients</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {doctors.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4 font-mono-tabular font-semibold text-blue-600 dark:text-blue-400">{d.doctor_code}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold">{d.full_name}</p>
                      <p className="text-slate-400 font-mono-tabular">{d.username} · {d.email}</p>
                    </td>
                    <td className="py-3 px-4">{d.specializations.join(', ')}</td>
                    <td className="py-3 px-4">{d.block_name || d.department}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular">{d.assigned_patient_count}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget({ userId: d.user_id, name: d.full_name });
                          setResetNewPass('');
                        }}
                        className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Reset Pass
                      </button>
                      <button
                        onClick={() =>
                          runAction(async () => {
                            await apiFetch(`/api/v1/doctors/${d.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ is_active: !d.is_active }),
                            });
                          }, `Updated ${d.full_name} account status.`)
                        }
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                          d.is_active ? 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-slate-500 bg-slate-100 dark:bg-slate-800'
                        }`}
                      >
                        {d.is_active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== NURSES ==================== */}
      {subTab === 'nurses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await apiFetch('/api/v1/nurses', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...nurseForm,
                    assigned_block_id: nurseForm.assigned_block_id ? Number(nurseForm.assigned_block_id) : null,
                  }),
                });
                setNurseForm({ ...nurseForm, nurse_code: `NRS-${Math.floor(102 + Math.random() * 800)}`, full_name: '', email: '', username: '', password: '', ward_ids: [] });
              }, 'Nurse account created and assigned.');
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 text-xs"
          >
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-teal-600" /> Add Nurse Account
            </h3>
            <input required placeholder="Nurse ID (e.g. NRS-101)" value={nurseForm.nurse_code} onChange={(e) => setNurseForm({ ...nurseForm, nurse_code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <input required placeholder="Full Name" value={nurseForm.full_name} onChange={(e) => setNurseForm({ ...nurseForm, full_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <input required type="email" placeholder="Email Address" value={nurseForm.email} onChange={(e) => setNurseForm({ ...nurseForm, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <div className="grid grid-cols-2 gap-2">
              <input required placeholder="Username" value={nurseForm.username} onChange={(e) => setNurseForm({ ...nurseForm, username: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              <input required type="password" minLength={6} placeholder="Temp Password" value={nurseForm.password} onChange={(e) => setNurseForm({ ...nurseForm, password: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            </div>
            <select value={nurseForm.assigned_block_id} onChange={(e) => setNurseForm({ ...nurseForm, assigned_block_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="">Select Hospital Block...</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <div>
              <p className="text-[11px] text-slate-500 mb-1">Authorized Ward(s):</p>
              <div className="max-h-28 overflow-y-auto space-y-1 border border-slate-200 dark:border-slate-700 rounded-lg p-2">
                {allWards.map((w) => (
                  <label key={w.id} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={nurseForm.ward_ids.includes(w.id)}
                      onChange={(e) => {
                        setNurseForm((prev) => ({
                          ...prev,
                          ward_ids: e.target.checked
                            ? [...prev.ward_ids, w.id]
                            : prev.ward_ids.filter((id) => id !== w.id),
                        }));
                      }}
                    />
                    <span>{w.name} ({w.code})</span>
                  </label>
                ))}
              </div>
            </div>
            <select value={nurseForm.default_shift} onChange={(e) => setNurseForm({ ...nurseForm, default_shift: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="Morning">Morning Shift</option>
              <option value="Evening">Evening Shift</option>
              <option value="Night">Night Shift</option>
              <option value="Custom">Custom Shift</option>
            </select>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold cursor-pointer">
              Create Nurse Account
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <select value={nurseFilterWard} onChange={(e) => setNurseFilterWard(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D]">
                <option value="">All Wards</option>
                {allWards.map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
              <select value={nurseFilterShift} onChange={(e) => setNurseFilterShift(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D]">
                <option value="">All Shifts</option>
                <option value="Morning">Morning</option>
                <option value="Evening">Evening</option>
                <option value="Night">Night</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-3 px-4">Nurse ID</th>
                    <th className="py-3 px-4">Nurse Name</th>
                    <th className="py-3 px-4">Block</th>
                    <th className="py-3 px-4">Assigned Ward(s)</th>
                    <th className="py-3 px-4">Shift</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredNurses.map((n) => (
                    <tr key={n.id}>
                      <td className="py-3 px-4 font-mono-tabular font-semibold text-teal-600 dark:text-teal-400">{n.nurse_code}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold">{n.full_name}</p>
                        <p className="text-slate-400 font-mono-tabular">{n.username} · {n.email}</p>
                      </td>
                      <td className="py-3 px-4">{n.block_name || '—'}</td>
                      <td className="py-3 px-4">{n.assigned_wards.map((w) => w.ward_name).join(', ') || 'Unassigned'}</td>
                      <td className="py-3 px-4">{n.default_shift}</td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget({ userId: n.user_id, name: n.full_name });
                            setResetNewPass('');
                          }}
                          className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Reset Pass
                        </button>
                        <span className="font-semibold">{n.duty_status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const target = resetTarget;
              const pass = resetNewPass;
              setResetTarget(null);
              runAction(async () => {
                await apiFetch(`/api/v1/users/${target.userId}/password`, {
                  method: 'PATCH',
                  body: JSON.stringify({ new_password: pass }),
                });
              }, `Password updated for ${target.name}.`);
            }}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D] p-6 space-y-4 text-xs"
          >
            <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-white">
              Reset Password for {resetTarget.name}
            </h4>
            <input
              type="password"
              required
              minLength={6}
              autoFocus
              value={resetNewPass}
              onChange={(e) => setResetNewPass(e.target.value)}
              placeholder="New password (minimum 6 characters)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
              >
                Save Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== PATIENTS & TRANSFERS ==================== */}
      {subTab === 'patients' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await apiFetch('/api/v1/patients', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...patForm,
                    age: Number(patForm.age),
                    block_id: Number(patForm.block_id),
                    ward_id: Number(patForm.ward_id),
                    bed_id: Number(patForm.bed_id),
                    assigned_doctor_id: patForm.assigned_doctor_id ? Number(patForm.assigned_doctor_id) : null,
                    assigned_nurse_id: patForm.assigned_nurse_id ? Number(patForm.assigned_nurse_id) : null,
                  }),
                });
                setPatForm({ ...patForm, patient_id: '', full_name: '', primary_condition: '' });
              }, 'Patient admitted and assigned to ward, bed, doctor, and nurse.');
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 text-xs"
          >
            <h3 className="font-display text-sm font-bold">Register & Admit New Patient</h3>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Patient ID (auto if empty)" value={patForm.patient_id} onChange={(e) => setPatForm({ ...patForm, patient_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              <input required placeholder="Full Name" value={patForm.full_name} onChange={(e) => setPatForm({ ...patForm, full_name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              <input required type="number" placeholder="Age" value={patForm.age} onChange={(e) => setPatForm({ ...patForm, age: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              <select value={patForm.gender} onChange={(e) => setPatForm({ ...patForm, gender: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </select>
            </div>
            <input required placeholder="Primary Condition" value={patForm.primary_condition} onChange={(e) => setPatForm({ ...patForm, primary_condition: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <div className="grid grid-cols-3 gap-2">
              <select required value={patForm.block_id} onChange={(e) => setPatForm({ ...patForm, block_id: e.target.value, ward_id: '', bed_id: '' })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">1. Block...</option>
                {blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select required value={patForm.ward_id} onChange={(e) => setPatForm({ ...patForm, ward_id: e.target.value, bed_id: '' })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">2. Ward...</option>
                {allWards.filter((w) => String(w.block_id) === patForm.block_id).map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
              <select required value={patForm.bed_id} onChange={(e) => setPatForm({ ...patForm, bed_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">3. Free Bed...</option>
                {patSelectedWard?.beds.filter((b) => !b.is_occupied).map((b) => (
                  <option key={b.id} value={b.id}>{b.bed_number}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={patForm.assigned_doctor_id} onChange={(e) => setPatForm({ ...patForm, assigned_doctor_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">4. Assign Doctor...</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name} ({d.primary_specialization})</option>)}
              </select>
              <select value={patForm.assigned_nurse_id} onChange={(e) => setPatForm({ ...patForm, assigned_nurse_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">5. Assign Nurse...</option>
                {nurses.map((n) => <option key={n.id} value={n.id}>{n.full_name}</option>)}
              </select>
            </div>
            <select value={patForm.device_id} onChange={(e) => setPatForm({ ...patForm, device_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="">Optional: Bind Monitoring Device...</option>
              {devices.filter((d) => !d.patient_id).map((d) => <option key={d.device_id} value={d.device_id}>{d.device_id}</option>)}
            </select>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer">
              Admit Patient
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await apiFetch(`/api/v1/patients/${transferTarget.patient_id}/transfer`, {
                  method: 'POST',
                  body: JSON.stringify({
                    to_block_id: Number(transferTarget.to_block_id),
                    to_ward_id: Number(transferTarget.to_ward_id),
                    to_bed_id: Number(transferTarget.to_bed_id),
                    to_doctor_id: transferTarget.to_doctor_id ? Number(transferTarget.to_doctor_id) : undefined,
                    to_nurse_id: transferTarget.to_nurse_id ? Number(transferTarget.to_nurse_id) : undefined,
                    reason: transferTarget.reason,
                  }),
                });
              }, 'Patient transferred and staff visibility updated.');
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 text-xs"
          >
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-teal-600" /> Transfer Patient & Update Assignments
            </h3>
            <select required value={transferTarget.patient_id} onChange={(e) => setTransferTarget({ ...transferTarget, patient_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="">Select Admitted Patient...</option>
              {patients.map((p) => (
                <option key={p.patient_id} value={p.patient_id}>
                  {p.patient_id} — {p.full_name} ({p.ward_name})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <select required value={transferTarget.to_block_id} onChange={(e) => setTransferTarget({ ...transferTarget, to_block_id: e.target.value, to_ward_id: '', to_bed_id: '' })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">Target Block...</option>
                {blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select required value={transferTarget.to_ward_id} onChange={(e) => setTransferTarget({ ...transferTarget, to_ward_id: e.target.value, to_bed_id: '' })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">Target Ward...</option>
                {allWards.filter((w) => String(w.block_id) === transferTarget.to_block_id).map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
              <select required value={transferTarget.to_bed_id} onChange={(e) => setTransferTarget({ ...transferTarget, to_bed_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">Target Bed...</option>
                {transferSelectedWard?.beds.filter((b) => !b.is_occupied).map((b) => (
                  <option key={b.id} value={b.id}>{b.bed_number}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={transferTarget.to_doctor_id} onChange={(e) => setTransferTarget({ ...transferTarget, to_doctor_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">Reassign Doctor (optional)...</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name} ({d.primary_specialization})</option>)}
              </select>
              <select value={transferTarget.to_nurse_id} onChange={(e) => setTransferTarget({ ...transferTarget, to_nurse_id: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                <option value="">Reassign Nurse (optional)...</option>
                {nurses.map((n) => <option key={n.id} value={n.id}>{n.full_name}</option>)}
              </select>
            </div>
            <input required placeholder="Transfer Reason" value={transferTarget.reason} onChange={(e) => setTransferTarget({ ...transferTarget, reason: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <button type="submit" className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold cursor-pointer">
              Execute Ward Transfer
            </button>
          </form>
        </div>
      )}

      {/* ==================== BLOCKS & WARDS ==================== */}
      {subTab === 'wards' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await apiFetch('/api/v1/blocks', { method: 'POST', body: JSON.stringify(blockForm) });
                  setBlockForm({ code: '', name: '', specialty_focus: '' });
                }, 'Hospital block created.');
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-2.5"
            >
              <h4 className="font-display text-sm font-bold flex items-center gap-2"><Building2 className="w-4 h-4 text-blue-600" /> Add Hospital Block</h4>
              <div className="grid grid-cols-3 gap-2">
                <input required placeholder="Code (BLK-E)" value={blockForm.code} onChange={(e) => setBlockForm({ ...blockForm, code: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
                <input required placeholder="Block Name" value={blockForm.name} onChange={(e) => setBlockForm({ ...blockForm, name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
                <input required placeholder="Specialty Focus" value={blockForm.specialty_focus} onChange={(e) => setBlockForm({ ...blockForm, specialty_focus: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              </div>
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer">Add Block</button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await apiFetch('/api/v1/wards', { method: 'POST', body: JSON.stringify({ ...wardForm, block_id: Number(wardForm.block_id), bed_capacity: Number(wardForm.bed_capacity) }) });
                  setWardForm({ block_id: '', code: '', name: '', ward_type: 'Telemetry', bed_capacity: '6' });
                }, 'Ward and beds created.');
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-2.5"
            >
              <h4 className="font-display text-sm font-bold">Add Ward to Block</h4>
              <div className="grid grid-cols-4 gap-2">
                <select required value={wardForm.block_id} onChange={(e) => setWardForm({ ...wardForm, block_id: e.target.value })} className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
                  <option value="">Block...</option>
                  {blocks.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
                </select>
                <input required placeholder="Code (CW-3)" value={wardForm.code} onChange={(e) => setWardForm({ ...wardForm, code: e.target.value })} className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
                <input required placeholder="Ward Name" value={wardForm.name} onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })} className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
                <input required type="number" min={1} max={30} placeholder="Beds" value={wardForm.bed_capacity} onChange={(e) => setWardForm({ ...wardForm, bed_capacity: e.target.value })} className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              </div>
              <button type="submit" className="px-4 py-2 rounded-lg bg-teal-600 text-white font-semibold cursor-pointer">Create Ward</button>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {blocks.map((b) => (
              <div key={b.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-bold">{b.name}</h4>
                  <span className="text-xs font-mono-tabular text-slate-400">{b.code} · {b.specialty_focus}</span>
                </div>
                <div className="space-y-2 text-xs">
                  {b.wards.map((w) => (
                    <div key={w.id} className="flex items-center justify-between p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                      <div>
                        <p className="font-semibold">{w.name} ({w.code})</p>
                        <p className="text-slate-400">{w.ward_type}</p>
                      </div>
                      <span className="font-mono-tabular font-semibold">
                        {w.occupied_beds} / {w.total_beds} beds occupied
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SHIFTS ==================== */}
      {subTab === 'shifts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await apiFetch('/api/v1/shifts', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...shiftForm,
                    nurse_id: Number(shiftForm.nurse_id),
                    ward_id: Number(shiftForm.ward_id),
                  }),
                });
              }, 'Shift allocated successfully.');
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 text-xs"
          >
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-blue-600" /> Allocate Nurse Shift
            </h3>
            <select required value={shiftForm.nurse_id} onChange={(e) => setShiftForm({ ...shiftForm, nurse_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="">Select Nurse...</option>
              {nurses.map((n) => <option key={n.id} value={n.id}>{n.full_name} ({n.nurse_code})</option>)}
            </select>
            <select required value={shiftForm.ward_id} onChange={(e) => setShiftForm({ ...shiftForm, ward_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="">Select Ward...</option>
              {allWards.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
            <select value={shiftForm.shift_type} onChange={(e) => setShiftForm({ ...shiftForm, shift_type: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              <option value="Morning">Morning (07:00–15:00)</option>
              <option value="Evening">Evening (15:00–23:00)</option>
              <option value="Night">Night (23:00–07:00)</option>
              <option value="Custom">Custom</option>
            </select>
            <input required type="date" value={shiftForm.shift_date} onChange={(e) => setShiftForm({ ...shiftForm, shift_date: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <div className="grid grid-cols-2 gap-2">
              <input required type="time" value={shiftForm.start_time} onChange={(e) => setShiftForm({ ...shiftForm, start_time: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
              <input required type="time" value={shiftForm.end_time} onChange={(e) => setShiftForm({ ...shiftForm, end_time: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer">
              Schedule Shift (Conflict-Checked)
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-3 px-4">Nurse</th>
                  <th className="py-3 px-4">Block / Ward</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Shift & Hours</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shifts.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 px-4 font-semibold">{s.nurse_name} ({s.nurse_code})</td>
                    <td className="py-3 px-4">{s.ward_name} ({s.ward_code})</td>
                    <td className="py-3 px-4 font-mono-tabular">{s.shift_date}</td>
                    <td className="py-3 px-4 font-mono-tabular">{s.shift_type} · {s.start_time}–{s.end_time}</td>
                    <td className="py-3 px-4 text-right font-semibold">{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== AUDIT LOGS ==================== */}
      {subTab === 'audit' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono-tabular text-slate-400">{formatShortTime(l.created_at)}</td>
                  <td className="py-2.5 px-4 font-semibold">{l.actor_username} ({l.actor_role})</td>
                  <td className="py-2.5 px-4 font-mono-tabular text-blue-600 dark:text-blue-400">{l.action}</td>
                  <td className="py-2.5 px-4 font-mono-tabular">{l.target_type}:{l.target_id}</td>
                  <td className="py-2.5 px-4">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ShiftHandoverView({
  user,
  blocks,
  patients,
  alerts,
  refreshTrigger = 0,
}: {
  user: AuthUser;
  blocks: HospitalBlock[];
  patients: PatientRecord[];
  alerts: AlertItem[];
  refreshTrigger?: number;
}) {
  const authorizedWards = blocks.flatMap((b) => b.wards);
  const [wardId, setWardId] = useState<string>(String(authorizedWards[0]?.id || ''));
  const [incomingNurse, setIncomingNurse] = useState('');
  const [summary, setSummary] = useState('');
  const [tasks, setTasks] = useState('');
  const [handovers, setHandovers] = useState<any[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'resolved'>('all');
  const [resolutionNotes, setResolutionNotes] = useState<Record<number, string>>({});
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  useEffect(() => {
    if (!wardId && authorizedWards.length > 0) {
      setWardId(String(authorizedWards[0].id));
    }
  }, [authorizedWards, wardId]);

  useEffect(() => {
    apiFetch<{ handovers: any[] }>('/api/v1/handovers')
      .then((r) => setHandovers(r.handovers || []))
      .catch(() => {});
  }, [refreshTrigger]);

  const submitHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      const created = await apiFetch('/api/v1/handovers', {
        method: 'POST',
        body: JSON.stringify({
          ward_id: Number(wardId),
          incoming_nurse_name: incomingNurse,
          summary_notes: summary,
          pending_tasks: tasks,
        }),
      });
      setHandovers((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setIncomingNurse('');
      setSummary('');
      setTasks('');
      setStatusMsg('Shift handover logged and timestamped.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to record shift handover.');
    }
  };

  const resolveHandover = async (id: number) => {
    setErrorMsg('');
    setResolvingId(id);
    try {
      const note = (resolutionNotes[id] || '').trim();
      const updated = await apiFetch<any>(`/api/v1/handovers/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          resolution_note: note || 'Completed handover review and pending tasks',
        }),
      });
      setHandovers((prev) => prev.map((h) => (h.id === id ? updated : h)));
      setResolutionNotes((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to mark handover resolved.');
    } finally {
      setResolvingId(null);
    }
  };

  const openAlertsCount = alerts.filter((a) => a.status === 'Active' || a.status === 'Escalated').length;
  const pendingCount = handovers.filter((h) => (h.status || 'Pending') !== 'Resolved').length;
  const resolvedCount = handovers.filter((h) => h.status === 'Resolved').length;

  const visibleHandovers = handovers.filter((h) => {
    const isResolved = h.status === 'Resolved';
    if (filter === 'pending') return !isResolved;
    if (filter === 'resolved') return isResolved;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            Nursing Shift Handover & Continuity Log
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Explicit, auditable ward responsibility transfer between outgoing and incoming nursing staff
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-1 text-xs self-start">
          {(
            [
              { id: 'all', label: `All (${handovers.length})` },
              { id: 'pending', label: `Pending (${pendingCount})` },
              { id: 'resolved', label: `Resolved (${resolvedCount})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                filter === t.id
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#101B2D] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {(user.role === 'nurse' || user.role === 'admin') && (
          <form
            onSubmit={submitHandover}
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 text-xs self-start"
          >
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-teal-600" /> Record Explicit Shift Handover
            </h3>
            <p className="text-slate-500">
              Ward Snapshot: <strong>{patients.length}</strong> admitted patients ·{' '}
              <strong>{openAlertsCount}</strong> unacknowledged alerts
            </p>
            <select required value={wardId} onChange={(e) => setWardId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]">
              {authorizedWards.map((w) => (
                <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
              ))}
            </select>
            <input required placeholder="Incoming Nurse Name" value={incomingNurse} onChange={(e) => setIncomingNurse(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <textarea required rows={3} placeholder="Patient status summary, sensor observations, unstable trends..." value={summary} onChange={(e) => setSummary(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <input placeholder="Pending Tasks (e.g. Check SIM-P002 MAX30102 placement at 16:00)" value={tasks} onChange={(e) => setTasks(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]" />
            <button type="submit" className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold cursor-pointer">
              Confirm & Record Handover
            </button>
            {statusMsg && <p className="text-emerald-600 font-medium">{statusMsg}</p>}
          </form>
        )}

        <div className="lg:col-span-7 space-y-3">
          {visibleHandovers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#101B2D] p-8 text-center text-xs text-slate-500">
              {filter === 'all' ? 'No shift handovers recorded yet.' : `No ${filter} shift handovers.`}
            </div>
          ) : (
            visibleHandovers.map((h) => {
              const isResolved = h.status === 'Resolved';
              return (
                <div key={h.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 text-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#101B2D] dark:text-white">
                      {h.ward_name || `Ward #${h.ward_id}`}: {h.outgoing_nurse_name} → {h.incoming_nurse_name}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`font-semibold ${
                          isResolved ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isResolved ? 'Resolved' : 'Pending'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-mono-tabular text-slate-400">{formatShortTime(h.handover_at)}</span>
                    </div>
                  </div>

                  <p className="text-slate-600 dark:text-slate-300">{h.summary_notes}</p>
                  <p className={isResolved ? 'text-slate-500 dark:text-slate-400 line-through' : 'text-teal-700 dark:text-teal-400 font-medium'}>
                    Pending: {h.pending_tasks}
                  </p>
                  <p className="font-mono-tabular text-slate-400">
                    Unacknowledged alerts at handover: {h.unacknowledged_alerts_count} · Device issues: {h.device_issues_count}
                  </p>

                  {isResolved ? (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Resolved by <strong>{h.resolved_by_name || h.incoming_nurse_name}</strong>
                        {h.resolved_at ? ` · ${formatShortTime(h.resolved_at)}` : ''}
                        {h.resolution_note ? ` · ${h.resolution_note}` : ''}
                      </span>
                    </div>
                  ) : (
                    (user.role === 'nurse' || user.role === 'admin') && (
                      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          placeholder="Optional resolution note (e.g. Checked BP for patient 101, stable)"
                          value={resolutionNotes[h.id] || ''}
                          onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [h.id]: e.target.value }))}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#09111E] text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        <button
                          type="button"
                          disabled={resolvingId === h.id}
                          onClick={() => resolveHandover(h.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{resolvingId === h.id ? 'Resolving...' : 'Mark Resolved'}</span>
                        </button>
                      </div>
                    )
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
