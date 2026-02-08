// /api/me.js — Get current user profile
import { getUser, getUserProfile } from './_lib/supabase.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const user = await getUser(req);
    if (!user) return res.status(200).json({ user: null, isPro: false });

    const profile = await getUserProfile(user.id);
    return res.status(200).json({
      user: { id: user.id, email: user.email },
      isPro: profile?.is_pro || false,
    });
  } catch (err) {
    return res.status(200).json({ user: null, isPro: false });
  }
}
