import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../../services/supabase';
import { forgetSubscription, removeSubscription } from '../../services/push';
import { endRecovery, startRecovery } from './recovery';
import { clearChapterSavers, flushAllChapters } from '../manuscript/chapterSavers';

type AuthState = {
  loading: boolean;
  session: Session | null;
  user: User | null;
  mfaRequired: boolean;
  /** The session ended without the user asking for it. */
  expired: boolean;
  signOut: (scope?: 'local' | 'global') => Promise<void>;
  refreshAssurance: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [expired, setExpired] = useState(false);
  const deliberate = useRef(false);
  const lastUser = useRef<string | null>(null);

  const refreshAssurance = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setMfaRequired(data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2');
  }, []);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (next) {
        setExpired(false);
        if (event === 'PASSWORD_RECOVERY') startRecovery(next.user.id);
        // A different account must never see the previous account's cache.
        if (lastUser.current && lastUser.current !== next.user.id) client.clear();
        lastUser.current = next.user.id;
        // Calling the SDK inside this callback can deadlock, so it is deferred.
        setTimeout(() => { void refreshAssurance().finally(() => setLoading(false)); }, 0);
      } else {
        if (event === 'SIGNED_OUT') {
          if (!deliberate.current && lastUser.current) setExpired(true);
          deliberate.current = false;
          lastUser.current = null;
          clearChapterSavers();
          client.clear();
          endRecovery();
          void forgetSubscription().catch(() => undefined);
        }
        setMfaRequired(false);
        setLoading(false);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [client, refreshAssurance]);

  const signOut = useCallback(async (scope: 'local' | 'global' = 'local') => {
    deliberate.current = true;
    // Send anything still waiting before the session goes; drafts remain if this fails.
    await flushAllChapters();
    // Removed while still signed in, so the next person on this browser gets no reminders.
    await removeSubscription().catch(() => undefined);
    const { error } = await supabase.auth.signOut({ scope });
    // If the server cannot be reached the local session is still removed.
    if (error) await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const value = useMemo(() => ({ loading, session, user: session?.user ?? null, mfaRequired, expired, signOut, refreshAssurance }),
    [loading, session, mfaRequired, expired, signOut, refreshAssurance]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth needs AuthProvider');
  return context;
}

/** For components rendered only behind the route guard. */
export function useUser(): User {
  const { user } = useAuth();
  if (!user) throw new Error('No signed-in user');
  return user;
}
