import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  LayoutDashboard,
  Users,
  Brain,
  Bell,
  HeartPulse,
  Cpu,
  FileText,
  Building2,
  ClipboardList,
  Settings,
  LogOut,
  Sun,
  Moon,
  Search,
  Menu,
  X,
  FlaskConical,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './lib/api';
import { playUrgentChime, speakEmergencyVoice, stopEmergencyVoice } from './lib/voiceAlert';
import type {
  AIInsight,
  AlertItem,
  AuthUser,
  DeviceRecord,
  DoctorRecord,
  HospitalBlock,
  HospitalOverview,
  NavTab,
  NurseRecord,
  PatientRecord,
  ShiftItem,
  SimulationStatus,
} from './types';
import { LoginView, RoleScopeSelectionModal } from './components/LoginView';
import { OverviewDashboard, PatientMonitoringTable } from './components/OverviewAndMonitoring';
import { PatientProfileView } from './components/PatientProfileView';
import { AIInsightsView, AlertsCenterView } from './components/AlertsAndInsightsView';
import { DeviceManagementView, EcgAnalysisView } from './components/EcgAndDevicesView';
import { HospitalAdminView, ShiftHandoverView } from './components/HospitalAdminView';
import { ReportsCenterView, SettingsAndDemoView } from './components/ReportsAndSimulationView';

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [bootLoading, setBootLoading] = useState(true);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  // Role scope selection (for multi-specialty doctors or multi-ward nurses)
  const [selectedSpecialty, setSelectedSpecialty] = useState<string | null>(null);
  const [selectedWardId, setSelectedWardId] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Live platform data
  const [overview, setOverview] = useState<HospitalOverview | null>(null);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [insights, setInsights] = useState<AIInsight[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [blocks, setBlocks] = useState<HospitalBlock[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [nurses, setNurses] = useState<NurseRecord[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [simStatus, setSimStatus] = useState<SimulationStatus>({
    running: false,
    scenario: 'normal',
    tickCount: 0,
    intervalMs: 4000,
    lastTickAt: null,
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  const wsRef = useRef<WebSocket | null>(null);
  const patientsRef = useRef<PatientRecord[]>([]);
  const voiceEnabledRef = useRef(true);
  const announcedUrgentPatientsRef = useRef<Set<string>>(new Set());
  const announcedUrgentAlertIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    patientsRef.current = patients;
  }, [patients]);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    if (darkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [darkMode]);

  useEffect(() => {
    apiFetch<{ needsAdminSetup: boolean }>('/api/v1/auth/status')
      .then((s) => setNeedsAdminSetup(s.needsAdminSetup))
      .catch(() => {})
      .finally(() => setBootLoading(false));
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4500);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!user) return;
    try {
      const wardQuery = user.role === 'nurse' && selectedWardId ? `?ward_id=${selectedWardId}` : '';
      const [ov, pat, al, ins, dev, blk, sim] = await Promise.all([
        apiFetch<HospitalOverview>('/api/v1/hospital/overview'),
        apiFetch<{ patients: PatientRecord[] }>(`/api/v1/patients${wardQuery}`),
        apiFetch<{ alerts: AlertItem[] }>('/api/v1/alerts'),
        apiFetch<{ insights: AIInsight[] }>('/api/v1/ai-insights'),
        apiFetch<{ devices: DeviceRecord[] }>('/api/v1/devices'),
        apiFetch<{ blocks: HospitalBlock[] }>('/api/v1/blocks'),
        apiFetch<SimulationStatus>('/api/v1/simulation/status'),
      ]);
      const loadedPatients = pat.patients || [];
      const loadedAlerts = al.alerts || [];
      setOverview(ov);
      setPatients(loadedPatients);
      setAlerts(loadedAlerts);
      setInsights(ins.insights || []);
      setDevices(dev.devices || []);
      setBlocks(blk.blocks || []);
      setSimStatus(sim);

      // Keep urgent announcement tracker synced so recovered patients can re-trigger if they deteriorate again
      const currentUrgentIds = new Set(
        loadedPatients.filter((p) => p.monitoring_status === 'Urgent').map((p) => p.patient_id)
      );
      for (const trackedId of Array.from(announcedUrgentPatientsRef.current)) {
        if (!currentUrgentIds.has(trackedId)) {
          announcedUrgentPatientsRef.current.delete(trackedId);
        }
      }

      if (voiceEnabledRef.current) {
        const newlyUrgent = loadedPatients.filter(
          (p) => p.monitoring_status === 'Urgent' && !announcedUrgentPatientsRef.current.has(p.patient_id)
        );
        if (newlyUrgent.length > 0) {
          newlyUrgent.forEach((p) => announcedUrgentPatientsRef.current.add(p.patient_id));
          const lead = newlyUrgent[0];
          const matchingAlert = loadedAlerts.find(
            (a) =>
              a.patient_id === lead.patient_id &&
              a.severity === 'Urgent' &&
              (a.status === 'Active' || a.status === 'Escalated')
          );
          if (matchingAlert) {
            announcedUrgentAlertIdsRef.current.add(matchingAlert.id);
          }
          speakEmergencyVoice(
            lead.patient_id,
            lead.full_name,
            lead.ward_name || undefined,
            matchingAlert?.title || 'Critical vital threshold exceeded'
          );
        }
      }

      if (user.role === 'admin') {
        const [docRes, nrsRes, shRes] = await Promise.all([
          apiFetch<{ doctors: DoctorRecord[] }>('/api/v1/doctors'),
          apiFetch<{ nurses: NurseRecord[] }>('/api/v1/nurses'),
          apiFetch<{ shifts: ShiftItem[] }>('/api/v1/shifts'),
        ]);
        setDoctors(docRes.doctors || []);
        setNurses(nrsRes.nurses || []);
        setShifts(shRes.shifts || []);
      }
    } catch {
      // Handled gracefully
    }
  }, [user, selectedWardId]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData, refreshTick]);

  // WebSocket Real-Time Telemetry Listener
  useEffect(() => {
    if (!user) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    let active = true;

    const connect = () => {
      if (!active) return;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (active) setWsConnected(true);
      };
      ws.onclose = () => {
        if (active) {
          setWsConnected(false);
          setTimeout(connect, 3000);
        }
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.event === 'simulation:status') {
            setSimStatus(msg.payload);
          } else if (msg.event === 'alert:new') {
            const authPatient = patientsRef.current.find((p) => p.patient_id === msg.payload.patient_id);
            if (authPatient) {
              showToast(`Alert: ${msg.payload.title} (${msg.payload.patient_id})`);
              if (
                msg.payload.severity === 'Urgent' &&
                voiceEnabledRef.current &&
                !announcedUrgentAlertIdsRef.current.has(msg.payload.id)
              ) {
                announcedUrgentAlertIdsRef.current.add(msg.payload.id);
                announcedUrgentPatientsRef.current.add(authPatient.patient_id);
                speakEmergencyVoice(
                  authPatient.patient_id,
                  authPatient.full_name,
                  authPatient.ward_name || undefined,
                  msg.payload.title
                );
              }
            }
            setRefreshTick((t) => t + 1);
          } else if (msg.event === 'reading:new') {
            if (msg.payload?.monitoring_status === 'Urgent' && voiceEnabledRef.current) {
              const authPatient = patientsRef.current.find((p) => p.patient_id === msg.payload.patient_id);
              if (authPatient && !announcedUrgentPatientsRef.current.has(authPatient.patient_id)) {
                announcedUrgentPatientsRef.current.add(authPatient.patient_id);
                speakEmergencyVoice(
                  authPatient.patient_id,
                  authPatient.full_name,
                  authPatient.ward_name || undefined,
                  'Critical vital threshold exceeded'
                );
              }
            }
            setRefreshTick((t) => t + 1);
          } else if (['ecg:new', 'alert:updated', 'device:status', 'handover:updated'].includes(msg.event)) {
            setRefreshTick((t) => t + 1);
          }
        } catch {
          // ignore malformed frame
        }
      };
    };

    connect();
    return () => {
      active = false;
      wsRef.current?.close();
    };
  }, [user, showToast]);

  const handleLogout = async () => {
    stopEmergencyVoice();
    announcedUrgentPatientsRef.current.clear();
    announcedUrgentAlertIdsRef.current.clear();
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setSelectedSpecialty(null);
    setSelectedWardId(null);
    setSelectedPatientId(null);
    setActiveTab('overview');
  };

  const openPatientProfile = (pid: string) => {
    setSelectedPatientId(pid);
    setActiveTab('patient_profile');
    setMobileMenuOpen(false);
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FB] dark:bg-[#09111E] text-sm text-slate-500">
        Initializing CareSense AI...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        needsAdminSetup={needsAdminSetup}
        onLoginSuccess={(u) => {
          setNeedsAdminSetup(false);
          setUser(u);
          if (u.role === 'doctor' && u.specializations && u.specializations.length === 1) {
            setSelectedSpecialty(u.specializations[0]);
          }
          if (u.role === 'nurse' && u.authorized_ward_ids && u.authorized_ward_ids.length === 1) {
            setSelectedWardId(u.authorized_ward_ids[0]);
          }
        }}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
      />
    );
  }

  // Post-login Doctor Specialty or Nurse Multi-Ward selection gate
  const authorizedWardsList = blocks.flatMap((b) => b.wards);
  const needsDoctorSpecGate =
    user.role === 'doctor' && user.specializations && user.specializations.length > 1 && !selectedSpecialty;
  const needsNurseWardGate =
    user.role === 'nurse' && user.authorized_ward_ids && user.authorized_ward_ids.length > 1 && !selectedWardId && blocks.length > 0;

  if (needsDoctorSpecGate || needsNurseWardGate) {
    return (
      <RoleScopeSelectionModal
        user={user}
        wards={authorizedWardsList}
        onSelectSpecialty={(spec) => setSelectedSpecialty(spec)}
        onSelectWard={(wId) => setSelectedWardId(wId)}
      />
    );
  }

  const activeWardObj = authorizedWardsList.find((w) => w.id === selectedWardId);
  const openAlertsCount = alerts.filter((a) => a.status === 'Active' || a.status === 'Escalated').length;

  const allNavItems: { id: NavTab; label: string; icon: any; badge?: number; adminOnly?: boolean; hideForDoctor?: boolean }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'monitoring', label: 'Patient Monitoring', icon: Users },
    { id: 'ai_insights', label: 'AI Insights', icon: Brain },
    { id: 'alerts', label: 'Live Alerts', icon: Bell, badge: openAlertsCount },
    { id: 'ecg', label: 'ECG Analysis', icon: HeartPulse },
    { id: 'devices', label: 'Device Management', icon: Cpu },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'handovers', label: 'Shift Handover', icon: ClipboardList, hideForDoctor: true },
    { id: 'administration', label: 'Hospital Admin', icon: Building2, adminOnly: true },
    { id: 'settings', label: 'Settings & Demo', icon: Settings },
  ];
  const navItems = allNavItems.filter((item) => {
    if (item.adminOnly && user.role !== 'admin') return false;
    if (item.hideForDoctor && user.role === 'doctor') return false;
    return true;
  });

  const searchMatches = globalSearch.trim()
    ? patients.filter(
        (p) =>
          p.patient_id.toLowerCase().includes(globalSearch.toLowerCase()) ||
          p.full_name.toLowerCase().includes(globalSearch.toLowerCase())
      )
    : [];

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] dark:bg-[#09111E] text-[#101B2D] dark:text-slate-100">
      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
              <Activity className="w-4 h-4 text-white" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">CareSense AI</span>
          </div>
          <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden p-1 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id || (activeTab === 'patient_profile' && item.id === 'monitoring');
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-[#101B2D] dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono-tabular text-[11px] font-bold text-red-600 dark:text-red-400">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* User Profile Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div>
            <p className="font-semibold text-[#101B2D] dark:text-white truncate">{user.full_name}</p>
            <p className="text-slate-500 dark:text-slate-400 capitalize">
              {user.role}
              {selectedSpecialty ? ` · ${selectedSpecialty}` : activeWardObj ? ` · ${activeWardObj.code}` : ''}
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setMobileMenuOpen(true)} className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <Menu className="w-4 h-4" />
            </button>
            <span className="font-display text-sm font-bold truncate">
              {navItems.find((n) => n.id === activeTab)?.label || 'Patient Profile'}
            </span>
          </div>

          {/* Global Patient Quick Search */}
          <div className="relative hidden md:block w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Jump to patient ID or name..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#09111E] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {searchMatches.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D] shadow-lg z-50 max-h-60 overflow-y-auto">
                {searchMatches.map((p) => (
                  <button
                    key={p.patient_id}
                    onClick={() => {
                      setGlobalSearch('');
                      openPatientProfile(p.patient_id);
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                  >
                    <span>
                      <strong className="font-mono-tabular text-blue-600">{p.patient_id}</strong> {p.full_name}
                    </span>
                    <span className="text-slate-400">{p.ward_code}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-3 shrink-0 text-xs">
            {simStatus.running && (
              <button
                onClick={() => setActiveTab('settings')}
                className="hidden sm:flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold cursor-pointer whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>DEMO MODE ACTIVE</span>
              </button>
            )}

            <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
              <span className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              <span>{wsConnected ? 'Stream Live' : 'Reconnecting'}</span>
            </span>

            <button
              type="button"
              onClick={() => {
                setVoiceEnabled((prev) => {
                  const next = !prev;
                  if (!next) stopEmergencyVoice();
                  else playUrgentChime();
                  return next;
                });
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                voiceEnabled
                  ? 'border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title={voiceEnabled ? 'Critical voice alerts active (click to mute)' : 'Critical voice alerts muted (click to enable)'}
            >
              {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{voiceEnabled ? 'Voice On' : 'Muted'}</span>
            </button>

            <button
              onClick={() => setActiveTab('alerts')}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 relative cursor-pointer"
              title="Open Live Alerts"
            >
              <Bell className="w-4 h-4" />
              {openAlertsCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-mono-tabular flex items-center justify-center">
                  {openAlertsCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              title="Toggle Light / Dark Mode"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>
          </div>
        </header>

        {/* Active Toast Notification */}
        {toast && (
          <div className="mx-4 sm:mx-6 mt-4 p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-900 dark:text-amber-200 flex items-center justify-between">
            <span>{toast}</span>
            <button onClick={() => setToast(null)} className="text-xs underline ml-4 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          {activeTab === 'overview' && (
            <OverviewDashboard
              user={user}
              overview={overview}
              patients={patients}
              alerts={alerts}
              activeSpecialty={selectedSpecialty}
              activeWardName={activeWardObj ? activeWardObj.name : null}
              onSelectPatient={openPatientProfile}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'monitoring' && (
            <PatientMonitoringTable patients={patients} onSelectPatient={openPatientProfile} />
          )}

          {activeTab === 'patient_profile' && selectedPatientId && (
            <PatientProfileView
              patientId={selectedPatientId}
              onBack={() => setActiveTab('monitoring')}
              refreshTrigger={refreshTick}
            />
          )}

          {activeTab === 'alerts' && (
            <AlertsCenterView
              alerts={alerts}
              onSelectPatient={openPatientProfile}
              onRefresh={() => setRefreshTick((t) => t + 1)}
            />
          )}

          {activeTab === 'ai_insights' && (
            <AIInsightsView
              user={user}
              insights={insights}
              onSelectPatient={openPatientProfile}
              onRefresh={() => setRefreshTick((t) => t + 1)}
            />
          )}

          {activeTab === 'ecg' && <EcgAnalysisView patients={patients} refreshTrigger={refreshTick} />}

          {activeTab === 'devices' && (
            <DeviceManagementView
              user={user}
              devices={devices}
              patients={patients}
              onRefresh={() => setRefreshTick((t) => t + 1)}
            />
          )}

          {activeTab === 'reports' && <ReportsCenterView patients={patients} />}

          {activeTab === 'handovers' && (
            <ShiftHandoverView
              user={user}
              blocks={blocks}
              patients={patients}
              alerts={alerts}
              refreshTrigger={refreshTick}
            />
          )}

          {activeTab === 'administration' && user.role === 'admin' && (
            <HospitalAdminView
              blocks={blocks}
              doctors={doctors}
              nurses={nurses}
              patients={patients}
              devices={devices}
              shifts={shifts}
              onRefresh={() => setRefreshTick((t) => t + 1)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsAndDemoView
              user={user}
              darkMode={darkMode}
              onToggleTheme={() => setDarkMode((d) => !d)}
              simStatus={simStatus}
              onSimUpdated={setSimStatus}
            />
          )}
        </main>
      </div>
    </div>
  );
}
