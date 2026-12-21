import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  getCurrentUser,
  login as firebaseLogin,
  logout as firebaseLogout,
  onAuthChange,
  register as firebaseRegister,
} from "@/firebase/auth";

export function useAuth() {
  const [user, setUser] = useState<User | null>(getCurrentUser);
  const [loading, setLoading] = useState(true);

  useEffect(
    () =>
      onAuthChange((currentUser) => {
        setUser(currentUser);
        setLoading(false);
      }),
    [],
  );

  const login = useCallback(
    (email: string, password: string) => firebaseLogin(email, password),
    [],
  );
  const register = useCallback(
    (name: string, email: string, password: string) =>
      firebaseRegister(name, email, password),
    [],
  );
  const logout = useCallback(() => firebaseLogout(), []);

  return { user, loading, login, register, logout };
}
