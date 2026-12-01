import React, { useMemo, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, KeyRound, X } from 'lucide-react';
import { useTeam } from '../../hooks/useTeam';
import { useAuthStore } from '../../store/authStore';
import { hashStaffPin, isValidPinFormat, ROLE_META } from '../../utils/rbac';
import { BusinessRole } from '../../types';

export interface SupervisorAuthorizationResult {
  uid: string;
  name: string;
  role: BusinessRole;
  method: 'pin' | 'signed_in_admin';
}

interface SupervisorPinModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  actionLabel?: string;
  onClose: () => void;
  onAuthorized: (supervisor: SupervisorAuthorizationResult) => void | Promise<void>;
}

export function SupervisorPinModal({
  isOpen,
  title,
  description,
  actionLabel = 'Authorize Action',
  onClose,
  onAuthorized,
}: SupervisorPinModalProps) {
  const { tenant, user } = useAuthStore();
  const { members } = useTeam();

  const [selectedUid, setSelectedUid] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const pinEnabledSupervisors = useMemo(
    () =>
      members.filter(
        (m) =>
          m.status === 'active' &&
          (m.role === 'admin' || m.role === 'manager') &&
          Boolean(m.posPinHash)
      ),
    [members]
  );

  useEffect(() => {
    if (isOpen) {
      setSelectedUid('');
      setPinInput('');
      setError(null);
      setIsVerifying(false);
    }
  }, [isOpen]);

  if (!isOpen || !tenant) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifying) return;
    const cleanPin = pinInput.trim();
    if (!isValidPinFormat(cleanPin)) {
      setError('Enter a 4-digit Manager or Admin PIN.');
      return;
    }

    setError(null);
    setIsVerifying(true);
    try {
      const candidates = selectedUid
        ? pinEnabledSupervisors.filter((m) => m.uid === selectedUid)
        : pinEnabledSupervisors;

      let matched = null;
      for (const candidate of candidates) {
        const hash = await hashStaffPin(tenant.id, candidate.uid, cleanPin);
        if (hash === candidate.posPinHash) {
          matched = candidate;
          break;
        }
      }

      if (!matched) {
        setError('Invalid Manager/Admin PIN. Only an active Admin or Manager PIN can approve this override.');
        return;
      }

      await onAuthorized({
        uid: matched.uid,
        name: matched.name,
        role: matched.role,
        method: 'pin',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSignedInAdminBypass = async () => {
    if (!user || user.role !== 'admin' || isVerifying) return;
    setIsVerifying(true);
    try {
      await onAuthorized({
        uid: user.uid,
        name: user.name,
        role: user.role,
        method: 'signed_in_admin',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="supervisor-pin-title"
    >
      <div className="bg-surface border border-border rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]">
        <div className="p-5 border-b border-border flex items-center justify-between bg-primary text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert size={18} className="shrink-0" />
            <div className="min-w-0">
              <h3 id="supervisor-pin-title" className="text-base font-bold text-white truncate">
                {title}
              </h3>
              <p className="text-[11px] text-white/75 truncate">Supervisor PIN Authorization</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close supervisor approval"
            className="p-1 hover:bg-white/10 rounded-lg shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="p-3 rounded-xl bg-surface-alt border border-border text-xs text-text-secondary">
            {description}
          </div>

          {pinEnabledSupervisors.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-primary space-y-2">
              <p className="font-bold flex items-center gap-1.5">
                <KeyRound size={14} className="text-amber-600 shrink-0" />
                No Manager or Admin PIN set yet
              </p>
              <p className="text-text-secondary">
                Assign a 4-digit POS PIN to at least one Manager or Admin in Team &amp; Branches to enforce counter PIN overrides.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  to="/team"
                  onClick={onClose}
                  className="font-bold text-accent hover:underline"
                >
                  Set Supervisor PINs &rarr;
                </Link>
              </div>
              {user?.role === 'admin' && (
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={handleSignedInAdminBypass}
                  className="btn btn-primary w-full text-xs mt-2"
                >
                  {isVerifying ? 'Authorizing...' : 'Proceed as Signed-in Admin'}
                </button>
              )}
            </div>
          ) : (
            <>
              {error && (
                <div className="p-2.5 rounded-lg bg-danger/10 border border-danger/25 text-danger text-xs font-medium">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-primary mb-1">
                  Approving Supervisor (Optional — or enter PIN directly)
                </label>
                <select
                  className="input w-full text-sm"
                  value={selectedUid}
                  onChange={(e) => setSelectedUid(e.target.value)}
                >
                  <option value="">Auto-detect Manager / Admin by PIN</option>
                  {pinEnabledSupervisors.map((sup) => (
                    <option key={sup.uid} value={sup.uid}>
                      {sup.name} ({ROLE_META[sup.role]?.label || sup.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-primary mb-1">
                  Supervisor 4-Digit PIN *
                </label>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  placeholder="••••"
                  className="input w-full font-mono text-center text-2xl tracking-[0.55em]"
                  value={pinInput}
                  onChange={(e) => {
                    setError(null);
                    setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  autoFocus
                />
              </div>
            </>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary flex-1"
            >
              Cancel
            </button>
            {pinEnabledSupervisors.length > 0 && (
              <button
                type="submit"
                disabled={isVerifying || pinInput.length !== 4}
                className="btn btn-primary flex-1"
              >
                {isVerifying ? 'Verifying...' : actionLabel}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
