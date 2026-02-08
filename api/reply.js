// /api/reply.js — Generate AI reply to a Google review
import { getUser, getUserProfile } from './_lib/supabase.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { reviewText, reviewRating, authorName, businessName } = req.body;
    if (!reviewText && !reviewRating) return res.status(400).json({ error: 'Missing review data' });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'AI not configured' });

    const isPositive = reviewRating >= 4;
    const isMedium = reviewRating === 3;

    const prompt = `You are a review response writer for a local contractor business${businessName ? ` called "${businessName}"` : ''}.

Write a professional, warm, and authentic reply to this Google review. Rules:
- Keep it 2-4 sentences max
- ${isPositive ? 'Thank them sincerely, mention their specific feedback if possible, invite them back or ask for referrals' : isMedium ? 'Thank them, acknowledge their feedback, mention you strive for 5-star service' : 'Apologize professionally, show you care, offer to make it right, invite them to contact you directly'}
- Sound human, not robotic. No exclamation overload.
- Don't start with "Dear" — use their first name or "Hi [name]"
- Never be defensive or argue

Customer: ${authorName || 'Customer'}
Rating: ${reviewRating}/5 stars
Review: "${reviewText || '(no text, just a ' + reviewRating + '-star rating)'}"

Write ONLY the reply — no intro, no explanation, no quotes:`;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-20241022',
        max_tokens: 300,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      console.error('Anthropic error:', response.status, err);
      return res.status(502).json({ error: 'AI service unavailable' });
    }

    const data = await response.json();
    const reply = data.content?.map(c => c.text || '').join('') || '';

    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Reply error:', err);
    return res.status(500).json({ error: 'Failed to generate reply' });
  }
}
