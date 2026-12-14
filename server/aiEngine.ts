import { db } from './db.ts';

export interface VitalInput {
  patient_id: string;
  device_id: string;
  heart_rate?: number | null;
  spo2?: number | null;
  temperature_c?: number | null;
  systolic_bp?: number | null;
  diastolic_bp?: number | null;
  signal_quality?: number;
  is_simulated?: number;
}

export interface AnalysisOutcome {
  monitoringStatus: 'Stable' | 'Attention' | 'Urgent';
  generatedAlert: any | null;
  generatedInsight: any | null;
  baselineSummary: {
    sampleCount: number;
    hrMean: number | null;
    hrStd: number | null;
    spo2Mean: number | null;
    spo2Std: number | null;
    tempMean: number | null;
    tempStd: number | null;
    isolationScore: number | null;
    maxZScore: number;
    hrSlopePerReading: number;
    spo2SlopePerReading: number;
  };
}

function mean(vals: number[]): number {
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function stdDev(vals: number[], avg: number): number {
  if (vals.length < 2) return 0;
  const variance = vals.reduce((acc, v) => acc + (v - avg) ** 2, 0) / (vals.length - 1);
  return Math.sqrt(variance);
}

function linearSlope(vals: number[]): number {
  if (vals.length < 3) return 0;
  const n = vals.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += vals[i];
    sumXY += i * vals[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

// Harmonic number approximation c(n) for Isolation Forest path-length normalization
function harmonicC(n: number): number {
  if (n <= 1) return 1;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

/**
 * Deterministic multi-feature Isolation Forest scorer over patient's historical vectors.
 * Returns score in [0, 1], where values > 0.62 indicate structural multi-parameter isolation.
 */
function computeIsolationForestScore(historyVectors: number[][], target: number[]): number | null {
  const n = historyVectors.length;
  if (n < 12) return null; // Never blindly apply ML to tiny datasets

  const dims = target.length;
  const numTrees = 24;
  const maxDepth = Math.ceil(Math.log2(n)) + 1;
  let totalPathLength = 0;

  // Deterministic PRNG seeded by dataset size and target magnitude so results are reproducible
  let seed = (n * 9301 + Math.round((target[0] || 70) * 17)) % 233280;
  const nextRand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const pathLength = (subset: number[][], depth: number): number => {
    if (subset.length <= 1 || depth >= maxDepth) {
      return depth + (subset.length > 1 ? harmonicC(subset.length) : 0);
    }
    const dim = Math.floor(nextRand() * dims);
    let minV = Infinity;
    let maxV = -Infinity;
    for (const row of subset) {
      if (row[dim] < minV) minV = row[dim];
      if (row[dim] > maxV) maxV = row[dim];
    }
    if (maxV - minV < 1e-6) {
      return depth + harmonicC(subset.length);
    }
    const splitVal = minV + nextRand() * (maxV - minV);
    const goLeft = target[dim] < splitVal;
    const nextSubset = subset.filter((r) => (goLeft ? r[dim] < splitVal : r[dim] >= splitVal));
    if (nextSubset.length === subset.length) {
      return depth + harmonicC(subset.length);
    }
    return pathLength(nextSubset, depth + 1);
  };

  for (let t = 0; t < numTrees; t++) {
    totalPathLength += pathLength(historyVectors, 0);
  }
  const avgPath = totalPathLength / numTrees;
  const score = Math.pow(2, -avgPath / harmonicC(n));
  return Math.round(score * 1000) / 1000;
}

export function analyzePatientReading(input: VitalInput): AnalysisOutcome {
  const history = db
    .prepare(
      `SELECT heart_rate, spo2, temperature_c, systolic_bp, diastolic_bp, recorded_at
       FROM vital_readings
       WHERE patient_id = ? AND is_simulated = ?
       ORDER BY recorded_at DESC, id DESC
       LIMIT 60`
    )
    .all(input.patient_id, input.is_simulated ?? 0) as any[];

  // Chronological order for trend slopes (excluding the just-inserted point if already saved, or including up to 60)
  const chrono = [...history].reverse();
  const hrs = chrono.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number');
  const spo2s = chrono.map((r) => r.spo2).filter((v): v is number => typeof v === 'number');
  const temps = chrono.map((r) => r.temperature_c).filter((v): v is number => typeof v === 'number');

  // Exclude the very latest point for baseline reference if >= 6 points exist
  const baselineHrs = hrs.length >= 6 ? hrs.slice(0, -1) : hrs;
  const baselineSpo2s = spo2s.length >= 6 ? spo2s.slice(0, -1) : spo2s;
  const baselineTemps = temps.length >= 6 ? temps.slice(0, -1) : temps;

  const hrMean = baselineHrs.length >= 5 ? Math.round(mean(baselineHrs) * 10) / 10 : null;
  const hrStd = hrMean !== null ? Math.round(Math.max(stdDev(baselineHrs, hrMean), 3.5) * 100) / 100 : null;

  const spo2Mean = baselineSpo2s.length >= 5 ? Math.round(mean(baselineSpo2s) * 10) / 10 : null;
  const spo2Std = spo2Mean !== null ? Math.round(Math.max(stdDev(baselineSpo2s, spo2Mean), 0.9) * 100) / 100 : null;

  const tempMean = baselineTemps.length >= 5 ? Math.round(mean(baselineTemps) * 100) / 100 : null;
  const tempStd = tempMean !== null ? Math.round(Math.max(stdDev(baselineTemps, tempMean), 0.25) * 100) / 100 : null;

  // Z-scores relative to individual patient baseline
  const zHr = hrMean !== null && hrStd && typeof input.heart_rate === 'number' ? (input.heart_rate - hrMean) / hrStd : 0;
  const zSpo2 = spo2Mean !== null && spo2Std && typeof input.spo2 === 'number' ? (input.spo2 - spo2Mean) / spo2Std : 0;
  const zTemp = tempMean !== null && tempStd && typeof input.temperature_c === 'number' ? (input.temperature_c - tempMean) / tempStd : 0;
  const maxZScore = Math.round(Math.max(Math.abs(zHr), Math.abs(zSpo2), Math.abs(zTemp)) * 100) / 100;

  // Trend slopes across last 8 readings
  const recentHrs = hrs.slice(-8);
  const recentSpo2s = spo2s.slice(-8);
  const hrSlope = Math.round(linearSlope(recentHrs) * 100) / 100;
  const spo2Slope = Math.round(linearSlope(recentSpo2s) * 100) / 100;

  // Isolation Forest over complete 3D vectors [HR, SpO2, Temp]
  const completeVectors = chrono
    .filter((r) => typeof r.heart_rate === 'number' && typeof r.spo2 === 'number' && typeof r.temperature_c === 'number')
    .slice(0, -1)
    .map((r) => [r.heart_rate as number, r.spo2 as number, r.temperature_c as number]);

  let isolationScore: number | null = null;
  if (
    completeVectors.length >= 12 &&
    typeof input.heart_rate === 'number' &&
    typeof input.spo2 === 'number' &&
    typeof input.temperature_c === 'number'
  ) {
    isolationScore = computeIsolationForestScore(completeVectors, [
      input.heart_rate,
      input.spo2,
      input.temperature_c,
    ]);
  }

  // Evaluate clinical thresholds + multi-parameter trends + statistical anomalies
  const reasons: string[] = [];
  const paramsInvolved: string[] = [];
  let severity: 'Informational' | 'Attention' | 'Urgent' | null = null;
  let title = '';
  let reviewAction = '';

  const sq = input.signal_quality ?? 100;
  if (sq < 50) {
    severity = 'Informational';
    title = 'Low Wearable Signal Quality Detected';
    paramsInvolved.push('Signal Quality');
    reasons.push(`Sensor signal quality dropped to ${sq}%, which may indicate loose finger-clip placement or motion artifact.`);
    reviewAction = 'Inspect MAX30102 finger clip and AD8232 electrode contact before acting on transient values.';
  } else {
    // Urgent clinical rules
    if (typeof input.spo2 === 'number' && input.spo2 < 90) {
      severity = 'Urgent';
      paramsInvolved.push('SpO2');
      reasons.push(`SpO₂ dropped to ${input.spo2}% (below critical threshold 90%).`);
    } else if (typeof input.spo2 === 'number' && input.spo2 < 94) {
      severity = severity === 'Urgent' ? 'Urgent' : 'Attention';
      paramsInvolved.push('SpO2');
      reasons.push(`SpO₂ is ${input.spo2}% (below normal 94% operational band).`);
    }

    if (typeof input.heart_rate === 'number' && (input.heart_rate >= 120 || input.heart_rate <= 45)) {
      severity = 'Urgent';
      paramsInvolved.push('Heart Rate');
      reasons.push(`Heart rate is ${input.heart_rate} BPM (outside urgent threshold 45–120 BPM).`);
    } else if (typeof input.heart_rate === 'number' && (input.heart_rate >= 105 || input.heart_rate <= 52)) {
      severity = severity === 'Urgent' ? 'Urgent' : 'Attention';
      paramsInvolved.push('Heart Rate');
      reasons.push(`Heart rate is ${input.heart_rate} BPM (outside nominal 52–105 BPM band).`);
    }

    if (typeof input.temperature_c === 'number' && input.temperature_c >= 38.5) {
      severity = 'Urgent';
      paramsInvolved.push('Temperature');
      reasons.push(`Body temperature reached ${input.temperature_c}°C (high fever threshold ≥ 38.5°C).`);
    } else if (typeof input.temperature_c === 'number' && input.temperature_c >= 37.8) {
      severity = severity === 'Urgent' ? 'Urgent' : 'Attention';
      paramsInvolved.push('Temperature');
      reasons.push(`Elevated body temperature of ${input.temperature_c}°C detected.`);
    }

    if (typeof input.systolic_bp === 'number' && (input.systolic_bp >= 170 || input.systolic_bp <= 85)) {
      severity = 'Urgent';
      paramsInvolved.push('Blood Pressure');
      reasons.push(`Systolic blood pressure measured ${input.systolic_bp}/${input.diastolic_bp ?? '--'} mmHg.`);
    }

    // Trend + Multi-parameter divergence
    if (hrSlope >= 2.2 && spo2Slope <= -0.35) {
      severity = 'Urgent';
      if (!paramsInvolved.includes('Heart Rate')) paramsInvolved.push('Heart Rate');
      if (!paramsInvolved.includes('SpO2')) paramsInvolved.push('SpO2');
      reasons.push(
        `Multi-parameter divergence: heart rate is trending upward (+${hrSlope} BPM/reading) while SpO₂ is trending downward (${spo2Slope}%/reading).`
      );
    } else if (hrSlope >= 2.5) {
      severity = severity === 'Urgent' ? 'Urgent' : 'Attention';
      if (!paramsInvolved.includes('Heart Rate')) paramsInvolved.push('Heart Rate');
      reasons.push(`Progressive upward heart rate trend (+${hrSlope} BPM/reading over last ${recentHrs.length} captures).`);
    }

    // Statistical baseline / Isolation Forest check (only when sufficient history exists)
    if (maxZScore >= 3.0 || (isolationScore !== null && isolationScore >= 0.65)) {
      if (!severity) severity = 'Attention';
      if (paramsInvolved.length === 0) paramsInvolved.push('Multi-Parameter Baseline');
      reasons.push(
        `Statistical deviation from patient's personal baseline (max Z-score ${maxZScore.toFixed(1)}${
          isolationScore !== null ? `, Isolation Forest score ${isolationScore}` : ''
        }).`
      );
    }
  }

  const monitoringStatus: 'Stable' | 'Attention' | 'Urgent' =
    severity === 'Urgent' ? 'Urgent' : severity === 'Attention' ? 'Attention' : 'Stable';

  db.prepare('UPDATE patients SET monitoring_status = ? WHERE patient_id = ?').run(monitoringStatus, input.patient_id);

  let generatedAlert: any = null;
  let generatedInsight: any = null;

  if (severity && reasons.length > 0) {
    const baselineDescParts: string[] = [];
    if (hrMean !== null && typeof input.heart_rate === 'number') {
      baselineDescParts.push(`HR baseline ${hrMean} (±${hrStd}) vs ${input.heart_rate} BPM`);
    }
    if (spo2Mean !== null && typeof input.spo2 === 'number') {
      baselineDescParts.push(`SpO₂ baseline ${spo2Mean}% (±${spo2Std}%) vs ${input.spo2}%`);
    }
    if (tempMean !== null && typeof input.temperature_c === 'number') {
      baselineDescParts.push(`Temp baseline ${tempMean}°C vs ${input.temperature_c}°C`);
    }
    const baselineComparison =
      baselineDescParts.length > 0
        ? baselineDescParts.join(' · ')
        : `Insufficient personal baseline window (${hrs.length} samples); evaluated against validated clinical safety bands.`;

    if (!title) {
      title =
        paramsInvolved.length > 1
          ? `Multi-Parameter Change: ${paramsInvolved.join(' & ')}`
          : `${paramsInvolved[0]} Variance Alert`;
    }
    if (!reviewAction) {
      reviewAction =
        severity === 'Urgent'
          ? 'Perform prompt bedside clinical assessment, verify wearable sensor contact, and review ECG/vital trends.'
          : 'Review recent vital sign trajectory and confirm patient comfort and sensor integrity at next check.';
    }

    const explanation = `${input.is_simulated ? 'SIMULATED DEMO: ' : ''}Patient ${input.patient_id} triggered an ${severity.toLowerCase()} operational notice. ${reasons.join(' ')}`;

    // Avoid alert spam: check if an identical active/unacknowledged alert with same title exists in last 3 minutes
    const recentSimilar = db
      .prepare(
        `SELECT id FROM alerts
         WHERE patient_id = ? AND title = ? AND status IN ('Active', 'Escalated')
           AND datetime(created_at) >= datetime('now', '-3 minutes')
         LIMIT 1`
      )
      .get(input.patient_id, title);

    if (!recentSimilar) {
      const alertCode = `ALT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
      const triggeringMetrics = JSON.stringify({
        heart_rate: input.heart_rate ?? null,
        spo2: input.spo2 ?? null,
        temperature_c: input.temperature_c ?? null,
        systolic_bp: input.systolic_bp ?? null,
        diastolic_bp: input.diastolic_bp ?? null,
      });

      const res = db
        .prepare(
          `INSERT INTO alerts (
            alert_code, patient_id, device_id, severity, title, triggering_metrics,
            explanation, baseline_comparison, recommended_review, source_type, status, is_simulated
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`
        )
        .run(
          alertCode,
          input.patient_id,
          input.device_id,
          severity,
          title,
          triggeringMetrics,
          explanation,
          baselineComparison,
          reviewAction,
          isolationScore !== null ? 'Rule + Baseline Z-Score + Isolation Forest' : 'Rule + Rolling Trend',
          input.is_simulated ?? 0
        );

      generatedAlert = db.prepare('SELECT * FROM alerts WHERE id = ?').get(res.lastInsertRowid);
    }

    // Store explainable AI insight if statistical or multi-parameter pattern
    const insightCategory =
      isolationScore !== null && isolationScore >= 0.65
        ? 'statistical_anomaly'
        : severity === 'Urgent'
          ? 'risk_indicator'
          : 'observation';

    const recentInsight = db
      .prepare(
        `SELECT id FROM ai_insights
         WHERE patient_id = ? AND datetime(created_at) >= datetime('now', '-2 minutes')
         LIMIT 1`
      )
      .get(input.patient_id);

    if (!recentInsight) {
      const iRes = db
        .prepare(
          `INSERT INTO ai_insights (
            patient_id, category, severity, parameters_involved, what_changed,
            baseline_comparison, why_generated, review_guidance, anomaly_score, z_score_max, is_simulated
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.patient_id,
          insightCategory,
          severity,
          JSON.stringify(paramsInvolved),
          reasons.join(' '),
          baselineComparison,
          `Combined analysis of ${hrs.length} historical points (max Z=${maxZScore}${
            isolationScore !== null ? `, Isolation Forest=${isolationScore}` : ''
          }, HR slope=${hrSlope}, SpO₂ slope=${spo2Slope}).`,
          reviewAction,
          isolationScore ?? Math.min(1, Math.round((maxZScore / 6) * 100) / 100),
          maxZScore,
          input.is_simulated ?? 0
        );
      generatedInsight = db.prepare('SELECT * FROM ai_insights WHERE id = ?').get(iRes.lastInsertRowid);
    }
  }

  return {
    monitoringStatus,
    generatedAlert,
    generatedInsight,
    baselineSummary: {
      sampleCount: hrs.length,
      hrMean,
      hrStd,
      spo2Mean,
      spo2Std,
      tempMean,
      tempStd,
      isolationScore,
      maxZScore,
      hrSlopePerReading: hrSlope,
      spo2SlopePerReading: spo2Slope,
    },
  };
}
