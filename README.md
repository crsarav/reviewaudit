# ⚡ ReviewAudit — Google Review Scanner for Contractors

**Free audit tool → $19/mo Pro → $297/mo Talonica Full Service**

Turn cold calls into paying customers. Text them a free review audit link instead of booking a Zoom call.

## 🚀 Quick Setup (20 minutes)

### 1. Google Places API
You already have a Google Cloud project. Just enable the Places API:
1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Select your project → **APIs & Services → Library**
3. Search "Places API" → **Enable**
4. Go to **APIs & Services → Credentials → Create Credentials → API Key**
5. Copy the API key → add to Vercel as `GOOGLE_PLACES_API_KEY`
6. (Recommended) Restrict the key: **API restrictions → Places API only**

> 💡 Google gives $200/month free credit for Maps Platform = ~6,000 free scans/month

### 2. Stripe ($19/mo Product)
1. Go to [Stripe Dashboard](https://dashboard.stripe.com) → **Products → Add Product**
2. Name: `ReviewAudit Pro`
3. Price: `$19` / `month` / `recurring`
4. Copy the **Price ID** (`price_...`)
5. Go to **Developers → API Keys** → copy Secret Key
6. Go to **Developers → Webhooks → Add endpoint**
   - URL: `https://reviewaudit.talonica.com/api/webhook`
   - Events: `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Copy the signing secret

### 3. Supabase
Use your existing Supabase project OR create a new one:
1. Go to **SQL Editor** → paste `supabase-schema.sql` → Run
2. Go to **Authentication → URL Configuration**:
   - Site URL: `https://reviewaudit.talonica.com`
   - Redirect URLs: `https://reviewaudit.talonica.com`

### 4. Deploy to Vercel
1. Push code to GitHub
2. Connect repo in Vercel
3. Add ALL environment variables (NO quotes!):

```
GOOGLE_PLACES_API_KEY=AIza...
ANTHROPIC_API_KEY=sk-ant-api03-...
VITE_SUPABASE_URL=https://xxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbG...
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_ANON_KEY=eyJhbG...
SUPABASE_SERVICE_ROLE_KEY=eyJhbG...
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PRICE_ID=price_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_SITE_URL=https://reviewaudit.talonica.com
```

4. Deploy WITHOUT build cache
5. Set up custom domain: `reviewaudit.talonica.com`

### 5. Custom Domain
In Vercel → Settings → Domains → add `reviewaudit.talonica.com`
Then in your DNS (wherever talonica.com is hosted), add:
- CNAME: `reviews` → `cname.vercel-dns.com`

## 📞 Cold Call Script

> "Hey [name], I found your business on Google — you've got [X] reviews. I have a free tool that scans your reviews and writes AI responses for you. Can I text you the link? Takes 30 seconds to try."

## 💰 Revenue Funnel

```
Cold Call (1000/mo)
  → Text free link (300 click)
    → Free audit (150 scan)
      → $19/mo Pro (45 convert = $855/mo NEW)
        → $297/mo Talonica (15 upgrade = $4,455/mo NEW)
```

## Tech Stack
- **Frontend**: React + Vite
- **Backend**: Vercel Serverless Functions
- **Auth & DB**: Supabase
- **AI**: Claude 3.5 Haiku (Anthropic)
- **Reviews**: Google Places API
- **Payments**: Stripe
