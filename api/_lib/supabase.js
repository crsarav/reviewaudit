import { createClient } from '@supabase/supabase-js';

export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error('Missing SUPABASE env vars'); return null; }
  try { return createClient(url, key); } catch (e) { console.error('Supabase init:', e.message); return null; }
}

export async function getUser(req) {
  try {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) return null;
    const token = auth.replace('Bearer ', '');
    const supabase = getSupabaseAdmin();
    if (!supabase) return null;
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) return null;
    return { id: user.id, email: user.email, token };
  } catch { return null; }
}

export async function getUserProfile(userId) {
  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) return null;
    const { data: profile } = await supabase.from('profiles').select('*').eq('id', userId).single();
    return profile;
  } catch { return null; }
}
