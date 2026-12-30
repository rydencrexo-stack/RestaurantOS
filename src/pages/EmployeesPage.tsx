import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Check, Copy, Edit2, Plus, RotateCcw, ShieldCheck, ShoppingBag } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import {
  DEFAULT_PERMISSIONS_BY_ROLE,
  generateId,
  generateInviteCode,
  isValidName,
  isValidPhone,
  PERMISSION_OPTIONS,
  resolvePermissions,
  ROLE_LABELS,
  sanitizeName,
  sanitizePhone,
} from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText } from '@/src/components/ui/Primitives';
import type { EmployeeRole, Order, PermissionKey, RestaurantMember, StaffInvite, StaffPermissions } from '@/src/types';

export function EmployeesPage() {
  const { restaurant, user, writeAuditLog } = useAuth();
  const [rawMembers, setRawMembers] = useState<RestaurantMember[]>([]);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [orderStatsByUid, setOrderStatsByUid] = useState<Map<string, { count: number; total: number }>>(new Map());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RestaurantMember | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [form, setForm] = useState<{
    fullName: string;
    username: string;
    email: string;
    phone: string;
    role: EmployeeRole;
    shiftStart: string;
    shiftEnd: string;
    isActive: boolean;
    permissions: StaffPermissions;
  }>({
    fullName: '',
    username: '',
    email: '',
    phone: '',
    role: 'waiter',
    shiftStart: '09:00',
    shiftEnd: '18:00',
    isActive: true,
    permissions: { ...DEFAULT_PERMISSIONS_BY_ROLE.waiter },
  });

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const unsubMembers = onSnapshot(
      query(collection(db, 'restaurants', rid, 'members'), limit(100)),
      (snap) => setRawMembers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RestaurantMember, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/members`)
    );
    const unsubInvites = onSnapshot(
      query(collection(db, 'staffInvites'), where('restaurantId', '==', rid), limit(100)),
      (snap) => setInvites(snap.docs.map((d) => d.data() as StaffInvite)),
      (err) => console.warn('Staff invites listener skipped:', err)
    );
    getDocs(query(collection(db, 'restaurants', rid, 'orders'), limit(300)))
      .then((snap) => {
        const map = new Map<string, { count: number; total: number }>();
        snap.docs.forEach((d) => {
          const ord = d.data() as Order;
          if (!ord.createdBy || ord.status === 'cancelled') return;
          const prev = map.get(ord.createdBy) || { count: 0, total: 0 };
          prev.count += 1;
          prev.total += Number(ord.subtotal) || 0;
          map.set(ord.createdBy, prev);
        });
        setOrderStatsByUid(map);
      })
      .catch((err) => console.warn('Order stats load skipped:', err));

    return () => {
      unsubMembers();
      unsubInvites();
    };
  }, [restaurant?.id]);

  // Hide superseded placeholder emp_* records once that employee accepts and joins with their real Firebase Auth uid
  const members = useMemo(() => {
    const linkedPlaceholders = new Set<string>();
    rawMembers.forEach((m) => {
      if (m.memberRecordId) linkedPlaceholders.add(m.memberRecordId);
    });
    return rawMembers.filter((m) => !linkedPlaceholders.has(m.id));
  }, [rawMembers]);

  const inviteByMemberOrEmail = useMemo(() => {
    const byMember = new Map<string, StaffInvite>();
    const byEmail = new Map<string, StaffInvite>();
    invites.forEach((inv) => {
      byMember.set(inv.memberId, inv);
      if (inv.status === 'pending') {
        byEmail.set(inv.emailLower, inv);
      }
    });
    return { byMember, byEmail };
  }, [invites]);

  const openCreate = () => {
    setEditing(null);
    setFormError(null);
    setForm({
      fullName: '',
      username: '',
      email: '',
      phone: '',
      role: 'waiter',
      shiftStart: '09:00',
      shiftEnd: '18:00',
      isActive: true,
      permissions: { ...DEFAULT_PERMISSIONS_BY_ROLE.waiter },
    });
    setFormOpen(true);
  };

  const openEdit = (m: RestaurantMember) => {
    setEditing(m);
    setFormError(null);
    setForm({
      fullName: m.fullName,
      username: m.username || '',
      email: m.email || '',
      phone: m.phone || '',
      role: m.role,
      shiftStart: m.shiftStart || '09:00',
      shiftEnd: m.shiftEnd || '18:00',
      isActive: m.isActive,
      permissions: resolvePermissions(m.role, m.permissions),
    });
    setFormOpen(true);
  };

  const handleRoleChange = (nextRole: EmployeeRole) => {
    setForm((prev) => ({
      ...prev,
      role: nextRole,
      permissions: editing ? prev.permissions : { ...DEFAULT_PERMISSIONS_BY_ROLE[nextRole] },
    }));
  };

  const togglePermission = (key: PermissionKey) => {
    setForm((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [key]: !prev.permissions[key],
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !user) return;
    setFormError(null);

    if (!isValidName(form.fullName)) {
      setFormError('Full name must contain letters only (max 30 characters).');
      return;
    }
    if (form.phone && !isValidPhone(form.phone)) {
      setFormError('Mobile number must be exactly 10 digits.');
      return;
    }

    const emailLower = form.email.trim().toLowerCase();
    if (form.role !== 'owner' && !editing && (!emailLower || !emailLower.includes('@'))) {
      setFormError('Enter the staff member’s Google email so they can log in.');
      return;
    }

    const memberId = editing?.id || generateId('emp');
    const isLinkedRealUser = Boolean(editing && !editing.id.startsWith('emp_'));
    const existingInvite = editing
      ? inviteByMemberOrEmail.byMember.get(editing.memberRecordId || editing.id) ||
        (editing.inviteId ? invites.find((i) => i.id === editing.inviteId) : undefined) ||
        (emailLower ? inviteByMemberOrEmail.byEmail.get(emailLower) : undefined)
      : undefined;

    const shouldCreateOrUpdateInvite = form.role !== 'owner' && emailLower.includes('@') && !isLinkedRealUser;
    const inviteId = existingInvite?.id || editing?.inviteId || generateId('inv');
    const inviteCode = existingInvite?.inviteCode || editing?.inviteCode || generateInviteCode();
    const inviteStatus: 'pending' | 'accepted' | 'revoked' | undefined =
      form.role === 'owner'
        ? undefined
        : isLinkedRealUser
        ? 'accepted'
        : shouldCreateOrUpdateInvite
        ? existingInvite?.status === 'accepted'
          ? 'accepted'
          : form.isActive
          ? 'pending'
          : 'revoked'
        : undefined;

    setSaving(true);
    try {
      const memberData: Record<string, unknown> = {
        uid: editing?.uid || memberId,
        restaurantId: restaurant.id,
        fullName: form.fullName.trim(),
        username: form.username.trim(),
        email: emailLower,
        phone: form.phone.trim(),
        role: form.role,
        permissions: form.permissions,
        shiftStart: form.shiftStart,
        shiftEnd: form.shiftEnd,
        isActive: form.isActive,
        ...(editing ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      };
      if (shouldCreateOrUpdateInvite) {
        memberData.inviteId = inviteId;
        memberData.inviteCode = inviteCode;
        memberData.inviteStatus = inviteStatus;
      }

      await setDoc(doc(db, 'restaurants', restaurant.id, 'members', memberId), memberData, { merge: true });

      if (shouldCreateOrUpdateInvite && form.role !== 'owner') {
        const invitePayload: Record<string, unknown> = {
          id: inviteId,
          inviteCode,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name || 'Mise Restaurant',
          memberId: editing?.memberRecordId || memberId,
          emailLower,
          fullName: form.fullName.trim(),
          phone: form.phone.trim(),
          role: form.role,
          permissions: form.permissions,
          shiftStart: form.shiftStart,
          shiftEnd: form.shiftEnd,
          status: inviteStatus || 'pending',
          createdBy: existingInvite?.createdBy || user.uid,
          ...(existingInvite ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'staffInvites', inviteId), invitePayload, { merge: true });
      }

      await writeAuditLog(
        editing ? 'employee.updated' : 'employee.created',
        'employee',
        `${form.fullName.trim()} (${form.role})`,
        memberId
      );
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save employee.');
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/members/${memberId}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (m: RestaurantMember) => {
    if (!restaurant?.id || m.role === 'owner') return;
    const nextActive = !m.isActive;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'members', m.id), {
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      const inv = m.inviteId ? invites.find((i) => i.id === m.inviteId) : undefined;
      if (inv && inv.status !== 'accepted') {
        await updateDoc(doc(db, 'staffInvites', inv.id), {
          status: nextActive ? 'pending' : 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/members/${m.id}`);
    }
  };

  const copyLoginInstructions = (m: RestaurantMember) => {
    const appUrl = window.location.origin;
    const codePart = m.inviteCode ? `\nInvite Code: ${m.inviteCode}` : '';
    const msg = `Hi ${m.fullName}, you've been added to ${restaurant?.name || 'Mise'} as ${ROLE_LABELS[m.role]}.\n\nOpen: ${appUrl}\nSign in with Google using: ${m.email || '(your registered email)'}${codePart}`;
    navigator.clipboard?.writeText(msg).catch(() => {});
    setCopiedId(m.id);
    setTimeout(() => setCopiedId((prev) => (prev === m.id ? null : prev)), 2200);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff & Access"
        subtitle="Add employees, choose exactly what each role can access, and track waiter orders."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="w-3.5 h-3.5" />
            Add Employee
          </Button>
        }
      />

      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#e5d5c1]/35 dark:bg-white/[0.03]">
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-2xl bg-[#e8452e]/15 text-[#e8452e] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </span>
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-[#241710] dark:text-white">How added staff log in</p>
            <p className="text-[#6b5344] dark:text-stone-400 leading-relaxed">
              Add an employee with their <span className="font-semibold text-[#241710] dark:text-stone-200">Google email</span> and pick their access checkboxes. When they open this app and click <span className="font-semibold">Continue with Google</span> using that exact email, they automatically join your restaurant with only the pages you allowed.
            </p>
          </div>
        </div>
      </Card>

      {members.length === 0 ? (
        <EmptyState
          title="No staff added yet"
          description="Add managers, waiters, cashiers, and kitchen staff to give them login access and track shifts."
          action={<Button onClick={openCreate}>Add First Employee</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3">Name &amp; Login</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Access</th>
                  <th className="px-4 py-3">Orders Placed</th>
                  <th className="px-4 py-3">Shift</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {members.map((m) => {
                  const eff = resolvePermissions(m.role, m.permissions);
                  const accessList =
                    m.role === 'owner'
                      ? ['Full Access']
                      : PERMISSION_OPTIONS.filter((opt) => eff[opt.key]).map((opt) => opt.label);
                  const isLinked = m.role === 'owner' || !m.id.startsWith('emp_') || m.inviteStatus === 'accepted';
                  const stats = orderStatsByUid.get(m.uid) || { count: 0, total: 0 };

                  return (
                    <tr key={m.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#241710] dark:text-white">{m.fullName}</p>
                        <p className="text-xs text-[#6b5344] dark:text-stone-400">{m.email || 'No login email'}</p>
                        {m.phone && <p className="text-[11px] font-mono text-[#7c6252] dark:text-stone-500">{m.phone}</p>}
                      </td>
                      <td className="px-4 py-3 font-medium">{ROLE_LABELS[m.role]}</td>
                      <td className="px-4 py-3 max-w-[240px]">
                        <p className="text-xs text-[#5e4637] dark:text-stone-300 leading-relaxed">
                          {accessList.length > 0 ? accessList.join(' · ') : 'No pages enabled'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 text-xs font-mono font-bold tabular-nums text-[#241710] dark:text-white">
                          <ShoppingBag className="w-3.5 h-3.5 text-[#e8452e]" />
                          <span>{stats.count}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono tabular-nums text-[#6b5344] dark:text-stone-400 whitespace-nowrap">
                        {m.shiftStart || '09:00'}–{m.shiftEnd || '18:00'}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleActive(m)}
                          disabled={m.role === 'owner'}
                          className="cursor-pointer disabled:cursor-default text-left"
                        >
                          <StatusText
                            label={
                              !m.isActive
                                ? 'Inactive'
                                : isLinked
                                ? 'Active'
                                : 'Invite Pending'
                            }
                            tone={!m.isActive ? 'slate' : isLinked ? 'emerald' : 'amber'}
                          />
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {m.role !== 'owner' && m.email && (
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Copy login instructions"
                              onClick={() => copyLoginInstructions(m)}
                            >
                              {copiedId === m.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => openEdit(m)} title="Edit employee & access">
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={formOpen}
        size="lg"
        title={editing ? `Edit ${editing.fullName}` : 'Add Employee & Access'}
        description="Enter their Google email for login and choose exactly which sections they can use."
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-5">
          {formError && (
            <div className="p-3 rounded-2xl border border-[#e8452e]/40 bg-[#e8452e]/10 text-xs font-medium text-[#b82b19] dark:text-[#ff8a78]">
              {formError}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Full Name" hint="Letters only, max 30 characters">
              <Input
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: sanitizeName(e.target.value) })}
                maxLength={30}
                placeholder="e.g., Rahul Sharma"
                required
              />
            </Field>
            <Field label="Role">
              <Select
                value={form.role}
                disabled={editing?.role === 'owner'}
                onChange={(e) => handleRoleChange(e.target.value as EmployeeRole)}
              >
                <option value="waiter">Waiter</option>
                <option value="manager">Manager</option>
                <option value="cashier">Cashier</option>
                <option value="kitchen">Kitchen Staff</option>
                {editing?.role === 'owner' && <option value="owner">Owner</option>}
              </Select>
            </Field>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Google Login Email" hint="Staff signs in with this exact Google account">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="waiter@gmail.com"
                required={form.role !== 'owner' && !editing}
                disabled={editing ? !editing.id.startsWith('emp_') && editing.role !== 'owner' : false}
              />
            </Field>
            <Field label="Mobile Number" hint="10 digits integer only">
              <Input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: sanitizePhone(e.target.value) })}
                placeholder="9876543210"
              />
            </Field>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <Field label="Username (Optional)">
              <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </Field>
            <Field label="Shift Start">
              <Input type="time" value={form.shiftStart} onChange={(e) => setForm({ ...form, shiftStart: e.target.value })} />
            </Field>
            <Field label="Shift End">
              <Input type="time" value={form.shiftEnd} onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })} />
            </Field>
          </div>

          {/* Customizable Access Permissions */}
          {form.role !== 'owner' && (
            <div className="space-y-3 pt-3 border-t border-[#cbb79e]/40 dark:border-white/[0.08]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#241710] dark:text-white">Staff Access Options</h3>
                  <p className="text-xs text-[#6b5344] dark:text-stone-400">
                    Choose what this employee sees and can use after signing in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      permissions: { ...DEFAULT_PERMISSIONS_BY_ROLE[prev.role] },
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#e8452e] hover:underline cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset defaults
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                {PERMISSION_OPTIONS.map((opt) => {
                  const checked = Boolean(form.permissions[opt.key]);
                  return (
                    <label
                      key={opt.key}
                      className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all select-none ${
                        checked
                          ? 'bg-[#e8452e]/10 border-[#e8452e]/50'
                          : 'bg-[#e5d5c1]/25 dark:bg-white/[0.03] border-[#cbb79e]/40 dark:border-white/[0.08] hover:border-[#cbb79e]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePermission(opt.key)}
                        className="mt-0.5 w-4 h-4 accent-[#e8452e] rounded cursor-pointer shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-[#241710] dark:text-white">
                          {opt.label}
                        </span>
                        <span className="block text-[11px] text-[#6b5344] dark:text-stone-400 leading-snug">
                          {opt.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Employee & Create Invite'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
