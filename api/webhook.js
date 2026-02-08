// /api/webhook.js — Stripe webhook for subscription events
import { getSupabaseAdmin } from './_lib/supabase.js';

export const config = { api: { bodyParser: false } };

async function buffer(readable) {
  const chunks = [];
  for await (const chunk of readable) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  try {
    const stripe = (await import('stripe')).default(process.env.STRIPE_SECRET_KEY);
    const buf = await buffer(req);
    const sig = req.headers['stripe-signature'];
    const event = stripe.webhooks.constructEvent(buf, sig, process.env.STRIPE_WEBHOOK_SECRET);

    const supabase = getSupabaseAdmin();
    if (!supabase) return res.status(500).json({ error: 'DB not configured' });

    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const sub = event.data.object;
        const userId = sub.metadata?.userId;
        if (!userId) break;
        const active = ['active', 'trialing'].includes(sub.status);
        await supabase.from('profiles').update({
          is_pro: active,
          stripe_customer_id: sub.customer,
          stripe_subscription_id: sub.id,
        }).eq('id', userId);
        console.log(`[Webhook] User ${userId} → is_pro: ${active}`);
        break;
      }
      case 'customer.subscription.deleted': {
        const sub = event.data.object;
        const userId = sub.metadata?.userId;
        if (!userId) break;
        await supabase.from('profiles').update({ is_pro: false }).eq('id', userId);
        console.log(`[Webhook] User ${userId} → cancelled`);
        break;
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook error:', err.message);
    return res.status(400).json({ error: err.message });
  }
}
