import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Clock3, Download, LogIn, LogOut } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { downloadCsv, generateId, toDateInputValue } from '@/src/lib/utils';
import { Button, Card, EmptyState, PageHeader, StatusText } from '@/src/components/ui/Primitives';
import type { AttendanceRecord } from '@/src/types';

export function AttendancePage() {
  const { restaurant, user, profile, role } = useAuth();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const today = toDateInputValue();
  const isManagerView = role === 'owner' || role === 'manager';

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const unsub = onSnapshot(
      query(collection(db, 'restaurants', rid, 'attendance'), limit(150)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AttendanceRecord)
          .sort((a, b) => b.date.localeCompare(a.date));
        setRecords(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/attendance`)
    );
    return unsub;
  }, [restaurant?.id]);

  const myToday = records.find((r) => r.employeeUid === user?.uid && r.date === today);
  const visibleRecords = isManagerView ? records : records.filter((r) => r.employeeUid === user?.uid);

  const handleCheckIn = async () => {
    if (!restaurant?.id || !user) return;
    const now = new Date();
    const hour = now.getHours();
    const isLate = hour >= 10;
    const id = generateId('att');
    try {
      await setDoc(doc(db, 'restaurants', restaurant.id, 'attendance', id), {
        id,
        restaurantId: restaurant.id,
        employeeUid: user.uid,
        employeeName: profile?.displayName || user.displayName || 'Staff',
        date: today,
        checkInTime: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        status: isLate ? 'late' : 'present',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `restaurants/${restaurant.id}/attendance/${id}`);
    }
  };

  const handleCheckOut = async () => {
    if (!restaurant?.id || !myToday) return;
    const now = new Date();
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'attendance', myToday.id), {
        checkOutTime: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        status: 'checked_out',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/attendance/${myToday.id}`);
    }
  };

  const exportCsv = () => {
    downloadCsv(
      `attendance-${today}.csv`,
      ['Date', 'Employee', 'Check In', 'Check Out', 'Status'],
      visibleRecords.map((r) => [r.date, r.employeeName, r.checkInTime || '', r.checkOutTime || '', r.status])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance"
        subtitle={
          isManagerView
            ? 'Check in/out tracking, late arrival records, and daily attendance export.'
            : 'Check in when your shift starts and check out when you finish.'
        }
        actions={
          isManagerView ? (
            <Button variant="secondary" size="sm" onClick={exportCsv} disabled={visibleRecords.length === 0}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
          ) : undefined
        }
      />

      {/* Big Clear Shift Card for Quick Mobile/Tablet Check-In & Check-Out */}
      <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-up">
        <div className="flex items-center gap-4">
          <span className="w-12 h-12 rounded-2xl bg-[#e8452e]/15 text-[#e8452e] flex items-center justify-center shrink-0">
            <Clock3 className="w-6 h-6" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6b5344] dark:text-stone-400">
              My Shift · {today}
            </p>
            <p className="text-lg font-bold text-[#241710] dark:text-white mt-0.5">
              {!myToday
                ? 'Not Checked In'
                : myToday.status === 'checked_out'
                ? 'Shift Completed'
                : `Active Since ${myToday.checkInTime}`}
            </p>
            {myToday?.checkOutTime && (
              <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">
                {myToday.checkInTime} – {myToday.checkOutTime}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!myToday ? (
            <Button size="lg" onClick={handleCheckIn}>
              <LogIn className="w-4 h-4" />
              Check In
            </Button>
          ) : myToday.status !== 'checked_out' ? (
            <Button size="lg" variant="secondary" onClick={handleCheckOut}>
              <LogOut className="w-4 h-4" />
              Check Out
            </Button>
          ) : (
            <StatusText label="Checked Out" tone="emerald" />
          )}
        </div>
      </Card>

      {visibleRecords.length === 0 ? (
        <EmptyState
          title="No attendance logs yet"
          description="Use Check In above to record your first shift of the day."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Check In</th>
                  <th className="px-4 py-3">Check Out</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {visibleRecords.map((r) => (
                  <tr key={r.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.date}</td>
                    <td className="px-4 py-3 font-medium">{r.employeeName}</td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.checkInTime || '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.checkOutTime || '—'}</td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={r.status.replace('_', ' ')}
                        tone={r.status === 'present' ? 'emerald' : r.status === 'late' ? 'amber' : 'slate'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
