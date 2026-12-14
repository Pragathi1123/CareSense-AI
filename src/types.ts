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

export interface HospitalOverview {
  scope: string;
  totalPatients: number;
  stablePatients: number;
  attentionPatients: number;
  urgentPatients: number;
  criticalAlerts: number;
  connectedDevices: number;
  offlineDevices: number;
  totalDoctors?: number;
  totalNurses?: number;
  totalBlocks?: number;
  totalWards?: number;
  occupiedBeds?: number;
  availableBeds?: number;
  staffOnDuty?: number;
}

export interface PatientRecord {
  id: number;
  patient_id: string;
  mrn: string;
  full_name: string;
  age: number;
  gender: string;
  contact_phone: string;
  emergency_contact: string;
  primary_condition: string;
  block_id: number | null;
  block_name: string | null;
  block_code: string | null;
  ward_id: number | null;
  ward_name: string | null;
  ward_code: string | null;
  bed_id: number | null;
  bed_number: string | null;
  assigned_doctor_id: number | null;
  doctor_name: string | null;
  doctor_specialty: string | null;
  assigned_nurse_id: number | null;
  nurse_name: string | null;
  admission_date: string;
  admission_status: string;
  monitoring_status: 'Stable' | 'Attention' | 'Urgent' | 'Offline';
  is_simulated: number;
  device_id: string | null;
  device_status: string | null;
  device_last_seen: string | null;
  battery_pct: number | null;
  signal_quality: number | null;
  firmware_version?: string | null;
  latest_hr: number | null;
  latest_spo2: number | null;
  latest_temp: number | null;
  latest_sys_bp: number | null;
  latest_dia_bp: number | null;
  latest_reading_at: string | null;
  active_alerts_count: number;
}

export interface VitalReading {
  id: number;
  patient_id: string;
  device_id: string;
  sensor_type: string;
  heart_rate: number | null;
  spo2: number | null;
  temperature_c: number | null;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  signal_quality: number;
  data_quality_note: string;
  is_simulated: number;
  recorded_at: string;
}

export interface EcgRecording {
  id: number;
  patient_id: string;
  device_id: string;
  sampling_rate_hz: number;
  samples: number[];
  lead_off: number;
  signal_quality: number;
  estimated_hr: number | null;
  rhythm_note: string;
  is_simulated: number;
  recorded_at: string;
}

export interface AlertItem {
  id: number;
  alert_code: string;
  patient_id: string;
  patient_name?: string;
  ward_name?: string;
  bed_number?: string;
  device_id: string | null;
  severity: 'Informational' | 'Attention' | 'Urgent';
  title: string;
  triggering_metrics: string;
  explanation: string;
  baseline_comparison: string;
  recommended_review: string;
  source_type: string;
  status: 'Active' | 'Acknowledged' | 'Escalated' | 'Resolved';
  acknowledged_by_name?: string | null;
  acknowledged_at?: string | null;
  resolved_by_name?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
  is_simulated: number;
  created_at: string;
}

export interface AIInsight {
  id: number;
  patient_id: string;
  patient_name?: string;
  ward_name?: string;
  category: 'observation' | 'statistical_anomaly' | 'risk_indicator' | 'clinician_confirmed';
  severity: 'Informational' | 'Attention' | 'Urgent';
  parameters_involved: string[];
  what_changed: string;
  baseline_comparison: string;
  why_generated: string;
  review_guidance: string;
  anomaly_score: number;
  z_score_max: number;
  is_simulated: number;
  created_at: string;
}

export interface DeviceRecord {
  id: number;
  device_id: string;
  device_type: string;
  patient_id: string | null;
  patient_name: string | null;
  ward_id: number | null;
  ward_name: string | null;
  ward_code: string | null;
  firmware_version: string;
  battery_pct: number;
  signal_quality: number;
  sensors_available: string[];
  connection_status: 'Connected' | 'Degraded' | 'Offline';
  last_seen_at: string | null;
  is_simulated: boolean;
}

export interface HospitalBlock {
  id: number;
  code: string;
  name: string;
  specialty_focus: string;
  wards: WardItem[];
}

export interface WardItem {
  id: number;
  block_id: number;
  code: string;
  name: string;
  ward_type: string;
  bed_capacity: number;
  occupied_beds: number;
  total_beds: number;
  patient_count: number;
  beds: { id: number; ward_id: number; bed_number: string; is_occupied: number }[];
}

export interface DoctorRecord {
  id: number;
  user_id: number;
  doctor_code: string;
  full_name: string;
  username?: string;
  email?: string;
  phone?: string;
  specializations: string[];
  primary_specialization: string;
  assigned_block_id: number | null;
  block_name: string | null;
  department: string;
  is_active: boolean;
  assigned_patient_count: number;
}

export interface NurseRecord {
  id: number;
  user_id: number;
  nurse_code: string;
  full_name: string;
  username?: string;
  email?: string;
  phone?: string;
  assigned_block_id: number | null;
  block_name: string | null;
  default_shift: string;
  duty_status: string;
  is_active: boolean;
  assigned_wards: { nurse_id: number; ward_id: number; ward_name: string; ward_code: string; is_primary: number }[];
}

export interface ShiftItem {
  id: number;
  nurse_id: number;
  nurse_name: string;
  nurse_code: string;
  ward_id: number;
  ward_name: string;
  ward_code: string;
  block_name: string;
  shift_type: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  status: string;
}

export interface SimulationStatus {
  running: boolean;
  scenario: 'normal' | 'gradual_deterioration' | 'respiratory_drop' | 'fever_tachycardia' | 'sensor_disconnect';
  tickCount: number;
  intervalMs: number;
  lastTickAt: string | null;
}

export type NavTab =
  | 'overview'
  | 'monitoring'
  | 'patient_profile'
  | 'ai_insights'
  | 'alerts'
  | 'ecg'
  | 'devices'
  | 'reports'
  | 'administration'
  | 'handovers'
  | 'settings';
