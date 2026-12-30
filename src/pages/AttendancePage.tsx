import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Download, LogIn, LogOut } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { downloadCsv, generateId, toDateInputValue } from '@/src/lib/utils';
import { Button, Card, EmptyState, PageHeader, StatusText } from '@/src/components/ui/Primitives';
import type { AttendanceRecord } from '@/src/types';

export function AttendancePage() {
  const { restaurant, user, profile } = useAuth();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const today = toDateInputValue();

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
      records.map((r) => [r.date, r.employeeName, r.checkInTime || '', r.checkOutTime || '', r.status])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee Attendance"
        subtitle="Check in/out tracking, late arrival records, and daily attendance export."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={exportCsv} disabled={records.length === 0}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
            {!myToday ? (
              <Button size="sm" onClick={handleCheckIn}>
                <LogIn className="w-3.5 h-3.5" />
                Check In
              </Button>
            ) : myToday.status !== 'checked_out' ? (
              <Button size="sm" variant="secondary" onClick={handleCheckOut}>
                <LogOut className="w-3.5 h-3.5" />
                Check Out
              </Button>
            ) : null}
          </>
        }
      />

      {records.length === 0 ? (
        <EmptyState
          title="No attendance logs yet"
          description="Use Check In above to record the first shift of the day."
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
                {records.map((r) => (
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
