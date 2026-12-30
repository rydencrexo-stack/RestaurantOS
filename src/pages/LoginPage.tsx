import { useState } from 'react';
import { ArrowRight, CheckCircle2, Moon, Sun, UserPlus, UtensilsCrossed } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import { PERMISSION_OPTIONS, resolvePermissions, ROLE_LABELS, sanitizeName } from '@/src/lib/utils';
import { Button, Field, Input } from '@/src/components/ui/Primitives';
import type { StaffInvite } from '@/src/types';

export function LoginPage() {
  const {
    user,
    profile,
    restaurant,
    pendingInvites,
    signInWithGoogle,
    createInitialRestaurant,
    acceptStaffInvite,
    error,
    signOut,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [signingIn, setSigningIn] = useState(false);
  const [restName, setRestName] = useState('');
  const [creating, setCreating] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [showCreateAnyway, setShowCreateAnyway] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setSigningIn(true);
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleAcceptInvite = async (invite: StaffInvite) => {
    setAcceptingId(invite.id);
    setLocalError(null);
    try {
      await acceptStaffInvite(invite);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not join restaurant workspace.');
    } finally {
      setAcceptingId(null);
    }
  };

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restName.trim()) {
      setLocalError('Please enter your restaurant name.');
      return;
    }
    setCreating(true);
    setLocalError(null);
    try {
      await createInitialRestaurant(restName);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not create restaurant workspace.');
    } finally {
      setCreating(false);
    }
  };

  const needsWorkspace = Boolean(user && (!profile || !restaurant));
  const hasInvites = needsWorkspace && pendingInvites.length > 0 && !showCreateAnyway;

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Editorial Photo Split */}
      <div className="relative hidden lg:block overflow-hidden bg-black">
        <img
          src="/src/assets/images/login_dining_room_1798634540946.jpg"
          alt="Contemporary restaurant dining room with walnut tables and open kitchen pass"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/25" />
        <div className="relative h-full flex flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#e8452e] flex items-center justify-center shadow-[0_8px_20px_-6px_rgba(232,69,46,0.8)]">
              <UtensilsCrossed className="w-4 h-4 text-white" />
            </span>
            <span className="text-xl font-bold tracking-tight">Mise</span>
          </div>
          <div className="max-w-lg space-y-4">
            <h1 className="text-4xl font-bold tracking-tight leading-tight text-balance">
              Every table, ticket, bill, and shift in one place.
            </h1>
            <p className="text-sm text-stone-300 leading-relaxed">
              Built for independent restaurants with AI menu scanning, QR table sessions, real-time kitchen display, GST invoicing, and WhatsApp billing.
            </p>
          </div>
          <p className="text-xs text-stone-400">Owner · Manager · Waiter · Cashier · Kitchen</p>
        </div>
      </div>

      {/* Sign-In / Staff Invite / Workspace Creation Column */}
      <div className="relative flex flex-col justify-center px-6 sm:px-12 lg:px-20 py-12">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="glass-control absolute top-6 right-6 inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-semibold cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[#f2644f]" />
              <span>Off-White UI</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5" />
              <span>Black UI</span>
            </>
          )}
        </button>

        <div className="glass-card animate-fade-up w-full max-w-md mx-auto p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-[#241710] dark:text-white">
              {hasInvites
                ? 'Staff Invitation Found'
                : needsWorkspace
                ? 'Create your restaurant'
                : 'Sign in to Mise'}
            </h2>
            <p className="text-sm text-[#6b5344] dark:text-stone-400">
              {hasInvites
                ? 'Your restaurant owner invited you to join their workspace.'
                : needsWorkspace
                ? 'Launch your independent restaurant workspace to start setup.'
                : 'Owners and staff sign in with Google to access their dashboard, order store, or kitchen.'}
            </p>
          </div>

          {(error || localError) && (
            <div className="p-3.5 rounded-2xl border border-[#e8452e]/40 bg-[#e8452e]/10 text-sm text-[#b82b19] dark:text-[#ff8a78]">
              {localError || error}
            </div>
          )}

          {!needsWorkspace ? (
            <div className="space-y-4">
              <Button
                type="button"
                size="lg"
                onClick={handleSignIn}
                disabled={signingIn}
                className="w-full"
              >
                {signingIn ? 'Signing in...' : 'Continue with Google'}
                <ArrowRight className="w-4 h-4" />
              </Button>
              <div className="p-3.5 rounded-2xl bg-[#e5d5c1]/45 dark:bg-white/[0.04] border border-[#cbb79e]/40 dark:border-white/[0.08] space-y-1 text-xs text-[#5e4637] dark:text-stone-300">
                <p className="font-semibold text-[#241710] dark:text-white flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-[#e8452e]" />
                  Added as staff by an owner?
                </p>
                <p className="leading-relaxed">
                  Click <span className="font-semibold">Continue with Google</span> using the exact Google email your owner added in Staff. You will automatically see your invite and join right in.
                </p>
              </div>
            </div>
          ) : hasInvites ? (
            <div className="space-y-4">
              <div className="text-xs text-[#6b5344] dark:text-stone-400">
                Signed in as <span className="font-semibold text-[#241710] dark:text-white">{user?.email}</span>
              </div>
              {pendingInvites.map((inv) => {
                const eff = resolvePermissions(inv.role, inv.permissions);
                const enabledLabels = PERMISSION_OPTIONS.filter((opt) => eff[opt.key]).map((opt) => opt.label);
                return (
                  <div
                    key={inv.id}
                    className="p-4 rounded-2xl bg-[#e5d5c1]/45 dark:bg-white/[0.05] border border-[#cbb79e]/50 dark:border-white/[0.12] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-base font-bold text-[#241710] dark:text-white">
                          {inv.restaurantName}
                        </p>
                        <p className="text-xs text-[#6b5344] dark:text-stone-400">
                          Role: <span className="font-semibold text-[#e8452e]">{ROLE_LABELS[inv.role]}</span> · Code{' '}
                          <span className="font-mono">{inv.inviteCode}</span>
                        </p>
                      </div>
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6b5344] dark:text-stone-400">
                        Access Included
                      </p>
                      <p className="text-xs text-[#241710] dark:text-stone-200 leading-relaxed">
                        {enabledLabels.join(' · ') || 'Basic access'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="lg"
                      onClick={() => handleAcceptInvite(inv)}
                      disabled={acceptingId === inv.id}
                      className="w-full"
                    >
                      {acceptingId === inv.id ? 'Joining Workspace...' : `Join ${inv.restaurantName}`}
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })}

              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowCreateAnyway(true)}
                  className="text-[#6b5344] dark:text-stone-400 hover:text-[#241710] dark:hover:text-white underline cursor-pointer"
                >
                  Create my own restaurant instead
                </button>
                <button
                  type="button"
                  onClick={() => signOut()}
                  className="text-[#e8452e] font-semibold hover:underline cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCreateRestaurant} className="space-y-5">
              <div className="text-xs text-[#6b5344] dark:text-stone-400">
                Signed in as <span className="font-semibold text-[#241710] dark:text-white">{user?.email}</span>
              </div>
              <Field label="Restaurant Name" hint="Letters and spaces, up to 30 characters.">
                <Input
                  value={restName}
                  onChange={(e) => setRestName(sanitizeName(e.target.value))}
                  maxLength={30}
                  placeholder="e.g., Spice Courtyard"
                  required
                />
              </Field>
              <div className="p-3 rounded-2xl bg-[#e5d5c1]/40 dark:bg-white/[0.04] border border-[#cbb79e]/40 dark:border-white/[0.08] text-xs text-[#5e4637] dark:text-stone-400">
                Trying to join as staff? No pending invite was found for this email. Ask the owner to check your Google email in Staff &amp; Roles.
              </div>
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={creating} className="flex-1">
                  {creating ? 'Creating...' : 'Start Setup Wizard'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <Button type="button" variant="secondary" onClick={() => signOut()}>
                  Sign out
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
