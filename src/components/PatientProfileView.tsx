import React, { useEffect, useState } from 'react';
import { ArrowLeft, FileDown, MessageSquarePlus, Cpu, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { generatePatientPdfReport } from '../lib/pdfReport';
import type { AIInsight, AlertItem, EcgRecording, PatientRecord, VitalReading } from '../types';
import { EcgWaveformChart, VitalTrendChart } from './ClinicalCharts';
import { formatShortTime, MonitoringStatusLabel, SeverityLabel } from './StatusBadge';

export function PatientProfileView({
  patientId,
  onBack,
  refreshTrigger,
}: {
  patientId: string;
  onBack: () => void;
  refreshTrigger: number;
}) {
  const [patient, setPatient] = useState<PatientRecord | null>(null);
  const [readings, setReadings] = useState<VitalReading[]>([]);
  const [ecgList, setEcgList] = useState<EcgRecording[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [insights, setInsights] = useState<AIInsight[]>([]);
  const [observations, setObservations] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] = useState('Nursing Observation');
  const [savingNote, setSavingNote] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadAll() {
      try {
        const [detailRes, readRes, ecgRes, obsRes, repRes] = await Promise.all([
          apiFetch<{ patient: PatientRecord; transfers: any[] }>(`/api/v1/patients/${patientId}`),
          apiFetch<{ readings: VitalReading[] }>(`/api/v1/patients/${patientId}/readings?limit=60`),
          apiFetch<{ recordings: EcgRecording[] }>(`/api/v1/patients/${patientId}/ecg`),
          apiFetch<{ observations: any[] }>(`/api/v1/patients/${patientId}/observations`),
          apiFetch<{ alerts: AlertItem[]; insights: AIInsight[] }>(`/api/v1/patients/${patientId}/report-data`),
        ]);
        if (!active) return;
        setPatient(detailRes.patient);
        setTransfers(detailRes.transfers || []);
        setReadings(readRes.readings || []);
        setEcgList(ecgRes.recordings || []);
        setObservations(obsRes.observations || []);
        setAlerts(repRes.alerts || []);
        setInsights(repRes.insights || []);
      } catch (err: any) {
        if (active) setError(err.message);
      }
    }
    loadAll();
    return () => {
      active = false;
    };
  }, [patientId, refreshTrigger]);

  const handleAddObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    setSavingNote(true);
    try {
      const created = await apiFetch(`/api/v1/patients/${patientId}/observations`, {
        method: 'POST',
        body: JSON.stringify({ note_type: noteType, content: noteContent }),
      });
      setObservations((prev) => [created, ...prev]);
      setNoteContent('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingNote(false);
    }
  };

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-[#101B2D] p-8 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>
        <button onClick={onBack} className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white cursor-pointer">
          Return to Monitoring
        </button>
      </div>
    );
  }

  if (!patient) {
    return <div className="p-8 text-sm text-slate-500">Loading patient telemetry profile...</div>;
  }

  const latest = readings[readings.length - 1];
  const isDisconnected = patient.device_status === 'Offline' || patient.monitoring_status === 'Offline';
  const hrSeries = readings.map((r) => ({ label: formatShortTime(r.recorded_at), value: r.heart_rate }));
  const spo2Series = readings.map((r) => ({ label: formatShortTime(r.recorded_at), value: r.spo2 }));
  const tempSeries = readings.map((r) => ({ label: formatShortTime(r.recorded_at), value: r.temperature_c }));
  const bpSeries = readings.map((r) => ({ label: formatShortTime(r.recorded_at), value: r.systolic_bp, secondaryValue: r.diastolic_bp }));

  const validHrs = readings.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number');
  const baselineHr = validHrs.length >= 5 ? validHrs.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, validHrs.length - 1) : null;
  const validSpo2 = readings.map((r) => r.spo2).filter((v): v is number => typeof v === 'number');
  const baselineSpo2 = validSpo2.length >= 5 ? validSpo2.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, validSpo2.length - 1) : null;

  const latestEcg = ecgList[0];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            title="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono-tabular font-semibold text-blue-600 dark:text-blue-400">{patient.patient_id}</span>
              <span>·</span>
              <span className="font-mono-tabular">{patient.mrn}</span>
              <span>·</span>
              <span>{patient.block_name} / {patient.ward_name} ({patient.bed_number})</span>
              {patient.is_simulated === 1 && (
                <>
                  <span>·</span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">SIMULATED DEMO DATA</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-3 mt-0.5">
              <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">{patient.full_name}</h2>
              <MonitoringStatusLabel status={patient.monitoring_status} />
            </div>
          </div>
        </div>

        <button
          onClick={() => generatePatientPdfReport({ patient, readings, alerts, insights, observations })}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-2 cursor-pointer"
        >
          <FileDown className="w-4 h-4" />
          <span>Export PDF Report</span>
        </button>
      </div>

      {/* Disconnected Hardware Warning */}
      {isDisconnected && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Wearable Device Disconnected ({patient.device_id || 'Unassigned'})</p>
            <p className="mt-0.5">
              Live values are hidden so stale measurements are never presented as active telemetry. Historical recordings remain accessible below.
            </p>
          </div>
        </div>
      )}

      {/* Clinical Profile Metadata + Live Vital Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-2 text-xs">
          <p className="font-semibold text-[#101B2D] dark:text-white">Clinical Context</p>
          <p className="text-slate-600 dark:text-slate-300">{patient.age} yrs · {patient.gender}</p>
          <p className="text-slate-500 dark:text-slate-400">Condition: {patient.primary_condition}</p>
          <p className="text-slate-500 dark:text-slate-400">Doctor: {patient.doctor_name || 'Unassigned'}</p>
          <p className="text-slate-500 dark:text-slate-400">Nurse: {patient.nurse_name || 'Ward team'}</p>
          <p className="text-slate-500 dark:text-slate-400 font-mono-tabular flex items-center gap-1 pt-1">
            <Cpu className="w-3.5 h-3.5" /> {patient.device_id || 'No Device'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Heart Rate · MAX30102</p>
          <p className="font-mono-tabular text-2xl font-bold text-[#101B2D] dark:text-white mt-2">
            {!isDisconnected && latest?.heart_rate ? Math.round(latest.heart_rate) : '--'}{' '}
            <span className="text-xs font-normal text-slate-400">BPM</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono-tabular">
            Baseline: {baselineHr ? `${baselineHr.toFixed(1)} BPM` : 'Collecting'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Blood Oxygen · MAX30102</p>
          <p className="font-mono-tabular text-2xl font-bold text-[#101B2D] dark:text-white mt-2">
            {!isDisconnected && latest?.spo2 ? latest.spo2.toFixed(1) : '--'}{' '}
            <span className="text-xs font-normal text-slate-400">%</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono-tabular">
            Baseline: {baselineSpo2 ? `${baselineSpo2.toFixed(1)}%` : 'Collecting'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Skin Temp · MAX30205</p>
          <p className="font-mono-tabular text-2xl font-bold text-[#101B2D] dark:text-white mt-2">
            {!isDisconnected && latest?.temperature_c ? latest.temperature_c.toFixed(1) : '--'}{' '}
            <span className="text-xs font-normal text-slate-400">°C</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Quality: {latest?.signal_quality ?? '--'}%
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Blood Pressure · Digital Cuff</p>
          <p className="font-mono-tabular text-2xl font-bold text-[#101B2D] dark:text-white mt-2">
            {!isDisconnected && latest?.systolic_bp ? `${latest.systolic_bp}/${latest.diastolic_bp ?? '--'}` : '--'}{' '}
            <span className="text-xs font-normal text-slate-400">mmHg</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Validated external BP monitor</p>
        </div>
      </div>

      {/* Interactive Vital Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <VitalTrendChart title="Heart Rate Trend (MAX30102)" unit="BPM" data={hrSeries} color="#E11D48" baselineValue={baselineHr} minBound={50} maxBound={130} />
        <VitalTrendChart title="Blood Oxygen Saturation (SpO₂)" unit="%" data={spo2Series} color="#2563EB" baselineValue={baselineSpo2} minBound={86} maxBound={100} />
        <VitalTrendChart title="Body Temperature Trend (MAX30205)" unit="°C" data={tempSeries} color="#D97706" minBound={35.5} maxBound={39.5} />
        <VitalTrendChart title="Blood Pressure (Systolic / Diastolic)" unit="mmHg" data={bpSeries} color="#0D9488" secondaryColor="#64748B" minBound={60} maxBound={165} />
      </div>

      {/* AD8232 ECG Snapshot */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-display text-base font-semibold text-[#101B2D] dark:text-white">
            ECG Capture · AD8232 Battery-Isolated Module
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {latestEcg ? `${latestEcg.rhythm_note} · ${formatShortTime(latestEcg.recorded_at)}` : 'No ECG capture recorded'}
          </span>
        </div>
        <EcgWaveformChart
          samples={latestEcg?.samples || []}
          samplingRateHz={latestEcg?.sampling_rate_hz || 250}
          leadOff={Boolean(latestEcg?.lead_off)}
          signalQuality={latestEcg?.signal_quality ?? 0}
        />
      </div>

      {/* Bottom Split: AI Insights & Nursing Observations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-[#101B2D] dark:text-white">
            Explainable AI Analysis & Alert History
          </h3>
          {insights.length === 0 && alerts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All monitored parameters remain within this patient's personal baseline window.
            </p>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {insights.map((ins) => (
                <div key={ins.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <SeverityLabel severity={ins.severity} />
                    <span className="font-mono-tabular text-slate-400">{ins.category.replace('_', ' ')}</span>
                  </div>
                  <p className="font-medium text-[#101B2D] dark:text-white">{ins.what_changed}</p>
                  <p className="text-slate-500 dark:text-slate-400">{ins.baseline_comparison}</p>
                  <p className="text-blue-600 dark:text-blue-400">Review: {ins.review_guidance}</p>
                </div>
              ))}
              {alerts.map((al) => (
                <div key={al.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{al.title}</span>
                    <span className="font-mono-tabular text-slate-500">{al.status}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{al.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-[#101B2D] dark:text-white">
            Clinical & Nursing Observations
          </h3>
          <form onSubmit={handleAddObservation} className="flex gap-2">
            <select
              value={noteType}
              onChange={(e) => setNoteType(e.target.value)}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
            >
              <option>Nursing Observation</option>
              <option>Sensor Placement Check</option>
              <option>Physician Note</option>
            </select>
            <input
              type="text"
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder="Record bedside observation or action taken..."
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
            />
            <button
              type="submit"
              disabled={savingNote}
              className="px-3 py-2 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </form>

          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {observations.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No observations recorded yet.</p>
            ) : (
              observations.map((o) => (
                <div key={o.id} className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-[#101B2D] dark:text-slate-200">
                      {o.author_name} · {o.note_type}
                    </span>
                    <span className="font-mono-tabular">{formatShortTime(o.created_at)}</span>
                  </div>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{o.content}</p>
                </div>
              ))
            )}
          </div>

          {transfers.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <p className="font-semibold mb-1">Admission & Transfer History</p>
              {transfers.map((t) => (
                <p key={t.id} className="text-slate-500 dark:text-slate-400">
                  {formatShortTime(t.transferred_at)}: {t.from_ward_name || 'Admission'} → {t.to_ward_name} ({t.reason})
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
