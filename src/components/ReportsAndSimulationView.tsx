import React, { useState } from 'react';
import { FileDown, Play, Square, SkipForward, Sun, Moon, FlaskConical } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { generatePatientPdfReport } from '../lib/pdfReport';
import type { AuthUser, PatientRecord, SimulationStatus } from '../types';

export function ReportsCenterView({ patients }: { patients: PatientRecord[] }) {
  const [selectedPid, setSelectedPid] = useState(patients[0]?.patient_id || '');
  const [exporting, setExporting] = useState(false);

  const handleDownload = async () => {
    if (!selectedPid) return;
    setExporting(true);
    try {
      const data = await apiFetch(`/api/v1/patients/${selectedPid}/report-data`);
      generatePatientPdfReport(data);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
          Patient History & Clinical PDF Reports
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Generate downloadable PDF patient monitoring reports containing vital summaries, trend graphs, alerts, and AI insights
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-6 max-w-2xl space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold">Select Authorized Patient Record</label>
          <select
            value={selectedPid}
            onChange={(e) => setSelectedPid(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
          >
            {patients.map((p) => (
              <option key={p.patient_id} value={p.patient_id}>
                {p.patient_id} — {p.full_name} ({p.ward_name || 'Unassigned'}) {p.is_simulated ? '[DEMO]' : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          disabled={!selectedPid || exporting}
          onClick={handleDownload}
          className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <FileDown className="w-4 h-4" />
          <span>{exporting ? 'Generating PDF...' : 'Download Patient Clinical Report (PDF)'}</span>
        </button>
      </div>
    </div>
  );
}

export function SettingsAndDemoView({
  user,
  darkMode,
  onToggleTheme,
  simStatus,
  onSimUpdated,
}: {
  user: AuthUser;
  darkMode: boolean;
  onToggleTheme: () => void;
  simStatus: SimulationStatus;
  onSimUpdated: (s: SimulationStatus) => void;
}) {
  const [scenario, setScenario] = useState(simStatus.scenario);
  const [busy, setBusy] = useState(false);

  const sendSim = async (action: 'start' | 'stop' | 'tick') => {
    setBusy(true);
    try {
      const next = await apiFetch<SimulationStatus>('/api/v1/simulation/control', {
        method: 'POST',
        body: JSON.stringify({ action, scenario }),
      });
      onSimUpdated(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
          Platform Settings & Isolated Demonstration Mode
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Configure appearance preferences and control isolated demonstration scenarios without affecting physical hardware patient records
        </p>
      </div>

      {/* Appearance & Account */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
          <h3 className="font-display text-sm font-bold">Visual Theme</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Switch between clinical light mode and low-glare hospital night shift dark mode.
          </p>
          <button
            onClick={onToggleTheme}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-600" />}
            <span>{darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-1.5 text-xs">
          <h3 className="font-display text-sm font-bold mb-2">Authenticated Session Profile</h3>
          <p><strong>Name:</strong> {user.full_name}</p>
          <p><strong>Username:</strong> <span className="font-mono-tabular">{user.username}</span></p>
          <p><strong>Role:</strong> {user.role.toUpperCase()}</p>
          {user.primary_specialization && <p><strong>Specialization:</strong> {user.primary_specialization}</p>}
          {user.authorized_ward_ids && <p><strong>Authorized Wards:</strong> {user.authorized_ward_ids.length} ward(s)</p>}
        </div>
      </div>

      {/* Isolated Demonstration & Simulation Controller */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FlaskConical className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <div>
              <h3 className="font-display text-sm font-bold">Isolated Sensor Simulation & Scenario Engine</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Streams synthetic readings strictly to SIM-P001..SIM-P005 demo records. Real hardware records remain untouched.
              </p>
            </div>
          </div>
          <span className={`text-xs font-mono-tabular font-semibold ${simStatus.running ? 'text-emerald-600' : 'text-slate-500'}`}>
            {simStatus.running ? `LIVE STREAMING (Tick #${simStatus.tickCount})` : 'STOPPED'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-semibold mb-1.5">Demonstration Scenario</label>
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
            >
              <option value="normal">Normal Baseline Physiology</option>
              <option value="gradual_deterioration">Gradual Deterioration (SIM-P002 HR ↑ + SpO₂ ↓)</option>
              <option value="respiratory_drop">Respiratory Hypoxemia Drop (SIM-P003 SpO₂ ↓)</option>
              <option value="fever_tachycardia">Fever + Tachycardia Onset (SIM-P004)</option>
              <option value="sensor_disconnect">Wearable Disconnection Event (SIM-P005 Offline)</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            {!simStatus.running ? (
              <button
                disabled={busy}
                onClick={() => sendSim('start')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Demo Stream</span>
              </button>
            ) : (
              <button
                disabled={busy}
                onClick={() => sendSim('stop')}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Stream</span>
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => sendSim('tick')}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Single Step</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
