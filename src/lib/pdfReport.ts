import { jsPDF } from 'jspdf';
import type { AIInsight, AlertItem, PatientRecord, VitalReading } from '../types';

export function generatePatientPdfReport(data: {
  patient: PatientRecord;
  readings: VitalReading[];
  alerts: AlertItem[];
  insights: AIInsight[];
  observations: any[];
}): void {
  const { patient, readings, alerts, insights, observations } = data;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 44;

  // Header band
  doc.setFillColor(16, 27, 45);
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('CareSense AI — Clinical Monitoring Report', 40, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Intelligent Monitoring. Earlier Awareness. Better Care.', 40, 54);
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - 40, 54, { align: 'right' });

  y = 108;
  if (patient.is_simulated) {
    doc.setFillColor(254, 243, 199);
    doc.rect(40, y - 14, pageWidth - 80, 22, 'F');
    doc.setTextColor(146, 64, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('SIMULATED DEMONSTRATION RECORD — NOT ACTUAL CLINICAL PATIENT DATA', 48, y);
    y += 24;
  }

  // Patient Summary Box
  doc.setTextColor(16, 27, 45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`Patient Profile: ${patient.full_name} (${patient.patient_id})`, 40, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const details = [
    `MRN: ${patient.mrn}   |   Age/Gender: ${patient.age} yrs, ${patient.gender}   |   Operational Status: ${patient.monitoring_status}`,
    `Location: ${patient.block_name || 'Unassigned'} — ${patient.ward_name || 'Unassigned'} (${patient.bed_number || 'No bed'})`,
    `Primary Condition: ${patient.primary_condition}`,
    `Attending Specialist: ${patient.doctor_name || 'Unassigned'} (${patient.doctor_specialty || 'N/A'})   |   Nurse: ${patient.nurse_name || 'Unassigned'}`,
  ];
  for (const line of details) {
    doc.text(line, 40, y);
    y += 14;
  }

  // Vital Summary Metrics
  y += 8;
  doc.setDrawColor(226, 232, 240);
  doc.line(40, y, pageWidth - 40, y);
  y += 18;
  doc.setTextColor(16, 27, 45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Vital Sign Summary (${readings.length} recent captures)`, 40, y);
  y += 16;

  const hrs = readings.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number');
  const spo2s = readings.map((r) => r.spo2).filter((v): v is number => typeof v === 'number');
  const temps = readings.map((r) => r.temperature_c).filter((v): v is number => typeof v === 'number');
  const avg = (arr: number[]) => (arr.length ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : '--');
  const minMax = (arr: number[]) => (arr.length ? `${Math.min(...arr).toFixed(1)}–${Math.max(...arr).toFixed(1)}` : '--');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Heart Rate (MAX30102): Avg ${avg(hrs)} BPM | Range ${minMax(hrs)} BPM`, 48, y);
  y += 14;
  doc.text(`Blood Oxygen SpO2 (MAX30102): Avg ${avg(spo2s)} % | Range ${minMax(spo2s)} %`, 48, y);
  y += 14;
  doc.text(`Body Temperature (MAX30205): Avg ${avg(temps)} °C | Range ${minMax(temps)} °C`, 48, y);
  y += 18;

  // Mini Vital Trend Sparkline Chart drawn cleanly with jsPDF primitives
  if (hrs.length > 2) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Heart Rate Trajectory (Recent Window)', 40, y);
    y += 8;
    const chartX = 40;
    const chartY = y;
    const chartW = pageWidth - 80;
    const chartH = 68;
    doc.setDrawColor(203, 213, 225);
    doc.rect(chartX, chartY, chartW, chartH);
    const minHr = Math.min(...hrs, 50);
    const maxHr = Math.max(...hrs, 120);
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(1.4);
    for (let i = 1; i < hrs.length; i++) {
      const x1 = chartX + ((i - 1) / (hrs.length - 1)) * chartW;
      const y1 = chartY + chartH - ((hrs[i - 1] - minHr) / Math.max(1, maxHr - minHr)) * (chartH - 12) - 6;
      const x2 = chartX + (i / (hrs.length - 1)) * chartW;
      const y2 = chartY + chartH - ((hrs[i] - minHr) / Math.max(1, maxHr - minHr)) * (chartH - 12) - 6;
      doc.line(x1, y1, x2, y2);
    }
    doc.setLineWidth(0.5);
    y += chartH + 22;
  }

  // AI Explainable Insights
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(16, 27, 45);
  doc.text('Explainable AI Observations & Statistical Patterns', 40, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (insights.length === 0) {
    doc.text('No statistical anomalies or multi-parameter divergence recorded in this period.', 48, y);
    y += 16;
  } else {
    for (const ins of insights.slice(0, 3)) {
      const lines = doc.splitTextToSize(`[${ins.severity} / ${ins.category}] ${ins.what_changed} (${ins.baseline_comparison})`, pageWidth - 92);
      doc.text(lines, 48, y);
      y += lines.length * 11 + 6;
    }
  }

  // Alerts History
  if (y > 680) {
    doc.addPage();
    y = 48;
  }
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Alert Audit History (${alerts.length})`, 40, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (alerts.length === 0) {
    doc.text('No alerts recorded for this patient.', 48, y);
    y += 14;
  } else {
    for (const al of alerts.slice(0, 5)) {
      const lines = doc.splitTextToSize(`${al.alert_code} [${al.severity} — ${al.status}]: ${al.title} — ${al.explanation}`, pageWidth - 92);
      doc.text(lines, 48, y);
      y += lines.length * 11 + 5;
      if (y > 760) {
        doc.addPage();
        y = 48;
      }
    }
  }

  // Nursing Observations
  if (observations.length > 0) {
    y += 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Clinical & Nursing Observations', 40, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    for (const obs of observations.slice(0, 4)) {
      const lines = doc.splitTextToSize(`${obs.created_at} · ${obs.author_name}: ${obs.content}`, pageWidth - 92);
      doc.text(lines, 48, y);
      y += lines.length * 11 + 4;
    }
  }

  // Footer Disclaimer
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Disclaimer: CareSense AI provides operational monitoring & statistical trend indicators, not automated medical diagnoses.',
    40,
    812
  );

  doc.save(`CareSense_${patient.patient_id}_Report.pdf`);
}
