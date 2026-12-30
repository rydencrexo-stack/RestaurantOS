import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from '@/src/lib/firebase';
import { generateId } from '@/src/lib/utils';
import { getQueuedOfflineOrders } from '@/src/lib/offlineQueue';
import type { EmployeeRole, Restaurant, UserProfile } from '@/src/types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  restaurant: Restaurant | null;
  role: EmployeeRole | undefined;
  authReady: boolean;
  loadingData: boolean;
  error: string | null;
  isOnline: boolean;
  pendingOfflineCount: number;
  refreshOfflineCount: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  createInitialRestaurant: (name: string) => Promise<void>;
  refreshRestaurant: () => Promise<void>;
  writeAuditLog: (action: string, entityType: string, summary: string, entityId?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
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
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [loadWorkspace]);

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
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restId}`);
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
        authReady,
        loadingData,
        error,
        isOnline,
        pendingOfflineCount,
        refreshOfflineCount,
        signInWithGoogle,
        signOut,
        createInitialRestaurant,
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
