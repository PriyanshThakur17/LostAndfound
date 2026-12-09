import { useContext } from 'react';
import { AuthContext } from './authContextInstance';

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}

export default useAuth;
