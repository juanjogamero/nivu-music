import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { auth } from "./config";

export function login(email: string, password: string): Promise<User> {
  return signInWithEmailAndPassword(auth, email.trim(), password).then(
    ({ user }) => user,
  );
}

export async function register(
  name: string,
  email: string,
  password: string,
): Promise<User> {
  const { user } = await createUserWithEmailAndPassword(
    auth,
    email.trim(),
    password,
  );
  await updateProfile(user, { displayName: name.trim() });
  await sendEmailVerification(user);
  return user;
}

export function logout(): Promise<void> {
  return signOut(auth);
}

export function onAuthChange(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, callback);
}

export function getCurrentUser(): User | null {
  return auth.currentUser;
}
