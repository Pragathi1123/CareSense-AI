import React, { useState } from 'react';
import { Check, ArrowUpRight, CheckCircle2, Brain, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AIInsight, AlertItem, AuthUser } from '../types';
import { formatShortTime, SeverityLabel } from './StatusBadge';

export function AlertsCenterView({
  alerts,
  onSelectPatient,
  onRefresh,
}: {
  alerts: AlertItem[];
  onSelectPatient: (patientId: string) => void;
  onRefresh: () => void;
}) {
  const [filterStatus, setFilterStatus] = useState<string>('Open');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const filtered = alerts.filter((a) => {
    if (filterStatus === 'Open') return a.status === 'Active' || a.status === 'Escalated' || a.status === 'Acknowledged';
    if (filterStatus === 'All') return true;
    return a.status === filterStatus;
  });

  const performAction = async (id: number, action: 'acknowledge' | 'escalate' | 'resolve') => {
    setBusyId(id);
    setError('');
    try {
      await apiFetch(`/api/v1/alerts/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify(action === 'resolve' ? { resolution_note: 'Reviewed and clinically cleared' } : {}),
      });
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">Intelligent Alert Center</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Auditable operational alerts combining clinical thresholds, signal quality checks, and AI trend rules
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          {['Open', 'Active', 'Escalated', 'Acknowledged', 'Resolved', 'All'].map((tab) => (
            <button
              key={tab}
              onClick={() => setFilterStatus(tab)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterStatus === tab
                  ? 'bg-white dark:bg-[#101B2D] text-[#101B2D] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#101B2D] p-10 text-center">
          <p className="text-sm font-semibold text-[#101B2D] dark:text-white">No alerts in this queue</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Historical resolved alerts remain preserved under the Resolved and All tabs for auditing.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => (
            <div
              key={a.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <SeverityLabel severity={a.severity} />
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-mono-tabular font-semibold text-blue-600 dark:text-blue-400">{a.alert_code}</span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    onClick={() => onSelectPatient(a.patient_id)}
                    className="font-semibold text-[#101B2D] dark:text-white hover:underline cursor-pointer"
                  >
                    {a.patient_name || a.patient_id} ({a.patient_id})
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {a.ward_name || 'Ward'} {a.bed_number ? `(${a.bed_number})` : ''}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-mono-tabular text-slate-400">{formatShortTime(a.created_at)}</span>
                  {a.is_simulated === 1 && (
                    <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">DEMO</span>
                  )}
                </div>

                <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-white">{a.title}</h4>
                <p className="text-xs text-slate-700 dark:text-slate-300">{a.explanation}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  Baseline Comparison: {a.baseline_comparison}
                </p>
                <p className="text-xs text-teal-700 dark:text-teal-400">Recommended Review: {a.recommended_review}</p>
                {a.acknowledged_by_name && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Acknowledged by {a.acknowledged_by_name} at {formatShortTime(a.acknowledged_at)}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-xs font-mono-tabular px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {a.status}
                </span>
                {(a.status === 'Active' || a.status === 'Escalated') && (
                  <button
                    disabled={busyId === a.id}
                    onClick={() => performAction(a.id, 'acknowledge')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Acknowledge</span>
                  </button>
                )}
                {a.status === 'Active' && (
                  <button
                    disabled={busyId === a.id}
                    onClick={() => performAction(a.id, 'escalate')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Escalate</span>
                  </button>
                )}
                {a.status !== 'Resolved' && (
                  <button
                    disabled={busyId === a.id}
                    onClick={() => performAction(a.id, 'resolve')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Resolve</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AIInsightsView({
  user,
  insights,
  onSelectPatient,
  onRefresh,
}: {
  user: AuthUser;
  insights: AIInsight[];
  onSelectPatient: (patientId: string) => void;
  onRefresh: () => void;
}) {
  const [filterCat, setFilterCat] = useState<string>('all');

  const filtered = insights.filter((i) => (filterCat === 'all' ? true : i.category === filterCat));

  const confirmReview = async (id: number) => {
    await apiFetch(`/api/v1/ai-insights/${id}/confirm`, { method: 'POST' });
    onRefresh();
  };

  const categoryLabels: Record<string, string> = {
    observation: 'Actual Observation',
    statistical_anomaly: 'Statistical Anomaly (Isolation / Z-Score)',
    risk_indicator: 'Early Risk Indicator',
    clinician_confirmed: 'Clinician-Confirmed Assessment',
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            Explainable AI Risk & Baseline Intelligence
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Statistical baseline deviations, multi-parameter trend slopes, and Isolation Forest anomaly scoring (non-diagnostic)
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          {[
            { id: 'all', label: 'All Insights' },
            { id: 'risk_indicator', label: 'Risk Indicators' },
            { id: 'statistical_anomaly', label: 'Statistical Anomalies' },
            { id: 'clinician_confirmed', label: 'Clinician Confirmed' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setFilterCat(t.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                filterCat === t.id
                  ? 'bg-white dark:bg-[#101B2D] text-[#101B2D] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#101B2D] p-10 text-center">
          <Brain className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#101B2D] dark:text-white">No AI Insights in Selected Category</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            When wearable streams deviate from a patient's historical baseline, explainable insights appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((ins) => (
            <div
              key={ins.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <SeverityLabel severity={ins.severity} />
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-semibold text-teal-700 dark:text-teal-400">
                    {categoryLabels[ins.category] || ins.category}
                  </span>
                </div>
                <span className="font-mono-tabular text-xs text-slate-400">{formatShortTime(ins.created_at)}</span>
              </div>

              <div className="flex items-center justify-between">
                <button
                  onClick={() => onSelectPatient(ins.patient_id)}
                  className="font-display text-base font-bold text-[#101B2D] dark:text-white hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                >
                  {ins.patient_name || ins.patient_id} ({ins.patient_id})
                </button>
                <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                  Anomaly {ins.anomaly_score.toFixed(2)} · Max Z={ins.z_score_max.toFixed(1)}
                </span>
              </div>

              <div className="space-y-2 text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
                <p>
                  <strong className="text-[#101B2D] dark:text-slate-200">1. What Changed:</strong>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{ins.what_changed}</span>
                </p>
                <p>
                  <strong className="text-[#101B2D] dark:text-slate-200">2. Parameters Involved:</strong>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{ins.parameters_involved.join(', ')}</span>
                </p>
                <p>
                  <strong className="text-[#101B2D] dark:text-slate-200">3. Baseline Comparison:</strong>{' '}
                  <span className="text-slate-600 dark:text-slate-300 font-mono-tabular">{ins.baseline_comparison}</span>
                </p>
                <p>
                  <strong className="text-[#101B2D] dark:text-slate-200">4. Why Generated:</strong>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{ins.why_generated}</span>
                </p>
                <p>
                  <strong className="text-[#101B2D] dark:text-slate-200">5. Recommended Staff Review:</strong>{' '}
                  <span className="text-blue-600 dark:text-blue-400">{ins.review_guidance}</span>
                </p>
              </div>

              {(user.role === 'admin' || user.role === 'doctor') && ins.category !== 'clinician_confirmed' && (
                <div className="pt-2 flex justify-end">
                  <button
                    onClick={() => confirmReview(ins.id)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                    <span>Mark Clinician Reviewed</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
