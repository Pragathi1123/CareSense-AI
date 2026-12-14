import React, { useMemo, useState } from 'react';
import { Search, ArrowUpDown, Radio, Cpu, HeartPulse, Wind, Thermometer, Gauge, ChevronRight } from 'lucide-react';
import type { AlertItem, AuthUser, HospitalOverview, PatientRecord } from '../types';
import { formatShortTime, MonitoringStatusLabel } from './StatusBadge';

export function OverviewDashboard({
  user,
  overview,
  patients,
  alerts,
  activeSpecialty,
  activeWardName,
  onSelectPatient,
  onNavigate,
}: {
  user: AuthUser;
  overview: HospitalOverview | null;
  patients: PatientRecord[];
  alerts: AlertItem[];
  activeSpecialty: string | null;
  activeWardName: string | null;
  onSelectPatient: (patientId: string) => void;
  onNavigate: (tab: any) => void;
}) {
  const kpis = [
    { label: 'Total Monitored Patients', value: overview?.totalPatients ?? patients.length, tone: 'text-[#101B2D] dark:text-white' },
    { label: 'Stable Patients', value: overview?.stablePatients ?? 0, tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Attention Required', value: overview?.attentionPatients ?? 0, tone: 'text-amber-600 dark:text-amber-400' },
    { label: 'Critical / Urgent Alerts', value: overview?.criticalAlerts ?? 0, tone: 'text-red-600 dark:text-red-400' },
    { label: 'Connected Devices', value: overview?.connectedDevices ?? 0, tone: 'text-teal-600 dark:text-teal-400' },
    { label: 'Offline Devices', value: overview?.offlineDevices ?? 0, tone: 'text-slate-500 dark:text-slate-400' },
  ];

  const statusCounts = useMemo(() => {
    const total = Math.max(1, patients.length);
    return [
      { label: 'Stable', count: patients.filter((p) => p.monitoring_status === 'Stable').length, color: 'bg-emerald-600' },
      { label: 'Attention', count: patients.filter((p) => p.monitoring_status === 'Attention').length, color: 'bg-amber-500' },
      { label: 'Urgent', count: patients.filter((p) => p.monitoring_status === 'Urgent').length, color: 'bg-red-600' },
      { label: 'Offline', count: patients.filter((p) => p.monitoring_status === 'Offline').length, color: 'bg-slate-400' },
    ].map((s) => ({ ...s, pct: Math.round((s.count / total) * 100) }));
  }, [patients]);

  const alertCounts = useMemo(() => {
    return [
      { label: 'Urgent', count: alerts.filter((a) => a.severity === 'Urgent' && a.status !== 'Resolved').length, bar: 'bg-red-600' },
      { label: 'Attention', count: alerts.filter((a) => a.severity === 'Attention' && a.status !== 'Resolved').length, bar: 'bg-amber-500' },
      { label: 'Informational', count: alerts.filter((a) => a.severity === 'Informational' && a.status !== 'Resolved').length, bar: 'bg-blue-600' },
    ];
  }, [alerts]);

  return (
    <div className="space-y-6">
      {/* Role Scope Context Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            {user.role === 'admin'
              ? 'Hospital Operations & Monitoring Overview'
              : user.role === 'doctor'
                ? `${activeSpecialty || user.primary_specialization || 'Clinical'} Specialist Dashboard`
                : `Ward Monitoring Console${activeWardName ? ` — ${activeWardName}` : ''}`}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {user.role === 'admin'
              ? 'Real-time oversight across all hospital blocks, wards, staff, and wearable devices'
              : user.role === 'doctor'
                ? `Showing strictly assigned patients under ${user.department || 'your department'}`
                : 'Showing all patients admitted to your administrator-authorized ward(s)'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate('monitoring')}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            All Patients
          </button>
          <button
            onClick={() => onNavigate('alerts')}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
          >
            Review Alerts ({alerts.filter((a) => a.status === 'Active' || a.status === 'Escalated').length})
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{k.label}</p>
            <p className={`font-mono-tabular text-2xl font-bold mt-2 ${k.tone}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Admin-only Hospital Infrastructure Strip */}
      {user.role === 'admin' && overview?.totalBlocks !== undefined && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Hospital Blocks</span>
            <p className="font-mono-tabular text-base font-semibold mt-0.5">{overview.totalBlocks}</p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Active Wards</span>
            <p className="font-mono-tabular text-base font-semibold mt-0.5">{overview.totalWards}</p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Occupied Beds</span>
            <p className="font-mono-tabular text-base font-semibold mt-0.5">{overview.occupiedBeds}</p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Available Beds</span>
            <p className="font-mono-tabular text-base font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {overview.availableBeds}
            </p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Registered Doctors</span>
            <p className="font-mono-tabular text-base font-semibold mt-0.5">{overview.totalDoctors}</p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Registered Nurses</span>
            <p className="font-mono-tabular text-base font-semibold mt-0.5">{overview.totalNurses}</p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Staff On Duty</span>
            <p className="font-mono-tabular text-base font-semibold text-teal-600 dark:text-teal-400 mt-0.5">
              {overview.staffOnDuty}
            </p>
          </div>
        </div>
      )}

      {/* Live Patient Cards Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-base font-semibold text-[#101B2D] dark:text-white">
            Live Patient Monitoring Overview
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any patient card for full sensor history & AI baseline analysis
          </span>
        </div>

        {patients.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#101B2D] p-10 text-center">
            <p className="text-sm font-semibold text-[#101B2D] dark:text-white">No Authorized Patients Assigned</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              {user.role === 'admin'
                ? 'Register patients or initialize clinical staff in Hospital Administration to assign beds and wearables.'
                : 'Your account currently has no patients assigned in this ward or specialty scope. Contact the Hospital Administrator.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {patients.map((p) => {
              const isOffline = p.device_status === 'Offline' || p.monitoring_status === 'Offline';
              return (
                <button
                  key={p.patient_id}
                  onClick={() => onSelectPatient(p.patient_id)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 hover:border-blue-500 dark:hover:border-blue-500 transition-colors cursor-pointer group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">{p.patient_id}</span>
                        <span>·</span>
                        <span>{p.bed_number || p.ward_code || 'Unassigned'}</span>
                        {p.is_simulated === 1 && (
                          <>
                            <span>·</span>
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">DEMO DATA</span>
                          </>
                        )}
                      </div>
                      <h4 className="font-display text-base font-bold text-[#101B2D] dark:text-white mt-0.5 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {p.full_name}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                        {p.ward_name || 'No ward'} · {p.primary_condition}
                      </p>
                    </div>
                    <MonitoringStatusLabel status={p.monitoring_status} />
                  </div>

                  {/* Vitals Grid */}
                  <div className="grid grid-cols-4 gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <HeartPulse className="w-3 h-3 text-rose-500" /> HR
                      </span>
                      <p className="font-mono-tabular text-sm font-bold mt-0.5">
                        {!isOffline && p.latest_hr !== null ? `${Math.round(p.latest_hr)}` : '--'}
                        <span className="text-[10px] font-normal text-slate-400 ml-0.5">bpm</span>
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Wind className="w-3 h-3 text-blue-500" /> SpO₂
                      </span>
                      <p className="font-mono-tabular text-sm font-bold mt-0.5">
                        {!isOffline && p.latest_spo2 !== null ? `${p.latest_spo2.toFixed(1)}` : '--'}
                        <span className="text-[10px] font-normal text-slate-400 ml-0.5">%</span>
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Thermometer className="w-3 h-3 text-amber-500" /> Temp
                      </span>
                      <p className="font-mono-tabular text-sm font-bold mt-0.5">
                        {!isOffline && p.latest_temp !== null ? `${p.latest_temp.toFixed(1)}` : '--'}
                        <span className="text-[10px] font-normal text-slate-400 ml-0.5">°C</span>
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Gauge className="w-3 h-3 text-teal-500" /> BP
                      </span>
                      <p className="font-mono-tabular text-sm font-bold mt-0.5">
                        {!isOffline && p.latest_sys_bp ? `${p.latest_sys_bp}/${p.latest_dia_bp ?? '--'}` : '--'}
                      </p>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                    <span className="flex items-center gap-1.5 font-mono-tabular">
                      <Cpu className="w-3 h-3" />
                      {p.device_id || 'No wearable'} ({p.device_status || 'Offline'})
                    </span>
                    <span className="font-mono-tabular flex items-center gap-1">
                      {formatShortTime(p.latest_reading_at)}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Operational Distribution & Alert Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5">
          <h4 className="font-display text-sm font-semibold text-[#101B2D] dark:text-white mb-4">
            Patient Distribution by Operational Status
          </h4>
          <div className="space-y-3">
            {statusCounts.map((s) => (
              <div key={s.label}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">{s.label}</span>
                  <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                    {s.count} patients ({s.pct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className={`h-full ${s.color}`} style={{ width: `${s.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5">
          <h4 className="font-display text-sm font-semibold text-[#101B2D] dark:text-white mb-4">
            Active Alert Breakdown & Device Connectivity
          </h4>
          <div className="space-y-3">
            {alertCounts.map((a) => (
              <div key={a.label} className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium w-28">{a.label}</span>
                <div className="flex-1 mx-3 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className={`h-full ${a.bar}`} style={{ width: `${Math.min(100, a.count * 25)}%` }} />
                </div>
                <span className="font-mono-tabular font-semibold w-8 text-right">{a.count}</span>
              </div>
            ))}
          </div>
          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              Wearables Connected: <strong className="font-mono-tabular text-[#101B2D] dark:text-white">{overview?.connectedDevices ?? 0}</strong>
            </span>
            <span>
              Offline: <strong className="font-mono-tabular text-[#101B2D] dark:text-white">{overview?.offlineDevices ?? 0}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PatientMonitoringTable({
  patients,
  onSelectPatient,
}: {
  patients: PatientRecord[];
  onSelectPatient: (patientId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'real' | 'sim'>('all');
  const [sortBy, setSortBy] = useState<'priority' | 'hr' | 'spo2' | 'name'>('priority');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = patients.filter((p) => {
      if (statusFilter !== 'All' && p.monitoring_status !== statusFilter) return false;
      if (sourceFilter === 'real' && p.is_simulated === 1) return false;
      if (sourceFilter === 'sim' && p.is_simulated === 0) return false;
      if (!q) return true;
      return (
        p.patient_id.toLowerCase().includes(q) ||
        p.full_name.toLowerCase().includes(q) ||
        (p.ward_name || '').toLowerCase().includes(q) ||
        (p.primary_condition || '').toLowerCase().includes(q)
      );
    });

    const rank = { Urgent: 1, Attention: 2, Stable: 3, Offline: 4 };
    return [...list].sort((a, b) => {
      if (sortBy === 'priority') return (rank[a.monitoring_status] || 5) - (rank[b.monitoring_status] || 5);
      if (sortBy === 'hr') return (b.latest_hr || 0) - (a.latest_hr || 0);
      if (sortBy === 'spo2') return (a.latest_spo2 || 100) - (b.latest_spo2 || 100);
      return a.full_name.localeCompare(b.full_name);
    });
  }, [patients, search, statusFilter, sourceFilter, sortBy]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">Multi-Patient Monitoring</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live physiological table sorted by operational priority · Simulated records are explicitly marked DEMO
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, name, ward..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {['All', 'Urgent', 'Attention', 'Stable', 'Offline'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#101B2D] text-[#101B2D] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#101B2D] dark:hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D]"
          >
            <option value="all">All Sources</option>
            <option value="real">Live Hardware Patients</option>
            <option value="sim">Demo / Simulated Only</option>
          </select>

          <button
            onClick={() => setSortBy(sortBy === 'priority' ? 'hr' : sortBy === 'hr' ? 'spo2' : 'priority')}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D] flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>Sort: {sortBy === 'priority' ? 'Priority' : sortBy === 'hr' ? 'Heart Rate' : 'Lowest SpO₂'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-semibold">Patient ID / Name</th>
              <th className="py-3 px-4 font-semibold">Ward / Bed</th>
              <th className="py-3 px-4 font-semibold">Attending Staff</th>
              <th className="py-3 px-4 font-semibold text-right">Heart Rate</th>
              <th className="py-3 px-4 font-semibold text-right">SpO₂</th>
              <th className="py-3 px-4 font-semibold text-right">Temp</th>
              <th className="py-3 px-4 font-semibold text-right">Blood Pressure</th>
              <th className="py-3 px-4 font-semibold">Device</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              <th className="py-3 px-4 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-10 text-center text-slate-500 dark:text-slate-400">
                  No patients match the selected filters.
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const isOffline = p.device_status === 'Offline' || p.monitoring_status === 'Offline';
                return (
                  <tr
                    key={p.patient_id}
                    onClick={() => onSelectPatient(p.patient_id)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular font-semibold text-blue-600 dark:text-blue-400">
                          {p.patient_id}
                        </span>
                        {p.is_simulated === 1 && (
                          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">SIMULATED</span>
                        )}
                      </div>
                      <p className="font-semibold text-[#101B2D] dark:text-white">{p.full_name}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-[#101B2D] dark:text-slate-200">{p.ward_name || 'Unassigned'}</p>
                      <p className="font-mono-tabular text-slate-500 dark:text-slate-400">{p.bed_number || '—'}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p>{p.doctor_name || 'Unassigned'}</p>
                      <p className="text-slate-500 dark:text-slate-400">{p.nurse_name || 'Ward team'}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {!isOffline && p.latest_hr !== null ? `${Math.round(p.latest_hr)} bpm` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {!isOffline && p.latest_spo2 !== null ? `${p.latest_spo2.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {!isOffline && p.latest_temp !== null ? `${p.latest_temp.toFixed(1)}°C` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {!isOffline && p.latest_sys_bp ? `${p.latest_sys_bp}/${p.latest_dia_bp ?? '--'}` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-500 dark:text-slate-400">
                      {p.device_id || 'None'} · {p.device_status || 'Offline'}
                    </td>
                    <td className="py-3 px-4">
                      <MonitoringStatusLabel status={p.monitoring_status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">Open Profile</span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
