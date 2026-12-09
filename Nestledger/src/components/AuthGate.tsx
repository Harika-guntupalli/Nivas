import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { fetchCloudApartmentRecord } from '../lib/cloudVault';
import type {
  AuthStatusResponse,
  EncryptedApartmentEnvelope,
  SessionPayload,
} from '../types/ledger';
import { AmbientBackdrop } from './AmbientBackdrop';

export interface ShareableMemberInvite {
  buildingName: string;
  apartmentCode: string;
  memberPassword: string;
}

interface AuthGateProps {
  status: AuthStatusResponse;
  initialApartmentId?: string | null;
  firebaseUser: User | null;
  firebaseReady: boolean;
  cloudSyncBusy: boolean;
  cloudNotice: string | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onAuthenticated: (
    token: string,
    session: SessionPayload,
    invite?: ShareableMemberInvite,
    createdRecord?: EncryptedApartmentEnvelope | null
  ) => void;
}

function generateReadablePassword(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function suggestApartmentCode(name: string): string {
  const cleaned = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 10);
  return cleaned.length >= 3 ? cleaned : '';
}

export function AuthGate({
  status,
  initialApartmentId,
  firebaseUser,
  firebaseReady,
  cloudSyncBusy,
  cloudNotice,
  onGoogleSignIn,
  onGoogleSignOut,
  onAuthenticated,
}: AuthGateProps) {
  const hasApartments = status.apartments.length > 0;
  const preferredId =
    (initialApartmentId && status.apartments.some((a) => a.id === initialApartmentId)
      ? initialApartmentId
      : status.apartments[0]?.id) || '';

  const registerRef = useRef<HTMLInputElement | null>(null);
  const adminRef = useRef<HTMLInputElement | null>(null);
  const memberRef = useRef<HTMLInputElement | null>(null);

  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleErr, setGoogleErr] = useState<string | null>(null);

  // ---------- Section 1: Register Apartment ----------
  const [buildingName, setBuildingName] = useState('');
  const [apartmentCode, setApartmentCode] = useState('');
  const [codeEditedManually, setCodeEditedManually] = useState(false);
  const [setupAdminPassword, setSetupAdminPassword] = useState('');
  const [setupMemberPassword, setSetupMemberPassword] = useState('');
  const [includeNovExpenses, setIncludeNovExpenses] = useState(!hasApartments);
  const [showSetupPasswords, setShowSetupPasswords] = useState(false);
  const [registerBusy, setRegisterBusy] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  // ---------- Section 2: Admin Access ----------
  const [adminManualCode, setAdminManualCode] = useState(!hasApartments);
  const [adminAptId, setAdminAptId] = useState(preferredId);
  const [adminAptCode, setAdminAptCode] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  // ---------- Section 3: Shared Member View ----------
  const [memberManualCode, setMemberManualCode] = useState(!hasApartments);
  const [memberAptId, setMemberAptId] = useState(preferredId);
  const [memberAptCode, setMemberAptCode] = useState('');
  const [memberPasscode, setMemberPasscode] = useState('');
  const [showMemberPasscode, setShowMemberPasscode] = useState(false);
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  useEffect(() => {
    if (status.apartments.length > 0) {
      const fallbackId =
        initialApartmentId && status.apartments.some((a) => a.id === initialApartmentId)
          ? initialApartmentId
          : status.apartments[0].id;

      setAdminAptId((prev) =>
        status.apartments.some((a) => a.id === prev) ? prev : fallbackId
      );
      setMemberAptId((prev) =>
        status.apartments.some((a) => a.id === prev) ? prev : fallbackId
      );
      setAdminManualCode(false);
      setMemberManualCode(false);
    } else {
      setAdminAptId('');
      setMemberAptId('');
      setAdminManualCode(true);
      setMemberManualCode(true);
    }
  }, [status.apartments, initialApartmentId]);

  function focusSection(sectionId: string, inputEl: HTMLInputElement | null) {
    const el = document.getElementById(sectionId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => inputEl?.focus(), 200);
  }

  function handleQuickSelectApartment(apartmentId: string, target: 'admin' | 'member') {
    if (target === 'admin') {
      setAdminManualCode(false);
      setAdminAptId(apartmentId);
      setAdminError(null);
      focusSection('section-admin', adminRef.current);
    } else {
      setMemberManualCode(false);
      setMemberAptId(apartmentId);
      setMemberError(null);
      focusSection('section-member', memberRef.current);
    }
  }

  function handleBuildingNameChange(val: string) {
    setBuildingName(val);
    if (!codeEditedManually) {
      setApartmentCode(suggestApartmentCode(val));
    }
  }

  async function handleGoogleClick() {
    setGoogleErr(null);
    setGoogleBusy(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setGoogleErr(msg);
      }
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setRegisterError(null);
    setRegisterBusy(true);
    try {
      const normalizedCode = apartmentCode.trim().toUpperCase();
      if (firebaseUser && normalizedCode) {
        const existingCloud = await fetchCloudApartmentRecord(normalizedCode).catch(() => null);
        if (existingCloud) {
          setRegisterError(
            `Apartment code "${normalizedCode}" is already registered in cloud storage. Choose a unique code or sign in using section 02 / 03.`
          );
          return;
        }
      }
      const res = await api.registerApartment({
        buildingName: buildingName.trim(),
        apartmentCode: normalizedCode,
        adminPassword: setupAdminPassword,
        memberPassword: setupMemberPassword,
        includeNovExpenses,
      });
      onAuthenticated(
        res.token,
        res.session,
        {
          buildingName: res.session.buildingName,
          apartmentCode: res.session.apartmentCode,
          memberPassword: setupMemberPassword,
        },
        res.encryptedRecord
      );
    } catch (err) {
      setRegisterError(
        err instanceof ApiError ? err.message : 'Unable to register apartment.'
      );
    } finally {
      setRegisterBusy(false);
    }
  }

  async function resolveCloudRecordForIdentifier(
    identifier: string,
    selectedAptCode?: string
  ): Promise<EncryptedApartmentEnvelope | null> {
    if (!firebaseUser) return null;
    try {
      const lookupKey = selectedAptCode || identifier;
      const fromCode = await fetchCloudApartmentRecord(lookupKey);
      if (fromCode) return fromCode;
      if (selectedAptCode && identifier !== selectedAptCode) {
        return await fetchCloudApartmentRecord(identifier);
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setAdminError(null);
    const identifier = adminManualCode ? adminAptCode.trim() : adminAptId;
    if (!identifier) {
      setAdminError('Select or enter your apartment code first.');
      return;
    }
    setAdminBusy(true);
    try {
      const selectedApt = !adminManualCode
        ? status.apartments.find((a) => a.id === adminAptId)
        : undefined;
      const cloudRecord = await resolveCloudRecordForIdentifier(identifier, selectedApt?.code);
      const res = await api.login({
        apartmentIdentifier: cloudRecord?.id || identifier,
        role: 'admin',
        password: adminPassword,
        cloudRecord,
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      if (err instanceof ApiError) {
        if (!firebaseUser && err.status === 401 && err.message.includes('not found')) {
          setAdminError(
            'Apartment not found on this server yet. Click "Continue with Google" above to load your cloud-saved apartments.'
          );
        } else {
          setAdminError(err.message);
        }
      } else {
        setAdminError('Admin sign-in failed.');
      }
    } finally {
      setAdminBusy(false);
    }
  }

  async function handleMemberLogin(e: React.FormEvent) {
    e.preventDefault();
    setMemberError(null);
    const identifier = memberManualCode ? memberAptCode.trim() : memberAptId;
    if (!identifier) {
      setMemberError('Select or enter the apartment code provided by your admin.');
      return;
    }
    setMemberBusy(true);
    try {
      const selectedApt = !memberManualCode
        ? status.apartments.find((a) => a.id === memberAptId)
        : undefined;
      const cloudRecord = await resolveCloudRecordForIdentifier(identifier, selectedApt?.code);
      const res = await api.login({
        apartmentIdentifier: cloudRecord?.id || identifier,
        role: 'member',
        password: memberPasscode,
        cloudRecord,
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      if (err instanceof ApiError) {
        if (!firebaseUser && err.status === 401 && err.message.includes('not found')) {
          setMemberError(
            'Apartment not found locally. Click "Continue with Google" above to load saved apartments from cloud storage.'
          );
        } else {
          setMemberError(err.message);
        }
      } else {
        setMemberError('Member sign-in failed.');
      }
    } finally {
      setMemberBusy(false);
    }
  }

  const selectedMemberApt = status.apartments.find((a) => a.id === memberAptId);

  return (
    <div className="min-h-screen relative bg-gradient-to-br from-slate-50 via-[#F8FAFC] to-blue-50/45 flex flex-col">
      <AmbientBackdrop scene="auth" enabled />
      {/* Top Bar Contract: 1-line brand wordmark — 3 clean jump links — 1 primary CTA */}
      <header className="relative z-20 bg-white/85 backdrop-blur-md border-b border-slate-200/85 px-6 lg:px-10 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-[#1B365D] whitespace-nowrap shrink-0"
          >
            NivasLedger
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => focusSection('section-register', registerRef.current)}
              className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Register Apartment
            </button>
            <button
              type="button"
              onClick={() => focusSection('section-admin', adminRef.current)}
              className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Admin Access
            </button>
            <button
              type="button"
              onClick={() => focusSection('section-member', memberRef.current)}
              className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Shared Member View
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => focusSection('section-register', registerRef.current)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#1B365D] hover:bg-[#142A4A] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Register Apartment
            </button>
          </div>
        </div>
      </header>

      {/* Institutional Header Band */}
      <section id="top" className="relative z-10 bg-[#1B365D]/95 backdrop-blur-sm text-white px-6 lg:px-10 py-10">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Apartment Maintenance &amp; Expense Portal
            </h1>
            <p className="mt-2 text-sm sm:text-base text-slate-200 leading-relaxed">
              Register a new apartment ledger, sign in as an admin to manage flats and utility
              bills, or view statements as a member using the shared passcode.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-300 tabular-nums shrink-0">
            {status.apartments.length}{' '}
            {status.apartments.length === 1 ? 'Apartment' : 'Apartments'} Saved · AES-256-GCM
            Encrypted
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="relative z-10 flex-1 px-6 lg:px-10 py-8 lg:py-10 space-y-6">
        {/* Cloud Account Sync Bar */}
        {firebaseReady && (
          <section
            aria-label="Cloud Storage Account"
            className="max-w-7xl mx-auto bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <Cloud className="w-4 h-4 text-[#1B365D] shrink-0 mt-0.5" />
              <div className="min-w-0">
                {firebaseUser ? (
                  <>
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      Cloud Sync Active · {firebaseUser.email}
                    </div>
                    <p className="text-xs text-slate-500">
                      {cloudSyncBusy
                        ? 'Syncing encrypted apartments with cloud storage...'
                        : cloudNotice ||
                          'Your registered apartments are encrypted and synced across browsers and devices.'}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-semibold text-slate-900">
                      Sign in with Google to access saved apartments from any browser
                    </div>
                    <p className="text-xs text-slate-500">
                      Connect your Google account to load cloud-saved apartments and keep all
                      encrypted updates synced across devices.
                    </p>
                  </>
                )}
                {googleErr && (
                  <p className="mt-1 text-xs text-red-700" role="alert">
                    {googleErr}
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0">
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => void onGoogleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Sign Out Google</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() => void handleGoogleClick()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1B365D] hover:bg-[#142A4A] disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                  <span>{googleBusy ? 'Connecting...' : 'Continue with Google'}</span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Saved Apartments Quick-Access Directory */}
        {hasApartments && (
          <section
            aria-label="Saved Apartments"
            className="max-w-7xl mx-auto bg-white border border-slate-200 rounded-lg p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Saved Apartments ({status.apartments.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Select a registered apartment below to sign in directly as an admin or shared
                  member.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {firebaseUser ? 'Encrypted · Cloud & Server Synced' : 'Encrypted on Server'}
              </span>
            </div>
            <div className="mt-3 divide-y divide-slate-100">
              {status.apartments.map((apt) => (
                <div
                  key={apt.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {apt.buildingName}
                    </div>
                    <div className="text-xs font-mono text-slate-500">Code: {apt.code}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleQuickSelectApartment(apt.id, 'admin')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Admin Access
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickSelectApartment(apt.id, 'member')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-md border border-[#1B365D] bg-white hover:bg-[#EFF6FF] text-[#1B365D] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Member View
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Three Dedicated Home Page Sections */}
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {/* SECTION 1: REGISTER APARTMENT */}
          <section
            id="section-register"
            className="bg-white border border-slate-200 rounded-lg p-6 lg:p-7 flex flex-col"
          >
            <form
              id="form-register-apartment"
              onSubmit={handleRegisterSubmit}
              className="flex-1 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-[#1B365D]">
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>01. New Building Setup</span>
                </div>
                <h2 className="mt-2 text-xl font-bold text-slate-900">Register Apartment</h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  Create a private, encrypted ledger for your apartment with an admin password and
                  a shared member passcode.
                </p>

                <div className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="reg-building-name"
                      className="block text-xs font-medium text-slate-800"
                    >
                      Apartment Name *
                    </label>
                    <input
                      ref={registerRef}
                      id="reg-building-name"
                      type="text"
                      required
                      maxLength={120}
                      value={buildingName}
                      onChange={(e) => handleBuildingNameChange(e.target.value)}
                      placeholder="e.g. Green View Residency"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reg-apartment-code"
                      className="block text-xs font-medium text-slate-800"
                    >
                      Apartment Access Code *
                    </label>
                    <input
                      id="reg-apartment-code"
                      type="text"
                      required
                      minLength={3}
                      maxLength={24}
                      value={apartmentCode}
                      onChange={(e) => {
                        setCodeEditedManually(true);
                        setApartmentCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                      }}
                      placeholder="e.g. GREENVIEW"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reg-admin-pw"
                      className="block text-xs font-medium text-slate-800"
                    >
                      Admin Password * (8+ chars)
                    </label>
                    <div className="mt-1 relative">
                      <input
                        id="reg-admin-pw"
                        type={showSetupPasswords ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={setupAdminPassword}
                        onChange={(e) => setSetupAdminPassword(e.target.value)}
                        placeholder="Private password for admin"
                        className="w-full rounded-md border border-slate-300 px-3 py-2 pr-9 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSetupPasswords((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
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
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="reg-member-pw"
                        className="block text-xs font-medium text-slate-800"
                      >
                        Shared Member Passcode * (6+ chars)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setSetupMemberPassword(generateReadablePassword(10));
                          setShowSetupPasswords(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#1B365D] hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Generate</span>
                      </button>
                    </div>
                    <input
                      id="reg-member-pw"
                      type={showSetupPasswords ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={setupMemberPassword}
                      onChange={(e) => setSetupMemberPassword(e.target.value)}
                      placeholder="Passcode shared with residents"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                    />
                  </div>

                  <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeNovExpenses}
                      onChange={(e) => setIncludeNovExpenses(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#1B365D] focus:ring-[#1B365D]"
                    />
                    <span>Preload November 2026 utility &amp; staff expense entries</span>
                  </label>

                  {registerError && (
                    <div
                      role="alert"
                      className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800"
                    >
                      {registerError}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={registerBusy}
                  className="w-full rounded-md bg-[#1B365D] hover:bg-[#142A4A] disabled:opacity-60 text-white font-medium text-sm py-2.5 px-4 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {registerBusy ? 'Creating Encrypted Ledger...' : 'Register Apartment'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 2: ADMIN ACCESS */}
          <section
            id="section-admin"
            className="bg-white border border-slate-200 rounded-lg p-6 lg:p-7 flex flex-col"
          >
            <form
              id="form-admin-login"
              onSubmit={handleAdminLogin}
              className="flex-1 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>02. Committee Management</span>
                </div>
                <h2 className="mt-2 text-xl font-bold text-slate-900">Admin Access</h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  Manage flats, owners, tenants, monthly Rs. 2,000 payment status, utility
                  expenses, corpus funds, and shared member passcodes.
                </p>

                <div className="mt-6 space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="admin-apartment-input"
                        className="block text-xs font-medium text-slate-800"
                      >
                        Select Apartment *
                      </label>
                      {hasApartments && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdminManualCode((v) => !v);
                            setAdminError(null);
                          }}
                          className="text-xs font-medium text-[#1B365D] hover:underline cursor-pointer"
                        >
                          {adminManualCode ? 'Choose from list' : 'Enter code'}
                        </button>
                      )}
                    </div>

                    {adminManualCode || !hasApartments ? (
                      <input
                        ref={adminRef}
                        id="admin-apartment-input"
                        type="text"
                        required
                        value={adminAptCode}
                        onChange={(e) => setAdminAptCode(e.target.value)}
                        placeholder="Enter apartment code or name"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                    ) : (
                      <select
                        id="admin-apartment-input"
                        value={adminAptId}
                        onChange={(e) => setAdminAptId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      >
                        {status.apartments.map((apt) => (
                          <option key={apt.id} value={apt.id}>
                            {apt.buildingName} ({apt.code})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="admin-password-input"
                      className="block text-xs font-medium text-slate-800"
                    >
                      Admin Password *
                    </label>
                    <div className="mt-1 relative">
                      <input
                        ref={!adminManualCode && hasApartments ? adminRef : undefined}
                        id="admin-password-input"
                        type={showAdminPassword ? 'text' : 'password'}
                        required
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Enter apartment admin password"
                        className="w-full rounded-md border border-slate-300 px-3 py-2 pr-9 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        aria-label={showAdminPassword ? 'Hide admin password' : 'Show admin password'}
                      >
                        {showAdminPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {!hasApartments && (
                    <p className="text-xs text-slate-500">
                      {firebaseUser
                        ? 'No saved apartments found for this account yet. Use 01. Register Apartment or enter an existing apartment code.'
                        : 'Sign in with Google above to load your cloud-saved apartments, or register a new apartment in section 01.'}
                    </p>
                  )}

                  <div className="pt-2 text-xs text-slate-500 space-y-1">
                    <div>Full permissions for this apartment:</div>
                    <div>· Add, modify, remove, and delete flats &amp; residents</div>
                    <div>· Mark monthly payments Paid or Pending</div>
                    <div>· Manage utility costs, corpus funds &amp; passcodes</div>
                  </div>

                  {adminError && (
                    <div
                      role="alert"
                      className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800"
                    >
                      {adminError}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={adminBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-medium text-sm py-2.5 px-4 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>{adminBusy ? 'Verifying...' : 'Sign In as Admin'}</span>
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 3: SHARED MEMBER ACCESS */}
          <section
            id="section-member"
            className="bg-white border border-slate-200 rounded-lg p-6 lg:p-7 flex flex-col"
          >
            <form
              id="form-member-login"
              onSubmit={handleMemberLogin}
              className="flex-1 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Users className="w-4 h-4 shrink-0" />
                  <span>03. Resident Transparency</span>
                </div>
                <h2 className="mt-2 text-xl font-bold text-slate-900">Shared Member View</h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  Owners and tenants can view all monthly collections, building expenses, corpus
                  fund entries, unit ledgers, and export statements using the shared passcode.
                </p>

                <div className="mt-6 space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="member-apartment-input"
                        className="block text-xs font-medium text-slate-800"
                      >
                        Select Apartment *
                      </label>
                      {hasApartments && (
                        <button
                          type="button"
                          onClick={() => {
                            setMemberManualCode((v) => !v);
                            setMemberError(null);
                          }}
                          className="text-xs font-medium text-[#1B365D] hover:underline cursor-pointer"
                        >
                          {memberManualCode ? 'Choose from list' : 'Enter code'}
                        </button>
                      )}
                    </div>

                    {memberManualCode || !hasApartments ? (
                      <input
                        ref={memberRef}
                        id="member-apartment-input"
                        type="text"
                        required
                        value={memberAptCode}
                        onChange={(e) => setMemberAptCode(e.target.value)}
                        placeholder="Enter apartment code given by admin"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                    ) : (
                      <select
                        id="member-apartment-input"
                        value={memberAptId}
                        onChange={(e) => setMemberAptId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      >
                        {status.apartments.map((apt) => (
                          <option key={apt.id} value={apt.id}>
                            {apt.buildingName} ({apt.code})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="member-passcode-input"
                      className="block text-xs font-medium text-slate-800"
                    >
                      Shared Member Passcode *
                    </label>
                    <div className="mt-1 relative">
                      <input
                        ref={!memberManualCode && hasApartments ? memberRef : undefined}
                        id="member-passcode-input"
                        type={showMemberPasscode ? 'text' : 'password'}
                        required
                        value={memberPasscode}
                        onChange={(e) => setMemberPasscode(e.target.value)}
                        placeholder="Enter shared passcode from admin"
                        className="w-full rounded-md border border-slate-300 px-3 py-2 pr-9 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMemberPasscode((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        aria-label={
                          showMemberPasscode ? 'Hide shared passcode' : 'Show shared passcode'
                        }
                      >
                        {showMemberPasscode ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {!memberManualCode &&
                    selectedMemberApt &&
                    !selectedMemberApt.memberPasswordConfigured && (
                      <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                        This apartment does not have a shared passcode configured yet.
                      </div>
                    )}

                  <div className="pt-2 text-xs text-slate-500 space-y-1">
                    <div>Included in Member View (read-only):</div>
                    <div>· Monthly Maintenance Sheet &amp; corpus balance</div>
                    <div>· Flat-by-flat Paid / Pending status &amp; unit ledgers</div>
                    <div>· Export monthly CSV &amp; printable PDF statements</div>
                  </div>

                  {memberError && (
                    <div
                      role="alert"
                      className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800"
                    >
                      {memberError}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={memberBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-[#1B365D] bg-white hover:bg-[#EFF6FF] disabled:opacity-60 text-[#1B365D] font-semibold text-sm py-2.5 px-4 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>{memberBusy ? 'Verifying...' : 'View Apartment Ledger'}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      </main>

      {/* Quiet Institutional Footer */}
      <footer className="bg-white border-t border-slate-200 px-6 lg:px-10 py-5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>NivasLedger · Encrypted Apartment Expense &amp; Maintenance Ledger</span>
          <span>
            AES-256-GCM Encrypted Cloud &amp; Server Vault · Isolated Per-Apartment Sessions ·
            Salted Scrypt Passcodes
          </span>
        </div>
      </footer>
    </div>
  );
}
