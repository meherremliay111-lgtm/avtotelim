import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';
import type { ExamResultSummary } from './sim/types';

const url = import.meta.env.VITE_SUPABASE_URL || 'https://uclxdbevnvueqdohpbxv.supabase.co';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const supabase = key ? createClient(url, key) : null;
const STORAGE_KEY = 'avtotelim_az_results_v1';
function readGuest(): ExamResultSummary[] {
  try { const items = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); return Array.isArray(items) ? items : []; }
  catch { return []; }
}
type Stats = { users: number; results: number; passed: number; average_score: number };
export function useAccount() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [guest, setGuest] = useState(readGuest);
  const [cloud, setCloud] = useState<{ owner: string; results: ExamResultSummary[] } | null>(null);
  const [adminOwner, setAdminOwner] = useState<string | null>(null);
  const [stats, setStats] = useState<{owner: string; data: Stats} | null>(null);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const owner = session?.user.id;
  const ownerRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!supabase) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      ownerRef.current = next?.user.id;
      setSession(next);
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(guest)); } catch {}
  }, [guest]);
  const refresh = useCallback(async () => {
    if (!owner || !supabase) return;
    setSyncing(true);
    const {data, error: err} = await supabase.from('avto_exam_results').select('summary').eq('user_id', owner).order('created_at', {ascending: false});
    if (ownerRef.current !== owner) return;
    setSyncing(false);
    if (err) { setError('Nəticələr yüklənmədi. Yenidən cəhd edin.'); return; }
    setCloud({owner, results: (data || []).map(row => row.summary as ExamResultSummary)});
  }, [owner]);
  useEffect(() => {
    setError('');
    setSyncing(false);
    setCloud(null);
    setAdminOwner(null);
    setStats(null);
    if (!owner || !supabase) return;
    void refresh();
    const client = supabase;
    void client.rpc('avto_is_admin').then(({ data, error }) => {
      if (ownerRef.current === owner && !error && data === true) setAdminOwner(owner);
    });
  }, [owner, refresh]);
  const signIn = async () => {
    if (!supabase) { setError('Google girişi hələ konfiqurasiya edilməyib.'); return; }
    setError('');
    const {error: err} = await supabase.auth.signInWithOAuth({provider: 'google', options: {redirectTo: window.location.origin + '/', queryParams: {prompt: 'select_account'}}});
    if (err) setError('Google ilə giriş mümkün olmadı. Bir daha cəhd edin.');
  };
  const signOut = async () => {
    if (!supabase) return;
    const {error: err} = await supabase.auth.signOut({scope:'local'});
    if (err) setError('Hesabdan çıxmaq mümkün olmadı.');
  };
  const save = useCallback(async (summary: ExamResultSummary) => {
    if (!owner || !supabase) { setGuest(prev => [summary, ...prev]); return; }
    setError('');
    const {error: err} = await supabase.from('avto_exam_results').insert({user_id: owner, result_id: summary.id, summary});
    if (ownerRef.current !== owner) return;
    if (err && err.code !== '23505') { setError('Nəticə bazaya yazılmadı. İnternet bağlantısını yoxlayın.'); return; }
    await refresh();
  }, [owner, refresh]);
  const clear = async () => {
    if (!window.confirm('Bütün imtahan tarixçənizi silmək istəyirsiniz? Bu əməliyyat geri qaytarılmır.')) return;
    if (!owner || !supabase) { setGuest([]); return; }
    setError('');
    const {error: err} = await supabase.from('avto_exam_results').delete().eq('user_id', owner);
    if (ownerRef.current !== owner) return;
    if (err) setError('Tarixçə silinmədi. Yenidən cəhd edin.');
    else await refresh();
  };
  const loadStats = async () => {
    if (!owner || adminOwner !== owner || !supabase) return;
    const {data, error: err} = await supabase.rpc('avto_admin_stats');
    if (ownerRef.current !== owner) return;
    if (err) { setStats(null); setError('Admin statistikası yüklənmədi.'); }
    else setStats({owner, data: data as Stats});
  };
  return { session, loading, syncing, error, signIn, signOut, save, clear, refresh, loadStats, isAdmin: Boolean(owner && adminOwner === owner), stats: stats && stats.owner === owner ? stats.data : null, results: owner ? (cloud?.owner === owner ? cloud.results : []) : guest, configured: Boolean(supabase) };
}
