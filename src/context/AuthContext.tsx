import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from '@/src/lib/firebase';
import { generateId, resolvePermissions } from '@/src/lib/utils';
import { getQueuedOfflineOrders } from '@/src/lib/offlineQueue';
import type {
  EmployeeRole,
  PermissionKey,
  Restaurant,
  RestaurantMember,
  StaffInvite,
  StaffPermissions,
  UserProfile,
} from '@/src/types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  restaurant: Restaurant | null;
  role: EmployeeRole | undefined;
  permissions: StaffPermissions;
  pendingInvites: StaffInvite[];
  authReady: boolean;
  loadingData: boolean;
  error: string | null;
  isOnline: boolean;
  pendingOfflineCount: number;
  refreshOfflineCount: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  createInitialRestaurant: (name: string) => Promise<void>;
  acceptStaffInvite: (invite: StaffInvite) => Promise<void>;
  hasPermission: (key: PermissionKey) => boolean;
  refreshRestaurant: () => Promise<void>;
  writeAuditLog: (action: string, entityType: string, summary: string, entityId?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [pendingInvites, setPendingInvites] = useState<StaffInvite[]>([]);
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);

  const refreshOfflineCount = useCallback(async () => {
    try {
      const items = await getQueuedOfflineOrders();
      setPendingOfflineCount(items.length);
    } catch {
      setPendingOfflineCount(0);
    }
  }, []);

  useEffect(() => {
    testConnection();
    refreshOfflineCount();
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshOfflineCount]);

  const loadWorkspace = useCallback(async (firebaseUser: User) => {
    setLoadingData(true);
    setError(null);
    setPendingInvites([]);
    try {
      const userRef = doc(db, 'users', firebaseUser.uid);
      const userSnap = await getDoc(userRef);

      if (userSnap.exists()) {
        const prof = userSnap.data() as UserProfile;
        setProfile(prof);
        if (prof.restaurantId) {
          const restSnap = await getDoc(doc(db, 'restaurants', prof.restaurantId));
          if (restSnap.exists()) {
            setRestaurant(restSnap.data() as Restaurant);
          } else {
            setRestaurant(null);
          }
        }
      } else {
        // Check if user already owns a restaurant
        const ownedQ = query(
          collection(db, 'restaurants'),
          where('ownerId', '==', firebaseUser.uid),
          limit(1)
        );
        const ownedSnap = await getDocs(ownedQ);
        if (!ownedSnap.empty) {
          const rest = ownedSnap.docs[0].data() as Restaurant;
          setRestaurant(rest);
          const newProfile: UserProfile = {
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName || 'Restaurant Owner',
            role: 'owner',
            restaurantId: rest.id,
            isActive: true,
          };
          await setDoc(userRef, {
            ...newProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setProfile(newProfile);
        } else {
          setProfile(null);
          setRestaurant(null);
          // Check for pending staff invites matching this Google email
          const emailLower = (firebaseUser.email || '').trim().toLowerCase();
          if (emailLower) {
            try {
              const invQ = query(
                collection(db, 'staffInvites'),
                where('emailLower', '==', emailLower),
                limit(10)
              );
              const invSnap = await getDocs(invQ);
              const pending = invSnap.docs
                .map((d) => d.data() as StaffInvite)
                .filter((inv) => inv.status === 'pending');
              setPendingInvites(pending);
            } catch (invErr) {
              console.warn('Staff invite check skipped:', invErr);
            }
          }
        }
      }
    } catch (err) {
      console.error('Workspace load error:', err);
      setError(err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        await loadWorkspace(firebaseUser);
      } else {
        setProfile(null);
        setRestaurant(null);
        setPendingInvites([]);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [loadWorkspace]);

  // Keep non-owner staff member's permissions & active status synced live from /members/{uid}
  useEffect(() => {
    if (!user?.uid || !profile?.restaurantId || profile.role === 'owner') return;
    const memberRef = doc(db, 'restaurants', profile.restaurantId, 'members', user.uid);
    const unsub = onSnapshot(
      memberRef,
      (snap) => {
        if (!snap.exists()) return;
        const m = snap.data() as RestaurantMember;
        setProfile((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            role: m.role,
            isActive: m.isActive,
            displayName: m.fullName || prev.displayName,
            permissions: m.permissions ?? prev.permissions,
          };
        });
      },
      (err) => {
        console.warn('Live member sync paused:', err);
      }
    );
    return unsub;
  }, [user?.uid, profile?.restaurantId, profile?.role]);

  const permissions = useMemo(
    () => resolvePermissions(profile?.role, profile?.permissions),
    [profile?.role, profile?.permissions]
  );

  const hasPermission = useCallback(
    (key: PermissionKey) => {
      if (!profile?.role) return false;
      if (profile.role === 'owner') return true;
      return Boolean(permissions[key]);
    },
    [profile?.role, permissions]
  );

  const signInWithGoogle = async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setError(msg);
      throw err;
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    setProfile(null);
    setRestaurant(null);
    setPendingInvites([]);
  };

  const createInitialRestaurant = async (name: string) => {
    if (!user) throw new Error('Please sign in first.');
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Restaurant name is required.');
    const restId = generateId('rest');

    try {
      const restRef = doc(db, 'restaurants', restId);
      const restData: Restaurant = {
        id: restId,
        ownerId: user.uid,
        name: trimmed,
        ownerName: user.displayName || 'Owner',
        email: user.email || '',
        currencySymbol: '₹',
        gstRate: 5,
        serviceChargeRate: 0,
        paymentMethods: ['cash', 'upi', 'card'],
        onboardingCompleted: false,
      };
      await setDoc(restRef, {
        ...restData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      const memberRef = doc(db, 'restaurants', restId, 'members', user.uid);
      batch.set(memberRef, {
        uid: user.uid,
        restaurantId: restId,
        fullName: user.displayName || 'Owner',
        email: user.email || '',
        role: 'owner',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const userRef = doc(db, 'users', user.uid);
      batch.set(userRef, {
        uid: user.uid,
        displayName: user.displayName || 'Owner',
        role: 'owner',
        restaurantId: restId,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (user.email) {
        const piiRef = doc(db, 'users', user.uid, 'private', 'info');
        batch.set(piiRef, { email: user.email });
      }

      await batch.commit();
      setRestaurant(restData);
      setProfile({
        uid: user.uid,
        displayName: user.displayName || 'Owner',
        role: 'owner',
        restaurantId: restId,
        isActive: true,
      });
      setPendingInvites([]);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restId}`);
    }
  };

  const acceptStaffInvite = async (invite: StaffInvite) => {
    if (!user) throw new Error('Please sign in first.');
    setError(null);
    const emailLower = (user.email || '').trim().toLowerCase();
    if (!emailLower || emailLower !== invite.emailLower) {
      throw new Error(`Please sign in with ${invite.emailLower} to accept this invitation.`);
    }

    try {
      const batch = writeBatch(db);
      const inviteRef = doc(db, 'staffInvites', invite.id);
      batch.update(inviteRef, {
        status: 'accepted',
        acceptedByUid: user.uid,
        acceptedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const memberRef = doc(db, 'restaurants', invite.restaurantId, 'members', user.uid);
      const memberPayload: Record<string, unknown> = {
        uid: user.uid,
        restaurantId: invite.restaurantId,
        fullName: invite.fullName || user.displayName || 'Staff',
        email: emailLower,
        phone: invite.phone || '',
        role: invite.role,
        shiftStart: invite.shiftStart || '09:00',
        shiftEnd: invite.shiftEnd || '18:00',
        isActive: true,
        inviteId: invite.id,
        inviteCode: invite.inviteCode,
        inviteStatus: 'accepted',
        memberRecordId: invite.memberId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (invite.permissions) {
        memberPayload.permissions = invite.permissions;
      }
      batch.set(memberRef, memberPayload);

      const userRef = doc(db, 'users', user.uid);
      const userPayload: Record<string, unknown> = {
        uid: user.uid,
        displayName: invite.fullName || user.displayName || 'Staff',
        role: invite.role,
        restaurantId: invite.restaurantId,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (invite.permissions) {
        userPayload.permissions = invite.permissions;
      }
      batch.set(userRef, userPayload);

      const piiRef = doc(db, 'users', user.uid, 'private', 'info');
      batch.set(piiRef, { email: emailLower, ...(invite.phone ? { phone: invite.phone } : {}) });

      await batch.commit();

      setPendingInvites([]);
      await loadWorkspace(user);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `staffInvites/${invite.id}`);
    }
  };

  const refreshRestaurant = useCallback(async () => {
    if (!profile?.restaurantId) return;
    try {
      const snap = await getDoc(doc(db, 'restaurants', profile.restaurantId));
      if (snap.exists()) {
        setRestaurant(snap.data() as Restaurant);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `restaurants/${profile.restaurantId}`);
    }
  }, [profile?.restaurantId]);

  const writeAuditLog = useCallback(
    async (action: string, entityType: string, summary: string, entityId?: string) => {
      if (!user || !restaurant?.id) return;
      const logId = generateId('log');
      try {
        await setDoc(doc(db, 'restaurants', restaurant.id, 'auditLogs', logId), {
          id: logId,
          restaurantId: restaurant.id,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || 'Staff',
          action,
          entityType,
          ...(entityId ? { entityId } : {}),
          summary: summary.slice(0, 400),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Audit log write skipped:', err);
      }
    },
    [user, restaurant?.id, profile?.displayName]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        restaurant,
        role: profile?.role,
        permissions,
        pendingInvites,
        authReady,
        loadingData,
        error,
        isOnline,
        pendingOfflineCount,
        refreshOfflineCount,
        signInWithGoogle,
        signOut,
        createInitialRestaurant,
        acceptStaffInvite,
        hasPermission,
        refreshRestaurant,
        writeAuditLog,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
