import React, { useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import type { BuildingSettings, SecurityMetadata } from '../types/ledger';
import { formatDisplayDate } from '../lib/format';

interface SecurityViewProps {
  apartmentCode: string;
  settings: BuildingSettings;
  security: SecurityMetadata;
  onSaveSettings: (settings: BuildingSettings) => Promise<void>;
  onUpdatePasswords: (payload: {
    memberPassword?: string;
    adminPassword?: string;
    currentAdminPassword?: string;
  }) => Promise<void>;
}

function generateReadablePassword(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export function SecurityView({
  apartmentCode,
  settings,
  security,
  onSaveSettings,
  onUpdatePasswords,
}: SecurityViewProps) {
  const [formSettings, setFormSettings] = useState<BuildingSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [settingsErr, setSettingsErr] = useState<string | null>(null);

  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  // Transient client-only copy helper right after admin sets a new member password
  const [lastSetMemberPassword, setLastSetMemberPassword] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  async function handleSettingsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSettingsErr(null);
    setSettingsMsg(null);
    setSavingSettings(true);
    try {
      await onSaveSettings({
        ...settings,
        ...formSettings,
        waterRatePerUnit: settings.waterRatePerUnit,
        waterBillingMode: settings.waterBillingMode,
      });
      setSettingsMsg('Building profile and corpus settings saved to encrypted vault.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Unable to save building settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPwErr(null);
    setPwMsg(null);
    if (!newMemberPassword && !newAdminPassword) {
      setPwErr('Enter a new shared member password or admin password to update.');
      return;
    }
    if (newAdminPassword && !currentAdminPassword) {
      setPwErr('Enter your current admin password to confirm changing the admin password.');
      return;
    }
    setSavingPw(true);
    const savedMemberPw = newMemberPassword || null;
    try {
      await onUpdatePasswords({
        memberPassword: newMemberPassword || undefined,
        adminPassword: newAdminPassword || undefined,
        currentAdminPassword: newAdminPassword ? currentAdminPassword : undefined,
      });
      if (savedMemberPw) {
        setLastSetMemberPassword(savedMemberPw);
        setCopiedInvite(false);
      }
      setPwMsg(
        savedMemberPw
          ? 'Shared member password updated. Previous member sessions must sign in with the new password.'
          : 'Admin password updated and encrypted.'
      );
      setNewMemberPassword('');
      setNewAdminPassword('');
      setCurrentAdminPassword('');
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : 'Unable to update passwords.');
    } finally {
      setSavingPw(false);
    }
  }

  async function handleCopyShareDetails() {
    if (!lastSetMemberPassword) return;
    const text = [
      `Apartment: ${settings.buildingName}`,
      `Apartment Code: ${apartmentCode}`,
      `Member Login Password: ${lastSetMemberPassword}`,
      'Select this apartment under "Member View" and enter the password above to view monthly statements and unit ledgers.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 3000);
    } catch {
      setCopiedInvite(false);
    }
  }

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Shared Member Password & Admin Credentials */}
      <section className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <KeyRound className="w-4 h-4 text-[#1B365D] shrink-0" />
              <span>Apartment Login Code &amp; Shared Member Password</span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Give apartment owners and tenants the apartment code below along with the shared
              member password so they can log in to this apartment&apos;s financial statements.
            </p>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">Apartment Access Code</div>
            <div className="mt-0.5 font-mono text-base font-bold text-[#1B365D]">
              {apartmentCode}
            </div>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  New Given Member Password (6+ characters)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewMemberPassword(generateReadablePassword(10));
                    setShowPasswords(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1B365D] hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Generate</span>
                </button>
              </div>
              <div className="mt-1.5 relative">
                <input
                  type={showPasswords ? 'text' : 'password'}
                  minLength={6}
                  value={newMemberPassword}
                  onChange={(e) => setNewMemberPassword(e.target.value)}
                  placeholder="Share with apartment residents"
                  className="w-full rounded-md border border-slate-300 px-3.5 py-2 pr-10 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                  aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                >
                  {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Last updated:{' '}
                {security.memberPasswordUpdatedAt
                  ? formatDisplayDate(security.memberPasswordUpdatedAt)
                  : 'Not set yet'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                New Admin Password (optional · 8+ characters)
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                minLength={8}
                disabled={security.envAdminOverride}
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder={
                  security.envAdminOverride
                    ? 'Managed via ADMIN_PASSCODE secret'
                    : 'Leave blank to keep current admin password'
                }
                className="mt-1.5 w-full rounded-md border border-slate-300 px-3.5 py-2 text-sm disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                {security.envAdminOverride
                  ? 'Controlled by the ADMIN_PASSCODE server environment variable.'
                  : security.adminPasswordUpdatedAt
                    ? `Last updated: ${formatDisplayDate(security.adminPasswordUpdatedAt)}`
                    : 'Stored as a salted scrypt hash on the server.'}
              </p>

              {newAdminPassword && !security.envAdminOverride && (
                <div className="mt-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Current Admin Password * (required to confirm)
                  </label>
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    required
                    value={currentAdminPassword}
                    onChange={(e) => setCurrentAdminPassword(e.target.value)}
                    placeholder="Enter current admin password"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                </div>
              )}
            </div>
          </div>

          {pwErr && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
              {pwErr}
            </div>
          )}
          {pwMsg && (
            <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-emerald-800">
              <Check className="w-4 h-4 shrink-0" />
              <span>{pwMsg}</span>
            </div>
          )}

          {/* Shareable credentials box right after updating member password */}
          {lastSetMemberPassword && (
            <div className="rounded-md bg-[#FEFCE8] border border-[#CA8A04] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs text-slate-800">
                <div className="font-bold text-[#1B365D]">
                  Member Login Credentials Ready to Share
                </div>
                <div>
                  Apartment: <strong className="font-semibold">{settings.buildingName}</strong> ·
                  Code: <strong className="font-mono">{apartmentCode}</strong> · Password:{' '}
                  <strong className="font-mono">{lastSetMemberPassword}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyShareDetails}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer whitespace-nowrap"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedInvite ? 'Copied to Clipboard' : 'Copy Member Invite'}</span>
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPw}
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-60 cursor-pointer"
            >
              {savingPw ? 'Updating...' : 'Update Access Passwords'}
            </button>
          </div>
        </form>
      </section>

      {/* Building & Corpus Settings */}
      <section className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6">
        <div className="pb-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">
            Building Profile &amp; Opening Corpus
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Configure the association title printed on monthly statements, default monthly
            maintenance rate, and opening corpus balance prior to recorded months.
          </p>
        </div>

        <form onSubmit={handleSettingsSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Association / Building Name *
              </label>
              <input
                type="text"
                required
                value={formSettings.buildingName}
                onChange={(e) =>
                  setFormSettings((s) => ({ ...s, buildingName: e.target.value }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Subtitle / Block</label>
              <input
                type="text"
                value={formSettings.address}
                onChange={(e) => setFormSettings((s) => ({ ...s, address: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Default Monthly Fee per Flat (Rs.) *
              </label>
              <input
                type="number"
                required
                min={0}
                value={formSettings.defaultMonthlyFee}
                onChange={(e) =>
                  setFormSettings((s) => ({
                    ...s,
                    defaultMonthlyFee: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Opening Corpus Balance (Rs.) *
              </label>
              <input
                type="number"
                required
                value={formSettings.openingCorpus}
                onChange={(e) =>
                  setFormSettings((s) => ({
                    ...s,
                    openingCorpus: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Statement Footer Note
            </label>
            <input
              type="text"
              value={formSettings.footerNote}
              onChange={(e) => setFormSettings((s) => ({ ...s, footerNote: e.target.value }))}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          {settingsErr && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
              {settingsErr}
            </div>
          )}
          {settingsMsg && (
            <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-emerald-800">
              <Check className="w-4 h-4 shrink-0" />
              <span>{settingsMsg}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-60 cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Building Settings'}
            </button>
          </div>
        </form>
      </section>

      {/* Backend Encryption Summary */}
      <section className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900 pb-4 border-b border-slate-200">
          <ShieldCheck className="w-4 h-4 text-[#1B365D] shrink-0" />
          <span>Backend Encryption &amp; Data Privacy</span>
        </div>

        <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Storage Cipher</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">{security.algorithm}</dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              Authenticated encryption with fresh 96-bit IV per write
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Key Management</dt>
            <dd className="mt-1 font-medium text-slate-900">
              {security.keySource === 'env'
                ? 'Server Secret + Per-Apartment Envelope'
                : 'Per-Apartment Password-Wrapped Key'}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {security.keySource === 'env'
                ? '256-bit apartment key wrapped with scrypt + DATA_ENCRYPTION_KEY'
                : '256-bit apartment key wrapped with scrypt; persists safely across restarts'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Encrypted Vault Size</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
              {(security.encryptedBytes / 1024).toFixed(1)} KB
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              Last encrypted: {formatDisplayDate(security.lastEncryptedAt)}
            </dd>
          </div>
        </dl>

        <div className="mt-5 pt-4 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
          <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <p>
            Passwords are never stored in plaintext—both admin and member passwords use salted{' '}
            <code className="font-mono">scrypt</code> hashes, sessions are scoped to this apartment
            only, and active tokens remain strictly in browser memory.
          </p>
        </div>
      </section>
    </div>
  );
}
