import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  getCurrentUser,
  login as firebaseLogin,
  logout as firebaseLogout,
  onAuthChange,
  register as firebaseRegister,
} from "@/firebase/auth";
import { setActiveUid } from "@/lib/active-user";
import { accountUid, getAccount, logoutAccount } from "@/lib/account";
import {
  currentGuestUser,
  isGuestEnabled,
  onGuestChange,
  setGuestEnabled,
} from "@/lib/guest";

export function useAuth() {
  const resolve = (firebaseUser: User | null): User | null => {
    const account = getAccount();
    const accountUser = account
      ? ({
          uid: accountUid(account),
          displayName: account.name,
          email: account.email,
          isAnonymous: false,
        } as unknown as User)
      : null;
    const resolved =
      firebaseUser ??
      accountUser ??
      (isGuestEnabled() ? currentGuestUser() : null);
    // El almacén local se separa por usuario antes de que nadie lo lea.
    if (resolved) setActiveUid(resolved.uid);
    return resolved;
  };
  const [user, setUser] = useState<User | null>(() => resolve(getCurrentUser()));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stopAuth = onAuthChange((currentUser) => {
      setUser(resolve(currentUser));
      setLoading(false);
    });
    const stopGuest = onGuestChange(() => setUser(resolve(getCurrentUser())));
    const onAccount = () => setUser(resolve(getCurrentUser()));
    window.addEventListener("nivu-account-change", onAccount);
    window.addEventListener("nivu-access-change", onAccount);
    return () => {
      stopAuth();
      stopGuest();
      window.removeEventListener("nivu-account-change", onAccount);
      window.removeEventListener("nivu-access-change", onAccount);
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
    logoutAccount();
    await firebaseLogout();
  }, []);
  const continueAsGuest = useCallback(() => setGuestEnabled(true), []);

  return { user, loading, login, register, logout, continueAsGuest };
}
