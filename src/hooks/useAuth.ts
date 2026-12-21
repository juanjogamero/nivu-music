import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  getCurrentUser,
  login as firebaseLogin,
  logout as firebaseLogout,
  onAuthChange,
  register as firebaseRegister,
} from "@/firebase/auth";
import {
  GUEST_USER,
  isGuestEnabled,
  onGuestChange,
  setGuestEnabled,
} from "@/lib/guest";

export function useAuth() {
  const resolve = (firebaseUser: User | null): User | null =>
    firebaseUser ?? (isGuestEnabled() ? GUEST_USER : null);
  const [user, setUser] = useState<User | null>(() => resolve(getCurrentUser()));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stopAuth = onAuthChange((currentUser) => {
      setUser(resolve(currentUser));
      setLoading(false);
    });
    const stopGuest = onGuestChange(() => setUser(resolve(getCurrentUser())));
    return () => {
      stopAuth();
      stopGuest();
    };
  }, []);

  const login = useCallback(
    (email: string, password: string) => firebaseLogin(email, password),
    [],
  );
  const register = useCallback(
    (name: string, email: string, password: string) =>
      firebaseRegister(name, email, password),
    [],
  );
  const logout = useCallback(async () => {
    setGuestEnabled(false);
    await firebaseLogout();
  }, []);
  const continueAsGuest = useCallback(() => setGuestEnabled(true), []);

  return { user, loading, login, register, logout, continueAsGuest };
}
