import { useCallback, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Tables } from '../types/database';
import { supabase } from './supabase';
import { friendlyError, unwrap } from './errors';

export type Theme = 'walnut' | 'parchment' | 'system';
export type Preferences = {
  theme: Theme;
  editorSize: number;
  editorLeading: number;
  dailyGoal: number;
  aiEnabled: boolean;
  plotView: 'board' | 'timeline' | 'outline';
  genres: string[];
};

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'walnut', editorSize: 18, editorLeading: 1.75, dailyGoal: 1000, aiEnabled: true, plotView: 'board', genres: [],
};

export type Profile = Tables<'profiles'>;
export const preferencesOf = (profile: Profile | null | undefined): Preferences => ({ ...DEFAULT_PREFERENCES, ...(profile?.preferences as Partial<Preferences> | undefined) });

export const TEXT_SIZE = { min: 16, max: 22 };

export function useProfile(userId: string | undefined) {
  return useQuery({
    queryKey: ['profile', userId],
    enabled: Boolean(userId),
    queryFn: async () => unwrap(await supabase.from('profiles').select('*').eq('id', userId!).maybeSingle()) as Profile | null,
  });
}

export function useUpdateProfile(userId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (change: { preferences?: Partial<Preferences>; display_name?: string; onboarded?: boolean }) => {
      const current = client.getQueryData<Profile | null>(['profile', userId]);
      return unwrap(await supabase.from('profiles').upsert({
        id: userId,
        ...(change.display_name !== undefined ? { display_name: change.display_name } : {}),
        ...(change.onboarded ? { onboarded_at: new Date().toISOString() } : {}),
        ...(change.preferences ? { preferences: { ...preferencesOf(current), ...change.preferences } } : {}),
      }).select('*').single());
    },
    onSuccess: (profile) => client.setQueryData(['profile', userId], profile),
    onError: (error) => toast.error(friendlyError(error).message),
  });
}

/** The manuscript text size: shown at once everywhere, saved after the reader settles on it. */
export function useTextSize(userId: string): [number, (size: number) => void] {
  const client = useQueryClient();
  const profile = useProfile(userId);
  const { mutate } = useUpdateProfile(userId);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<number | null>(null);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    mutate({ preferences: { editorSize: pending.current } });
    pending.current = null;
  }, [mutate]);
  useEffect(() => flush, [flush]);

  const set = useCallback((size: number) => {
    client.setQueryData<Profile | null>(['profile', userId], (current) => current && { ...current, preferences: { ...preferencesOf(current), editorSize: size } });
    pending.current = size;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }, [client, userId, flush]);

  return [preferencesOf(profile.data).editorSize, set];
}

/** Applies the theme to the document; the choice is mirrored locally to avoid a flash on reload. */
export function useTheme(theme: Theme | undefined) {
  useEffect(() => {
    const choice = theme ?? (localStorage.getItem('story-weavers.theme') as Theme | null) ?? 'walnut';
    if (theme) localStorage.setItem('story-weavers.theme', theme);
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const parchment = choice === 'parchment' || (choice === 'system' && media.matches);
      document.documentElement.dataset.theme = parchment ? 'parchment' : 'walnut';
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}
