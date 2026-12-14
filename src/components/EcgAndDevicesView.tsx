import React, { useEffect, useState } from 'react';
import { Download, Cpu, Plus, Send, ShieldAlert, Wifi } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, DeviceRecord, EcgRecording, PatientRecord } from '../types';
import { EcgWaveformChart } from './ClinicalCharts';
import { formatShortTime } from './StatusBadge';

export function EcgAnalysisView({
  patients,
  refreshTrigger,
}: {
  patients: PatientRecord[];
  refreshTrigger: number;
}) {
  const [selectedPid, setSelectedPid] = useState<string>(patients[0]?.patient_id || '');
  const [recordings, setRecordings] = useState<EcgRecording[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (!selectedPid && patients.length > 0) {
      setSelectedPid(patients[0].patient_id);
    }
  }, [patients, selectedPid]);

  useEffect(() => {
    if (!selectedPid) return;
    apiFetch<{ recordings: EcgRecording[] }>(`/api/v1/patients/${selectedPid}/ecg`)
      .then((res) => {
        setRecordings(res.recordings || []);
        setActiveIdx(0);
      })
      .catch(() => setRecordings([]));
  }, [selectedPid, refreshTrigger]);

  const current = recordings[activeIdx];

  const downloadCsv = () => {
    if (!current) return;
    const rows = ['sample_index,time_sec,voltage_mv'];
    current.samples.forEach((v, idx) => {
      rows.push(`${idx},${(idx / current.sampling_rate_hz).toFixed(4)},${v}`);
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CareSense_ECG_${selectedPid}_${current.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            ECG Waveform Analysis (AD8232)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            250 Hz single-lead waveform capture · Signal quality & lead-off detection · Non-diagnostic operational view
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedPid}
            onChange={(e) => setSelectedPid(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D]"
          >
            {patients.map((p) => (
              <option key={p.patient_id} value={p.patient_id}>
                {p.patient_id} — {p.full_name} {p.is_simulated ? '(DEMO)' : ''}
              </option>
            ))}
          </select>
          {current && current.samples.length > 0 && (
            <button
              onClick={downloadCsv}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download ECG CSV</span>
            </button>
          )}
        </div>
      </div>

      <EcgWaveformChart
        samples={current?.samples || []}
        samplingRateHz={current?.sampling_rate_hz || 250}
        leadOff={Boolean(current?.lead_off)}
        signalQuality={current?.signal_quality ?? 0}
        height={280}
      />

      {current && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
            <span className="text-slate-500 dark:text-slate-400">Estimated Heart Rate</span>
            <p className="font-mono-tabular text-lg font-bold mt-1">
              {current.estimated_hr ? `${Math.round(current.estimated_hr)} BPM` : '--'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
            <span className="text-slate-500 dark:text-slate-400">Signal Quality</span>
            <p className="font-mono-tabular text-lg font-bold mt-1">{current.signal_quality}%</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
            <span className="text-slate-500 dark:text-slate-400">Electrode Status</span>
            <p className={`text-sm font-semibold mt-1 ${current.lead_off ? 'text-amber-600' : 'text-emerald-600'}`}>
              {current.lead_off ? 'Lead-Off Detected' : 'Contacts Nominal'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
            <span className="text-slate-500 dark:text-slate-400">Capture Timestamp</span>
            <p className="font-mono-tabular text-sm font-semibold mt-1">{formatShortTime(current.recorded_at)}</p>
          </div>
        </div>
      )}

      {recordings.length > 1 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
          <h4 className="text-xs font-semibold mb-2">Recording History ({recordings.length})</h4>
          <div className="flex flex-wrap gap-2">
            {recordings.map((r, i) => (
              <button
                key={r.id}
                onClick={() => setActiveIdx(i)}
                className={`px-3 py-1.5 text-xs font-mono-tabular rounded-lg border cursor-pointer ${
                  i === activeIdx
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                #{r.id} · {formatShortTime(r.recorded_at)} · {r.signal_quality}%
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function DeviceManagementView({
  user,
  devices,
  patients,
  onRefresh,
}: {
  user: AuthUser;
  devices: DeviceRecord[];
  patients: PatientRecord[];
  onRefresh: () => void;
}) {
  const [newDeviceId, setNewDeviceId] = useState('ESP32-WRIST-001');
  const [assignPid, setAssignPid] = useState('');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [imgErr, setImgErr] = useState(false);

  // Quick Hardware Endpoint Verification Tool (Admin)
  const [testDeviceId, setTestDeviceId] = useState('');
  const [testPatientId, setTestPatientId] = useState('');
  const [testHr, setTestHr] = useState('78');
  const [testSpo2, setTestSpo2] = useState('98');
  const [testTemp, setTestTemp] = useState('36.8');
  const [testResult, setTestResult] = useState('');

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreatedKey(null);
    try {
      const res = await apiFetch<{ device_id: string; device_api_key: string }>('/api/v1/devices/register', {
        method: 'POST',
        body: JSON.stringify({
          device_id: newDeviceId,
          patient_id: assignPid || null,
          sensors_available: ['MAX30102', 'AD8232', 'MAX30205'],
        }),
      });
      setCreatedKey(`${res.device_id}: ${res.device_api_key}`);
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleTestPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestResult('');
    try {
      const res = await apiFetch('/api/v1/patient/readings', {
        method: 'POST',
        body: JSON.stringify({
          device_id: testDeviceId || devices[0]?.device_id || 'ESP32-WRIST-001',
          patient_id: testPatientId || patients[0]?.patient_id,
          sensor_type: 'MAX30102+MAX30205',
          heart_rate: Number(testHr),
          spo2: Number(testSpo2),
          temperature_c: Number(testTemp),
          signal_quality: 96,
        }),
      });
      setTestResult(`Ingested reading #${res.reading_id} · Status: ${res.monitoring_status}`);
      onRefresh();
    } catch (err: any) {
      setTestResult(`Error: ${err.message}`);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
          IoT Wearable Device Management & ESP32 Architecture
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Manage ESP32 wrist wearables, monitor heartbeat connectivity, register device keys, and inspect wiring specs
        </p>
      </div>

      {/* Hardware Prototype Showcase & Pinout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-hidden">
          {!imgErr ? (
            <img
              src="/src/assets/images/wearable_monitor_prototype_1797249812897.jpg"
              alt="CareSense AI ESP32 Wrist Wearable Prototype"
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="w-full h-52 object-cover"
            />
          ) : (
            <div className="w-full h-52 bg-slate-900 flex items-center justify-center text-slate-300 text-xs">
              CareSense AI ESP32 Wrist Prototype
            </div>
          )}
          <div className="p-4 space-y-2 text-xs">
            <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-white">
              CareSense Wearable Unit (ESP32-WROOM-32)
            </h4>
            <p className="text-slate-600 dark:text-slate-300">
              Wrist enclosure houses ESP32, 0.96" OLED, 3.7 V LiPo + TP4056 + 3.3 V LDO, MAX30205 skin temp contact,
              removable JST-SH finger clip (MAX30102), and battery-isolated AD8232 ECG lead jack.
            </p>
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Safety: Always operate on battery isolation when ECG electrodes are worn. Never attach mains USB during patient contact.
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-4">
          <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-white">
            ESP32 Pinout & Endpoint Reference
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="font-semibold">MAX30102</p>
              <p className="text-slate-500 dark:text-slate-400 font-mono-tabular mt-1">SDA 21 / SCL 22</p>
              <p className="text-[11px] text-slate-400">HR & SpO₂ (Finger)</p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="font-semibold">AD8232 ECG</p>
              <p className="text-slate-500 dark:text-slate-400 font-mono-tabular mt-1">OUT 34 · LO± 32/33</p>
              <p className="text-[11px] text-slate-400">250 Hz Lead-I</p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="font-semibold">MAX30205</p>
              <p className="text-slate-500 dark:text-slate-400 font-mono-tabular mt-1">I2C 0x48 (21/22)</p>
              <p className="text-[11px] text-slate-400">±0.1°C Skin Temp</p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="font-semibold">SSD1306 OLED</p>
              <p className="text-slate-500 dark:text-slate-400 font-mono-tabular mt-1">I2C 0x3C (21/22)</p>
              <p className="text-[11px] text-slate-400">Local 128×64 UI</p>
            </div>
          </div>
          <div className="text-xs font-mono-tabular bg-slate-50 dark:bg-[#09111E] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
            <p>POST /api/v1/patient/readings  (Header: X-Device-Key)</p>
            <p>POST /api/v1/patient/ecg       (Header: X-Device-Key)</p>
            <p className="text-slate-500">Firmware source located in /hardware/esp32_firmware/CareSense_Wearable.ino</p>
          </div>

          {user.role === 'admin' && (
            <form onSubmit={handleRegister} className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-xs font-semibold text-[#101B2D] dark:text-white">Register New Physical ESP32 Device</p>
              {error && <p className="text-xs text-red-600">{error}</p>}
              {createdKey && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-mono-tabular text-emerald-800 dark:text-emerald-300">
                  Device registered! Copy API key into secrets.h (shown once): <strong>{createdKey}</strong>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  value={newDeviceId}
                  onChange={(e) => setNewDeviceId(e.target.value)}
                  placeholder="ESP32-WRIST-001"
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E] font-mono-tabular"
                />
                <select
                  value={assignPid}
                  onChange={(e) => setAssignPid(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
                >
                  <option value="">Unassigned (Bind later)</option>
                  {patients.map((p) => (
                    <option key={p.patient_id} value={p.patient_id}>
                      {p.patient_id} — {p.full_name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Register Device</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Connected & Offline Devices Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-semibold">Device ID</th>
              <th className="py-3 px-4 font-semibold">Hardware Type</th>
              <th className="py-3 px-4 font-semibold">Assigned Patient</th>
              <th className="py-3 px-4 font-semibold">Sensors</th>
              <th className="py-3 px-4 font-semibold text-right">Battery</th>
              <th className="py-3 px-4 font-semibold text-right">Quality</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              <th className="py-3 px-4 font-semibold text-right">Last Communication</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {devices.map((d) => (
              <tr key={d.device_id}>
                <td className="py-3 px-4 font-mono-tabular font-semibold text-blue-600 dark:text-blue-400">
                  {d.device_id}
                </td>
                <td className="py-3 px-4">
                  <p>{d.device_type}</p>
                  <p className="text-slate-400 font-mono-tabular">fw {d.firmware_version}</p>
                </td>
                <td className="py-3 px-4">
                  {d.patient_id ? `${d.patient_name || ''} (${d.patient_id})` : 'Unassigned'}
                </td>
                <td className="py-3 px-4 font-mono-tabular text-slate-500">{d.sensors_available.join(', ')}</td>
                <td className="py-3 px-4 text-right font-mono-tabular">{d.battery_pct}%</td>
                <td className="py-3 px-4 text-right font-mono-tabular">{d.signal_quality}%</td>
                <td className="py-3 px-4">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      d.connection_status === 'Connected'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : d.connection_status === 'Degraded'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500'
                    }`}
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    {d.connection_status}
                  </span>
                </td>
                <td className="py-3 px-4 text-right font-mono-tabular text-slate-500">
                  {formatShortTime(d.last_seen_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Admin Hardware API Verification Console */}
      {user.role === 'admin' && (
        <form
          onSubmit={handleTestPost}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-teal-600" />
            <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-white">
              Verify Live Hardware Ingestion Endpoint (POST /api/v1/patient/readings)
            </h4>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 text-xs">
            <input
              type="text"
              value={testDeviceId}
              onChange={(e) => setTestDeviceId(e.target.value)}
              placeholder="Device ID"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E] font-mono-tabular"
            />
            <select
              value={testPatientId}
              onChange={(e) => setTestPatientId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E]"
            >
              <option value="">Select Patient...</option>
              {patients.map((p) => (
                <option key={p.patient_id} value={p.patient_id}>
                  {p.patient_id} ({p.full_name})
                </option>
              ))}
            </select>
            <input
              type="number"
              value={testHr}
              onChange={(e) => setTestHr(e.target.value)}
              placeholder="HR (BPM)"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E] font-mono-tabular"
            />
            <input
              type="number"
              step="0.1"
              value={testSpo2}
              onChange={(e) => setTestSpo2(e.target.value)}
              placeholder="SpO2 (%)"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E] font-mono-tabular"
            />
            <input
              type="number"
              step="0.1"
              value={testTemp}
              onChange={(e) => setTestTemp(e.target.value)}
              placeholder="Temp (°C)"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09111E] font-mono-tabular"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Packet</span>
            </button>
          </div>
          {testResult && <p className="text-xs font-mono-tabular text-teal-600 dark:text-teal-400">{testResult}</p>}
        </form>
      )}
    </div>
  );
}
