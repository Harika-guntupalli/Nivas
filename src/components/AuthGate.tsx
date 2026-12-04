import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, Users } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AuthStatusResponse, SessionPayload, UserRole } from '../types/ledger';

interface AuthGateProps {
  status: AuthStatusResponse;
  onAuthenticated: (token: string, session: SessionPayload) => void;
}

export function AuthGate({ status, onAuthenticated }: AuthGateProps) {
  const [role, setRole] = useState<UserRole>('member');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run setup form state
  const [buildingName, setBuildingName] = useState(
    status.buildingName || 'Residency Apartments Association'
  );
  const [setupAdminPassword, setSetupAdminPassword] = useState('');
  const [setupMemberPassword, setSetupMemberPassword] = useState('');
  const [showSetupPasswords, setShowSetupPasswords] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFirstRunSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.setupVault({
        buildingName: buildingName.trim(),
        adminPassword: setupAdminPassword,
        memberPassword: setupMemberPassword,
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete apartment setup.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.login({ role, password });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] grid grid-cols-1 lg:grid-cols-12">
      {/* Left Institutional Ledger Overview */}
      <section className="lg:col-span-7 bg-[#1B365D] text-white px-8 py-12 lg:px-16 lg:py-16 flex flex-col justify-between">
        <div>
          <div className="text-sm font-medium tracking-wide text-slate-300">
            NivasLedger
          </div>
          <h1 className="mt-6 text-3xl lg:text-4xl font-bold tracking-tight text-white max-w-xl leading-tight">
            Transparent Apartment Maintenance &amp; Expense Ledger
          </h1>
          <p className="mt-4 text-slate-300 text-base max-w-xl leading-relaxed">
            Track monthly flat collections, owner and tenant unit ledgers, watchman and utility
            costs, and cumulative corpus balances in one encrypted association vault.
          </p>

          {/* Architectural preview of the November 2026 sheet structure */}
          <div className="mt-10 bg-white/[0.06] border border-white/15 rounded-lg p-6 max-w-xl">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <span className="text-sm font-semibold text-white">
                Building Maintenance Sheet
              </span>
              <span className="text-xs font-mono text-slate-300 tabular-nums">
                November 2026
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-slate-300">Monthly Collection</div>
                <div className="mt-1 text-lg font-mono font-semibold text-white tabular-nums">
                  Rs. 20,000
                </div>
                <div className="text-xs text-slate-400">10 flats · Rs. 2,000</div>
              </div>
              <div>
                <div className="text-xs text-slate-300">Utility &amp; Staff</div>
                <div className="mt-1 text-lg font-mono font-semibold text-white tabular-nums">
                  Rs. 27,989
                </div>
                <div className="text-xs text-slate-400">7 expense entries</div>
              </div>
              <div>
                <div className="text-xs text-slate-300">Closing Corpus</div>
                <div className="mt-1 text-lg font-mono font-semibold text-amber-200 tabular-nums">
                  Rs. 1,13,419
                </div>
                <div className="text-xs text-slate-400">Net C/F (-) 7,989</div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm text-slate-300">
          <div>
            <div className="font-semibold text-white">AES-256-GCM Storage</div>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              Resident records and financial logs are encrypted on the server before writing to disk.
            </p>
          </div>
          <div>
            <div className="font-semibold text-white">Shared Member Access</div>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              Members sign in with the admin-created shared password to inspect statements and export reports.
            </p>
          </div>
          <div>
            <div className="font-semibold text-white">Full Unit Ledgers</div>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              Manage owner and tenant records, recurring dues, payment logs, and printable statements.
            </p>
          </div>
        </div>
      </section>

      {/* Right Authentication / First-Run Claim Panel */}
      <section className="lg:col-span-5 bg-white px-8 py-12 lg:px-14 flex flex-col justify-center">
        <div className="w-full max-w-md mx-auto">
          {!status.initialized ? (
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#1B365D]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>First-Time Apartment Admin Setup</span>
              </div>
              <h2 className="mt-2 text-2xl font-bold text-slate-900">
                Create Access Passwords
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Set your Apartment Admin password for full editing rights, plus a separate Shared
                Member password to distribute to flat owners and tenants for read-only transparency.
              </p>

              <form onSubmit={handleFirstRunSetup} className="mt-7 space-y-5">
                <div>
                  <label
                    htmlFor="setup-building"
                    className="block text-sm font-medium text-slate-800"
                  >
                    Apartment / Association Name
                  </label>
                  <input
                    id="setup-building"
                    type="text"
                    required
                    maxLength={120}
                    value={buildingName}
                    onChange={(e) => setBuildingName(e.target.value)}
                    placeholder="e.g. Sri Lakshmi Residency"
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D] focus:border-[#1B365D]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-admin-pw"
                    className="block text-sm font-medium text-slate-800"
                  >
                    Admin Password (minimum 8 characters)
                  </label>
                  <div className="mt-1.5 relative">
                    <input
                      id="setup-admin-pw"
                      type={showSetupPasswords ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={setupAdminPassword}
                      onChange={(e) => setSetupAdminPassword(e.target.value)}
                      placeholder="Private password for committee admin"
                      className="w-full rounded-md border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D] focus:border-[#1B365D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupPasswords((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                      aria-label={showSetupPasswords ? 'Hide passwords' : 'Show passwords'}
                    >
                      {showSetupPasswords ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-member-pw"
                    className="block text-sm font-medium text-slate-800"
                  >
                    Shared Member Password (minimum 6 characters)
                  </label>
                  <input
                    id="setup-member-pw"
                    type={showSetupPasswords ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={setupMemberPassword}
                    onChange={(e) => setSetupMemberPassword(e.target.value)}
                    placeholder="Password shared with flat owners & tenants"
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D] focus:border-[#1B365D]"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    Share this password with apartment residents. You can rotate it anytime in
                    Access &amp; Security.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-md bg-[#1B365D] hover:bg-[#142A4A] disabled:opacity-60 text-white font-medium text-sm py-2.5 px-4 transition-colors cursor-pointer"
                >
                  {submitting ? 'Encrypting & Initializing Vault...' : 'Save Passwords & Open Ledger'}
                </button>
              </form>
            </div>
          ) : (
            <div>
              <div className="text-xs font-medium text-slate-500">
                {status.buildingName}
              </div>
              <h2 className="mt-1 text-2xl font-bold text-slate-900">
                Sign in to Building Ledger
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Choose Apartment Member to view all financial records with the shared password, or
                Apartment Admin to manage units and entries.
              </p>

              {/* Segmented role selector */}
              <div className="mt-6 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => {
                    setRole('member');
                    setError(null);
                  }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 text-sm font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    role === 'member'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Member View</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRole('admin');
                    setError(null);
                  }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 text-sm font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    role === 'admin'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>Admin Access</span>
                </button>
              </div>

              <form onSubmit={handleLogin} className="mt-6 space-y-5">
                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-slate-800"
                  >
                    {role === 'admin' ? 'Apartment Admin Password' : 'Shared Member Password'}
                  </label>
                  <div className="mt-1.5 relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        role === 'admin'
                          ? 'Enter admin password'
                          : 'Enter password shared by admin'
                      }
                      className="w-full rounded-md border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D] focus:border-[#1B365D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {role === 'member' && !status.memberPasswordConfigured && (
                  <div className="rounded-md bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                    The admin has not set a shared member password yet. Sign in as Admin first and
                    set a member password in Access &amp; Security.
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 rounded-md bg-[#1B365D] hover:bg-[#142A4A] disabled:opacity-60 text-white font-medium text-sm py-2.5 px-4 transition-colors cursor-pointer"
                >
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {submitting
                      ? 'Verifying...'
                      : role === 'admin'
                        ? 'Sign In as Admin'
                        : 'Open Member Ledger'}
                  </span>
                </button>
              </form>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
