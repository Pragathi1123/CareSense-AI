import React, { useState } from 'react';
import { Activity, UserCheck, ArrowRight } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';

export function LoginView({
  needsAdminSetup,
  onLoginSuccess,
  darkMode,
  onToggleTheme,
}: {
  needsAdminSetup: boolean;
  onLoginSuccess: (user: AuthUser) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
}) {
  const [setupMode, setSetupMode] = useState(needsAdminSetup);
  const [username, setUsername] = useState(needsAdminSetup ? 'admin' : '');
  const [fullName, setFullName] = useState('Chief Medical Administrator');
  const [email, setEmail] = useState('admin@caresense.local');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (setupMode) {
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        const data = await apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/bootstrap-admin', {
          method: 'POST',
          body: JSON.stringify({ username, full_name: fullName, email, password }),
        });
        setAuthToken(data.token);
        onLoginSuccess(data.user);
      } else {
        const data = await apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        });
        setAuthToken(data.token);
        onLoginSuccess(data.user);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full flex flex-col justify-between overflow-hidden bg-[#09111E] text-[#101B2D] dark:text-slate-100">
      {/* Full-Bleed Doctor & Patient Background Image */}
      <img
        src="/src/assets/images/doctor_patient_care_1797251804306.jpg"
        alt="Doctor caring for a patient wearing a connected CareSense monitor"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-center"
      />
      <div className="absolute inset-0 bg-gradient-to-br from-[#0B1526]/40 via-[#0B1526]/30 to-[#09111E]/50 dark:from-[#09111E]/55 dark:via-[#09111E]/40 dark:to-[#09111E]/65" />

      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-6 sm:px-10 pt-6">
        <div className="flex items-center gap-3 text-white">
          <div className="w-10 h-10 rounded-xl bg-blue-600/95 flex items-center justify-center shadow-md">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight drop-shadow-sm">CareSense AI</span>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/30 bg-transparent backdrop-blur-sm text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          {darkMode ? 'Light Mode' : 'Dark Mode'}
        </button>
      </header>

      {/* Centered Transparent Sign-In Form Over Background */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-2xl border border-white/25 bg-transparent backdrop-blur-[3px] p-8 text-white">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold text-white drop-shadow-sm">
              {setupMode ? 'Administrator Setup' : 'Sign In'}
            </h2>
            <p className="text-sm text-white/85 mt-1 drop-shadow-sm">
              {setupMode
                ? 'Create the primary Hospital Administrator account.'
                : 'Access CareSense AI with your Administrator, Doctor, or Nurse account.'}
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg border border-red-400/60 bg-red-950/50 backdrop-blur-sm text-xs text-red-100">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-white/95 mb-1.5 drop-shadow-sm">
                {setupMode ? 'Username' : 'Username or Email'}
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={setupMode ? 'admin' : 'Enter username or email'}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-white/35 bg-white/10 backdrop-blur-sm text-white placeholder:text-white/65 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {setupMode && (
              <>
                <div>
                  <label className="block text-xs font-medium text-white/95 mb-1.5 drop-shadow-sm">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-white/35 bg-white/10 backdrop-blur-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-white/95 mb-1.5 drop-shadow-sm">
                    Hospital Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-white/35 bg-white/10 backdrop-blur-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-white/95 mb-1.5 drop-shadow-sm">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-white/35 bg-white/10 backdrop-blur-sm text-white placeholder:text-white/65 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {setupMode && (
              <div>
                <label className="block text-xs font-medium text-white/95 mb-1.5 drop-shadow-sm">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-white/35 bg-white/10 backdrop-blur-sm text-white placeholder:text-white/65 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
            >
              <span>{loading ? 'Signing in...' : setupMode ? 'Create Administrator & Launch' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {!needsAdminSetup && setupMode && (
            <div className="mt-5 pt-4 border-t border-white/25 text-xs">
              <button
                type="button"
                onClick={() => setSetupMode(false)}
                className="text-blue-300 hover:underline font-medium cursor-pointer"
              >
                Return to Sign In
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Subtle Footer */}
      <footer className="relative z-10 px-6 sm:px-10 pb-5 flex items-center justify-between text-xs text-white/80">
        <span>CareSense AI · Connected Patient Care</span>
        <span className="font-mono-tabular text-white/75">ESP32 · MAX30102 · AD8232</span>
      </footer>
    </div>
  );
}

export function RoleScopeSelectionModal({
  user,
  wards,
  onSelectSpecialty,
  onSelectWard,
}: {
  user: AuthUser;
  wards: { id: number; name: string; code: string; ward_type: string }[];
  onSelectSpecialty: (spec: string) => void;
  onSelectWard: (wardId: number) => void;
}) {
  if (user.role === 'doctor' && user.specializations && user.specializations.length > 1) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FB] dark:bg-[#09111E] p-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-8">
          <div className="flex items-center gap-2.5 text-blue-600 dark:text-blue-400 mb-3">
            <UserCheck className="w-5 h-5" />
            <span className="text-xs font-semibold">Authorized Medical Specialty Selection</span>
          </div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            Welcome, {user.full_name}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Select your active clinical focus for this session. Only specializations assigned by the Administrator are shown.
          </p>
          <div className="mt-6 space-y-2.5">
            {user.specializations.map((spec) => (
              <button
                key={spec}
                onClick={() => onSelectSpecialty(spec)}
                className="w-full text-left px-4 py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-600 dark:hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-colors flex items-center justify-between cursor-pointer"
              >
                <div>
                  <p className="text-sm font-semibold text-[#101B2D] dark:text-white">{spec}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Authorized Department: {user.department}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (user.role === 'nurse' && wards.length > 1) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7FB] dark:bg-[#09111E] p-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-8">
          <div className="flex items-center gap-2.5 text-teal-600 dark:text-teal-400 mb-3">
            <UserCheck className="w-5 h-5" />
            <span className="text-xs font-semibold">Assigned Ward Selection</span>
          </div>
          <h2 className="font-display text-xl font-bold text-[#101B2D] dark:text-white">
            Welcome, {user.full_name}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Select the authorized ward you are actively monitoring during this shift.
          </p>
          <div className="mt-6 space-y-2.5">
            {wards.map((w) => (
              <button
                key={w.id}
                onClick={() => onSelectWard(w.id)}
                className="w-full text-left px-4 py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-teal-600 dark:hover:border-teal-500 hover:bg-teal-50/50 dark:hover:bg-teal-950/30 transition-colors flex items-center justify-between cursor-pointer"
              >
                <div>
                  <p className="text-sm font-semibold text-[#101B2D] dark:text-white">
                    {w.name} ({w.code})
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{w.ward_type} Unit</p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
