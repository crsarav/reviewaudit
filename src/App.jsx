import React, { useState, useRef, useEffect } from 'react';

// ─── Config ───
const SITE_URL = 'https://reviewaudit.talonica.com';
const TALONICA_URL = 'https://talonica.com';
const FREE_REPLIES = 3;
const STRIPE_297_LINK = 'https://buy.stripe.com/6oU4gA5ALc9P5xq2fN0co00';

// ─── Supabase (lazy) ───
let supabase = null;
async function initSupabase() {
  if (supabase) return supabase;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const { createClient } = await import('@supabase/supabase-js');
    supabase = createClient(url, key);
    return supabase;
  } catch { return null; }
}

async function apiFetch(path, opts = {}) {
  const sb = await initSupabase();
  const sess = sb ? (await sb.auth.getSession()).data.session : null;
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  if (sess?.access_token) headers.Authorization = `Bearer ${sess.access_token}`;
  return fetch(path, { ...opts, headers });
}

// ─── App ───
export default function App() {
  const [view, setView] = useState('landing'); // landing | loading | results
  const [url, setUrl] = useState('');
  const [audit, setAudit] = useState(null);
  const [replies, setReplies] = useState({});
  const [replyLoading, setReplyLoading] = useState({});
  const [repliesUsed, setRepliesUsed] = useState(0);
  const [error, setError] = useState('');
  const [user, setUser] = useState(null);
  const [isPro, setIsPro] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState('signup');
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [copied, setCopied] = useState(null);
  const [loadingPhase, setLoadingPhase] = useState('');
  const resultRef = useRef(null);

  // Auth state listener
  useEffect(() => {
    (async () => {
      const sb = await initSupabase();
      if (!sb) return;
      const { data: { session } } = await sb.auth.getSession();
      if (session?.user) {
        setUser(session.user);
        fetchProfile();
      }
      sb.auth.onAuthStateChange((_e, sess) => {
        setUser(sess?.user || null);
        if (sess?.user) fetchProfile();
      });
    })();
  }, []);

  const fetchProfile = async () => {
    try {
      const res = await apiFetch('/api/me');
      const d = await res.json();
      if (d.isPro) setIsPro(true);
    } catch {}
  };

  // ─── Scan Reviews ───
  const handleScan = async () => {
    if (!url.trim()) { setError('Paste your Google Maps link above'); return; }
    setError('');
    setView('loading');

    const phases = ['Finding your business...', 'Pulling reviews...', 'Scanning local competitors...', 'Analyzing performance...', 'Generating your audit...'];
    for (let i = 0; i < phases.length; i++) {
      setLoadingPhase(phases[i]);
      await new Promise(r => setTimeout(r, 800 + Math.random() * 400));
    }

    try {
      const res = await apiFetch('/api/audit', {
        method: 'POST',
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Could not scan. Check the URL.'); setView('landing'); return; }
      setAudit(data);
      setView('results');
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    } catch (e) {
      setError('Scan failed. Please try again.');
      setView('landing');
    }
  };

  // ─── Generate AI Reply ───
  const handleReply = async (review, idx) => {
    if (!isPro && repliesUsed >= FREE_REPLIES) {
      setShowAuth(true);
      return;
    }
    setReplyLoading(p => ({ ...p, [idx]: true }));
    try {
      const res = await apiFetch('/api/reply', {
        method: 'POST',
        body: JSON.stringify({
          reviewText: review.text,
          reviewRating: review.rating,
          authorName: review.authorName,
          businessName: audit?.name || '',
        }),
      });
      const data = await res.json();
      if (data.reply) {
        setReplies(p => ({ ...p, [idx]: data.reply }));
        if (!isPro) setRepliesUsed(p => p + 1);
      }
    } catch {}
    setReplyLoading(p => ({ ...p, [idx]: false }));
  };

  const handleCopy = (text, idx) => {
    navigator.clipboard.writeText(text);
    setCopied(idx);
    setTimeout(() => setCopied(null), 2000);
  };

  // ─── Auth ───
  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    const sb = await initSupabase();
    if (!sb) { setAuthError('Auth not configured'); setAuthLoading(false); return; }

    try {
      const fn = authMode === 'signup' ? sb.auth.signUp : sb.auth.signInWithPassword;
      const { data, error } = await fn.call(sb.auth, { email: authEmail, password: authPass });
      if (error) { setAuthError(error.message); setAuthLoading(false); return; }
      if (data?.user) {
        setUser(data.user);
        setShowAuth(false);
        setAuthEmail('');
        setAuthPass('');
      }
    } catch (err) {
      setAuthError(err.message);
    }
    setAuthLoading(false);
  };

  const handleLogout = async () => {
    const sb = await initSupabase();
    if (sb) await sb.auth.signOut();
    setUser(null);
    setIsPro(false);
  };

  const handleGoogleAuth = async () => {
    setAuthError('');
    const sb = await initSupabase();
    if (!sb) { setAuthError('Auth not configured'); return; }
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) setAuthError(error.message);
    } catch (err) {
      setAuthError(err.message);
    }
  };

  const handleCheckout = async () => {
    try {
      const res = await apiFetch('/api/checkout', { method: 'POST' });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setError(data.error || 'Checkout failed');
    } catch { setError('Checkout failed'); }
  };

  // ─── Helpers ───
  const getGrade = () => {
    if (!audit) return { letter: '?', color: '#64748b' };
    const r = audit.rating || 0;
    const count = audit.totalReviews || 0;
    const unanswered = audit.reviews?.filter(rv => !rv.ownerResponse).length || 0;
    let score = 0;
    if (r >= 4.5) score += 40; else if (r >= 4.0) score += 30; else if (r >= 3.5) score += 20; else score += 10;
    if (count >= 50) score += 30; else if (count >= 20) score += 20; else if (count >= 10) score += 15; else score += 5;
    score += Math.max(0, 30 - unanswered * 6);
    if (score >= 85) return { letter: 'A', color: '#10b981' };
    if (score >= 70) return { letter: 'B', color: '#22d3ee' };
    if (score >= 55) return { letter: 'C', color: '#f59e0b' };
    if (score >= 40) return { letter: 'D', color: '#f97316' };
    return { letter: 'F', color: '#ef4444' };
  };

  const stars = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

  // ─── Render ───
  return (
    <div style={S.root}>
      <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet" />

      {/* Nav */}
      <nav style={S.nav}>
        <div style={S.navInner}>
          <div style={S.logo} onClick={() => { setView('landing'); setAudit(null); }}>
            <span style={S.logoIcon}>⚡</span>
            <span style={S.logoText}>ReviewAudit</span>
            <span style={S.logoBadge}>by Talonica</span>
          </div>
          <div style={S.navRight}>
            {user ? (
              <>
                {isPro && <span style={S.proBadge}>PRO</span>}
                <span style={S.userEmail}>{user.email?.split('@')[0]}</span>
                <button onClick={handleLogout} style={S.navBtn}>Log out</button>
              </>
            ) : (
              <button onClick={() => { setAuthMode('login'); setShowAuth(true); }} style={S.navBtn}>Log in</button>
            )}
          </div>
        </div>
      </nav>

      {/* ─── Landing ─── */}
      {view === 'landing' && (
        <div style={S.landing}>
          <div style={S.heroGlow} />
          <div style={S.hero}>
            <div style={S.heroBadge}>FREE TOOL — NO SIGNUP REQUIRED</div>
            <h1 style={S.heroTitle}>
              Scan Your Google Reviews<br />
              <span style={S.heroAccent}>In 30 Seconds</span>
            </h1>
            <p style={S.heroSub}>
              See how customers really see your business. Get AI-written review replies instantly.
            </p>

            <div style={S.scanBox}>
              <div style={S.scanLabel}>Paste your Google Maps link</div>
              <div style={S.scanRow}>
                <input
                  value={url}
                  onChange={e => { setUrl(e.target.value); setError(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleScan()}
                  placeholder="https://www.google.com/maps/place/your-business..."
                  style={S.scanInput}
                />
                <button onClick={handleScan} style={S.scanBtn}>
                  Scan Reviews 🔍
                </button>
              </div>
              <div style={S.scanHint}>
                💡 Go to Google Maps → Search your business → Copy the URL from your browser
              </div>
              {error && <div style={S.error}>{error}</div>}
            </div>
          </div>

          {/* How it works */}
          <div style={S.steps}>
            <h2 style={S.stepsTitle}>How It Works</h2>
            <div style={S.stepsGrid}>
              {[
                { num: '1', icon: '📋', title: 'Paste Your Link', desc: 'Copy your Google Maps business URL and paste it above' },
                { num: '2', icon: '📊', title: 'Get Your Audit', desc: 'We scan your reviews, rating, and response rate in seconds' },
                { num: '3', icon: '🤖', title: 'AI Replies', desc: 'Get professional AI-written responses to every review' },
              ].map((s, i) => (
                <div key={i} style={{ ...S.stepCard, animationDelay: `${i * 0.15}s` }}>
                  <div style={S.stepNum}>{s.icon}</div>
                  <h3 style={S.stepTitle}>{s.title}</h3>
                  <p style={S.stepDesc}>{s.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Why Reviews Matter */}
          <div style={S.whySection}>
            <h2 style={S.stepsTitle}>Why This Matters For Your Business</h2>
            <div style={S.statsGrid}>
              {[
                { stat: '93%', label: 'of customers read reviews before hiring a contractor' },
                { stat: '4.2×', label: 'more likely to be hired with owner responses on reviews' },
                { stat: '12%', label: 'higher revenue per star increase on Google' },
                { stat: '45%', label: 'of consumers say a business reply makes them more likely to visit' },
              ].map((s, i) => (
                <div key={i} style={S.statCard}>
                  <div style={S.statNum}>{s.stat}</div>
                  <div style={S.statLabel}>{s.label}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Pricing */}
          <div id="pricing" style={S.pricingSection}>
            <h2 style={S.stepsTitle}>Simple Pricing</h2>
            <div style={S.pricingGrid}>
              <div style={S.priceCard}>
                <div style={S.priceHeader}>Free</div>
                <div style={S.priceAmount}><span style={S.priceBig}>$0</span></div>
                <ul style={S.priceFeatures}>
                  <li style={S.priceFeat}>✅ Instant review audit</li>
                  <li style={S.priceFeat}>✅ 3 AI-written replies per scan</li>
                  <li style={S.priceFeat}>✅ Review score & grade</li>
                  <li style={S.priceFeat}>❌ Unlimited AI replies</li>
                  <li style={S.priceFeat}>❌ Review request SMS links</li>
                  <li style={S.priceFeat}>❌ Monthly audit reports</li>
                </ul>
                <button onClick={() => document.querySelector('input')?.focus()} style={S.priceBtn}>Scan Now — Free</button>
              </div>
              <div style={{ ...S.priceCard, ...S.priceCardPro }}>
                <div style={S.pricePopular}>MOST POPULAR</div>
                <div style={S.priceHeader}>Pro</div>
                <div style={S.priceAmount}><span style={S.priceBig}>$19</span><span style={S.priceSmall}>/mo</span></div>
                <ul style={S.priceFeatures}>
                  <li style={S.priceFeat}>✅ Everything in Free</li>
                  <li style={S.priceFeat}>✅ Unlimited AI replies</li>
                  <li style={S.priceFeat}>✅ Review request SMS link</li>
                  <li style={S.priceFeat}>✅ Copy-paste reply templates</li>
                  <li style={S.priceFeat}>✅ Monthly review reports</li>
                  <li style={S.priceFeat}>✅ Priority support</li>
                </ul>
                <button onClick={() => user ? handleCheckout() : (setAuthMode('signup'), setShowAuth(true))} style={S.priceBtnPro}>Start Pro — $19/mo</button>
              </div>
              <div style={S.priceCard}>
                <div style={S.priceHeader}>Full Service</div>
                <div style={S.priceAmount}><span style={S.priceBig}>$297</span><span style={S.priceSmall}>/mo</span></div>
                <ul style={S.priceFeatures}>
                  <li style={S.priceFeat}>✅ Everything in Pro</li>
                  <li style={S.priceFeat}>✅ Professional website</li>
                  <li style={S.priceFeat}>✅ Automated review collection</li>
                  <li style={S.priceFeat}>✅ AI missed-call texts</li>
                  <li style={S.priceFeat}>✅ Referral automation</li>
                  <li style={S.priceFeat}>✅ Done-for-you setup</li>
                </ul>
                <a href={STRIPE_297_LINK} target="_blank" rel="noopener" style={{ ...S.priceBtn, ...S.priceBtnFull, textDecoration: 'none', display: 'block', textAlign: 'center' }}>
                  Go Full Service →
                </a>
              </div>
            </div>
          </div>

          {/* Footer */}
          <footer style={S.footer}>
            <p>ReviewAudit by <a href={TALONICA_URL} style={S.footLink}>Talonica</a> — Website Design & Marketing Systems For Contractors</p>
          </footer>
        </div>
      )}

      {/* ─── Loading ─── */}
      {view === 'loading' && (
        <div style={S.loadingWrap}>
          <div style={S.loadingBox}>
            <div style={S.spinner} />
            <div style={S.loadingPhase}>{loadingPhase}</div>
            <div style={S.loadingBar}>
              <div style={S.loadingFill} />
            </div>
          </div>
        </div>
      )}

      {/* ─── Results ─── */}
      {view === 'results' && audit && (
        <div ref={resultRef} style={S.results}>
          {/* Business Header */}
          <div style={S.bizHeader}>
            <div style={S.bizInfo}>
              <h2 style={S.bizName}>{audit.name}</h2>
              <p style={S.bizAddr}>{audit.address}</p>
              <div style={S.bizRatingRow}>
                <span style={S.bizStars}>{stars(audit.rating)}</span>
                <span style={S.bizRatingNum}>{audit.rating?.toFixed(1)}</span>
                <span style={S.bizCount}>({audit.totalReviews} reviews)</span>
              </div>
            </div>
            <div style={S.gradeWrap}>
              <div style={{ ...S.gradeCircle, borderColor: getGrade().color }}>
                <span style={{ ...S.gradeLetter, color: getGrade().color }}>{getGrade().letter}</span>
              </div>
              <div style={S.gradeLabel}>Review Score</div>
            </div>
          </div>

          {/* Metrics */}
          <div style={S.metricsGrid}>
            {(() => {
              // Calculate review recency
              const sortedReviews = [...(audit.reviews || [])].sort((a, b) => (b.time || 0) - (a.time || 0));
              const newestReview = sortedReviews[0];
              const newestTime = newestReview?.time ? new Date(newestReview.time * 1000) : null;
              const daysSinceLastReview = newestTime ? Math.floor((Date.now() - newestTime.getTime()) / (1000 * 60 * 60 * 24)) : null;

              const getRecencyLabel = (days) => {
                if (days === null) return 'Unknown';
                if (days <= 7) return `${days}d ago`;
                if (days <= 30) return `${Math.floor(days / 7)}w ago`;
                if (days <= 365) return `${Math.floor(days / 30)}mo ago`;
                return `${Math.floor(days / 365)}yr+ ago`;
              };
              const getRecencyColor = (days) => {
                if (days === null) return '#64748b';
                if (days <= 14) return '#10b981';
                if (days <= 60) return '#f59e0b';
                return '#ef4444';
              };
              const getRecencyNote = (days) => {
                if (days === null) return 'Could not determine';
                if (days <= 14) return 'Fresh reviews — great!';
                if (days <= 60) return 'Getting stale — customers notice';
                if (days <= 180) return '⚠️ Review flow has dried up';
                return '🚨 Severely outdated — hurting your ranking';
              };

              // Estimate review velocity (reviews per month based on available data)
              const oldestReview = sortedReviews[sortedReviews.length - 1];
              const oldestTime = oldestReview?.time ? new Date(oldestReview.time * 1000) : null;
              const monthSpan = (newestTime && oldestTime) ? Math.max(1, Math.floor((newestTime - oldestTime) / (1000 * 60 * 60 * 24 * 30))) : 1;
              const velocity = sortedReviews.length > 1 ? (sortedReviews.length / monthSpan).toFixed(1) : '?';

              return [
                {
                  label: 'Overall Rating',
                  value: audit.rating?.toFixed(1) || 'N/A',
                  icon: '⭐',
                  color: audit.rating >= 4.5 ? '#10b981' : audit.rating >= 4.0 ? '#f59e0b' : '#ef4444',
                  note: audit.rating >= 4.5 ? 'Excellent' : audit.rating >= 4.0 ? 'Good — room to grow' : 'Needs attention'
                },
                {
                  label: 'Total Reviews',
                  value: audit.totalReviews || 0,
                  icon: '💬',
                  color: audit.totalReviews >= 50 ? '#10b981' : audit.totalReviews >= 20 ? '#f59e0b' : '#ef4444',
                  note: audit.totalReviews >= 50 ? 'Strong social proof' : 'Need more reviews'
                },
                {
                  label: 'Last Review',
                  value: getRecencyLabel(daysSinceLastReview),
                  icon: '🕐',
                  color: getRecencyColor(daysSinceLastReview),
                  note: getRecencyNote(daysSinceLastReview)
                },
                {
                  label: 'Review Velocity',
                  value: velocity + '/mo',
                  icon: '📊',
                  color: velocity === '?' ? '#64748b' : velocity >= 4 ? '#10b981' : velocity >= 2 ? '#f59e0b' : '#ef4444',
                  note: velocity >= 4 ? 'Healthy flow of new reviews' : velocity >= 2 ? 'Below average for your area' : 'Top competitors get 6-10/mo'
                },
                {
                  label: 'Unanswered',
                  value: audit.reviews?.filter(r => !r.ownerResponse).length || 0,
                  icon: '😶',
                  color: (audit.reviews?.filter(r => !r.ownerResponse).length || 0) <= 1 ? '#10b981' : '#ef4444',
                  note: 'Reviews without owner reply'
                },
                {
                  label: 'Response Rate',
                  value: audit.reviews?.length
                    ? Math.round((audit.reviews.filter(r => r.ownerResponse).length / audit.reviews.length) * 100) + '%'
                    : 'N/A',
                  icon: '📈',
                  color: (audit.reviews?.filter(r => r.ownerResponse).length / (audit.reviews?.length || 1)) >= 0.8 ? '#10b981' : '#f59e0b',
                  note: 'Of recent reviews replied to'
                },
              ];
            })().map((m, i) => (
              <div key={i} style={S.metricCard}>
                <div style={S.metricIcon}>{m.icon}</div>
                <div style={{ ...S.metricValue, color: m.color }}>{m.value}</div>
                <div style={S.metricLabel}>{m.label}</div>
                <div style={S.metricNote}>{m.note}</div>
              </div>
            ))}
          </div>

          {/* ─── Review Health Benchmark ─── */}
          {(() => {
            const sortedReviews = [...(audit.reviews || [])].sort((a, b) => (b.time || 0) - (a.time || 0));
            const newestTime = sortedReviews[0]?.time ? new Date(sortedReviews[0].time * 1000) : null;
            const daysSince = newestTime ? Math.floor((Date.now() - newestTime.getTime()) / (1000 * 60 * 60 * 24)) : 999;
            const unanswered = audit.reviews?.filter(r => !r.ownerResponse).length || 0;
            const oldestTime = sortedReviews[sortedReviews.length - 1]?.time ? new Date(sortedReviews[sortedReviews.length - 1].time * 1000) : null;
            const monthSpan = (newestTime && oldestTime) ? Math.max(1, Math.floor((newestTime - oldestTime) / (1000 * 60 * 60 * 24 * 30))) : 1;
            const velocity = sortedReviews.length > 1 ? sortedReviews.length / monthSpan : 0;

            const issues = [];
            if (daysSince > 60) issues.push({ icon: '🚨', text: `Your last review was ${daysSince > 365 ? Math.floor(daysSince/365) + '+ years' : Math.floor(daysSince/30) + ' months'} ago. Customers trust businesses with recent reviews.`, severity: 'high' });
            else if (daysSince > 14) issues.push({ icon: '⚠️', text: `Your last review was ${Math.floor(daysSince/7)} weeks ago. Fresh reviews boost your Google ranking.`, severity: 'medium' });
            if (velocity < 2) issues.push({ icon: '📉', text: `You're getting ~${velocity.toFixed(1)} reviews/month. Top contractors in your area get 6-10/month with automated requests.`, severity: 'high' });
            if (unanswered > 2) issues.push({ icon: '😶', text: `${unanswered} reviews are unanswered. Google rewards businesses that respond to every review.`, severity: 'medium' });
            if ((audit.rating || 0) < 4.5 && (audit.totalReviews || 0) < 50) issues.push({ icon: '💡', text: `With automated review requests, most contractors jump from ${audit.rating?.toFixed(1)} to 4.7+ within 90 days.`, severity: 'info' });

            if (issues.length === 0) return null;

            return (
              <div style={S.benchmarkBox}>
                <h3 style={S.benchmarkTitle}>📋 Review Health Diagnosis</h3>
                <div style={S.benchmarkSubtitle}>Here's what's costing you customers and Google ranking:</div>
                <div style={S.issuesList}>
                  {issues.map((issue, i) => (
                    <div key={i} style={{
                      ...S.issueRow,
                      borderLeftColor: issue.severity === 'high' ? '#ef4444' : issue.severity === 'medium' ? '#f59e0b' : '#22d3ee',
                    }}>
                      <span style={S.issueIcon}>{issue.icon}</span>
                      <span style={S.issueText}>{issue.text}</span>
                    </div>
                  ))}
                </div>

                <div style={S.benchmarkCompare}>
                  <div style={S.compareTitle}>Your Business vs. Best Practices</div>
                  <div style={S.compareGrid}>
                    {(() => {
                      const compAvg = audit.competitorAvg;
                      const bestLabel = compAvg ? `${compAvg.avgRating} avg` : '6-10/mo';
                      return [
                        { label: 'Review velocity', yours: `${velocity.toFixed(1)}/mo`, best: 'Top get 6-10/mo', gap: velocity < 4 },
                        { label: 'Last review', yours: daysSince <= 7 ? 'This week' : daysSince <= 30 ? `${Math.floor(daysSince/7)}w ago` : daysSince <= 365 ? `${Math.floor(daysSince/30)}mo ago` : `${Math.floor(daysSince/365)}yr+ ago`, best: 'Every week', gap: daysSince > 14 },
                        { label: 'Rating', yours: (audit.rating || 0).toFixed(1), best: compAvg ? `${compAvg.avgRating} (comp avg)` : '4.5+', gap: compAvg ? audit.rating < compAvg.avgRating : audit.rating < 4.5 },
                        { label: 'Review count', yours: String(audit.totalReviews || 0), best: compAvg ? `${compAvg.avgReviews} (comp avg)` : '50+', gap: compAvg ? audit.totalReviews < compAvg.avgReviews : audit.totalReviews < 50 },
                        { label: 'Response rate', yours: audit.reviews?.length ? Math.round((audit.reviews.filter(r => r.ownerResponse).length / audit.reviews.length) * 100) + '%' : '0%', best: '100%', gap: (audit.reviews?.filter(r => r.ownerResponse).length / (audit.reviews?.length || 1)) < 0.9 },
                      ];
                    })().map((row, i) => (
                      <div key={i} style={S.compareRow}>
                        <div style={S.compareLabel}>{row.label}</div>
                        <div style={{ ...S.compareYours, color: row.gap ? '#ef4444' : '#10b981' }}>{row.yours}</div>
                        <div style={S.compareArrow}>{row.gap ? '→' : '✓'}</div>
                        <div style={S.compareBest}>{row.best}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={S.benchmarkCTA}>
                  <div style={S.benchmarkCTAIcon}>💬</div>
                  <div>
                    <div style={S.benchmarkCTATitle}>The fix: Automated Review Requests</div>
                    <div style={S.benchmarkCTADesc}>
                      After every job, your customer automatically gets a text asking for a Google review.
                      No manual work. Most contractors see 5-10 new reviews/month within 30 days.
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center', marginTop: 20 }}>
                  <button onClick={() => user ? handleCheckout() : (setAuthMode('signup'), setShowAuth(true))} style={S.benchmarkBtn}>
                    Start Pro — $19/mo
                  </button>
                  <a href={STRIPE_297_LINK} target="_blank" rel="noopener" style={S.benchmarkBtnFull}>
                    Done-For-You — $297/mo →
                  </a>
                </div>
              </div>
            );
          })()}

          {/* ─── Competitor Comparison ─── */}
          {audit.competitors?.length > 0 && (
            <div style={S.competitorSection}>
              <h3 style={S.competitorTitle}>🏆 How You Stack Up vs. Local Competitors</h3>
              <p style={S.competitorSubtitle}>Top-rated {audit.competitorTrade || 'businesses'} in your area</p>

              <div style={S.competitorTable}>
                {/* Header */}
                <div style={S.compRow}>
                  <div style={{ ...S.compCell, ...S.compHeaderCell }}>Business</div>
                  <div style={{ ...S.compCell, ...S.compHeaderCell, textAlign: 'center' }}>Rating</div>
                  <div style={{ ...S.compCell, ...S.compHeaderCell, textAlign: 'center' }}>Reviews</div>
                  <div style={{ ...S.compCell, ...S.compHeaderCell, textAlign: 'center' }}>Status</div>
                </div>

                {/* Your business */}
                <div style={{ ...S.compRow, ...S.compRowYou }}>
                  <div style={S.compCell}>
                    <div style={S.compBizName}>👉 {audit.name}</div>
                    <div style={S.compBizAddr}>You</div>
                  </div>
                  <div style={{ ...S.compCell, textAlign: 'center' }}>
                    <span style={{
                      ...S.compRating,
                      color: audit.competitorAvg && audit.rating < audit.competitorAvg.avgRating ? '#ef4444' : '#10b981'
                    }}>
                      {audit.rating?.toFixed(1)} ⭐
                    </span>
                  </div>
                  <div style={{ ...S.compCell, textAlign: 'center' }}>
                    <span style={{
                      ...S.compReviews,
                      color: audit.competitorAvg && audit.totalReviews < audit.competitorAvg.avgReviews ? '#ef4444' : '#10b981'
                    }}>
                      {audit.totalReviews}
                    </span>
                  </div>
                  <div style={{ ...S.compCell, textAlign: 'center' }}>
                    {audit.competitorAvg && (audit.rating < audit.competitorAvg.avgRating || audit.totalReviews < audit.competitorAvg.avgReviews)
                      ? <span style={S.compStatusBad}>⚠️ Behind</span>
                      : <span style={S.compStatusGood}>✅ Leading</span>
                    }
                  </div>
                </div>

                {/* Competitors */}
                {audit.competitors.map((comp, i) => (
                  <div key={i} style={S.compRow}>
                    <div style={S.compCell}>
                      <div style={S.compBizName}>{i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'} {comp.name}</div>
                      <div style={S.compBizAddr}>{comp.address?.split(',').slice(0, 2).join(',')}</div>
                    </div>
                    <div style={{ ...S.compCell, textAlign: 'center' }}>
                      <span style={{ ...S.compRating, color: comp.rating > audit.rating ? '#10b981' : '#94a3b8' }}>
                        {comp.rating?.toFixed(1)} ⭐
                      </span>
                    </div>
                    <div style={{ ...S.compCell, textAlign: 'center' }}>
                      <span style={{ ...S.compReviews, color: comp.totalReviews > audit.totalReviews ? '#10b981' : '#94a3b8' }}>
                        {comp.totalReviews}
                      </span>
                    </div>
                    <div style={{ ...S.compCell, textAlign: 'center' }}>
                      {comp.rating > audit.rating
                        ? <span style={S.compStatusGood}>Beating you</span>
                        : <span style={{ color: '#64748b', fontSize: 12 }}>Below you</span>
                      }
                    </div>
                  </div>
                ))}

                {/* Average row */}
                {audit.competitorAvg && (
                  <div style={{ ...S.compRow, ...S.compRowAvg }}>
                    <div style={S.compCell}>
                      <div style={{ ...S.compBizName, color: '#94a3b8' }}>📊 Competitor Average</div>
                    </div>
                    <div style={{ ...S.compCell, textAlign: 'center' }}>
                      <span style={{ ...S.compRating, color: '#f59e0b' }}>{audit.competitorAvg.avgRating} ⭐</span>
                    </div>
                    <div style={{ ...S.compCell, textAlign: 'center' }}>
                      <span style={{ ...S.compReviews, color: '#f59e0b' }}>{audit.competitorAvg.avgReviews}</span>
                    </div>
                    <div style={{ ...S.compCell, textAlign: 'center' }}>
                      <span style={{ color: '#64748b', fontSize: 12 }}>Benchmark</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Gap analysis callout */}
              {audit.competitorAvg && (audit.rating < audit.competitorAvg.avgRating || audit.totalReviews < audit.competitorAvg.avgReviews) && (
                <div style={S.gapCallout}>
                  <div style={S.gapIcon}>🚨</div>
                  <div>
                    <div style={S.gapTitle}>You're losing customers to these competitors</div>
                    <div style={S.gapText}>
                      {audit.rating < audit.competitorAvg.avgRating && (
                        <>Your rating is <strong style={{ color: '#ef4444' }}>{(audit.competitorAvg.avgRating - audit.rating).toFixed(1)} stars below</strong> the local average. </>
                      )}
                      {audit.totalReviews < audit.competitorAvg.avgReviews && (
                        <>You have <strong style={{ color: '#ef4444' }}>{audit.competitorAvg.avgReviews - audit.totalReviews} fewer reviews</strong> than the average competitor. </>
                      )}
                      When customers search Google, they pick the {audit.competitorTrade || 'business'} with more reviews and higher ratings.
                      {audit.competitorAvg.best && (
                        <> <strong>{audit.competitorAvg.best.name}</strong> has {audit.competitorAvg.best.totalReviews} reviews at {audit.competitorAvg.best.rating} stars — and they're getting the calls you should be getting.</>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Reviews + AI Replies */}
          <div style={S.reviewsSection}>
            <h3 style={S.reviewsTitle}>
              Recent Reviews
              {!isPro && <span style={S.freeTag}>{FREE_REPLIES - repliesUsed} free AI replies left</span>}
            </h3>

            {audit.reviews?.map((rv, idx) => (
              <div key={idx} style={S.reviewCard}>
                <div style={S.reviewHeader}>
                  <div style={S.reviewAuthor}>
                    <div style={S.reviewAvatar}>{rv.authorName?.charAt(0) || '?'}</div>
                    <div>
                      <div style={S.reviewName}>{rv.authorName}</div>
                      <div style={S.reviewTime}>{rv.relativeTime}</div>
                    </div>
                  </div>
                  <div style={{ ...S.reviewStars, color: rv.rating >= 4 ? '#f59e0b' : rv.rating >= 3 ? '#fb923c' : '#ef4444' }}>
                    {stars(rv.rating)}
                  </div>
                </div>
                <p style={S.reviewText}>{rv.text || <em style={{ color: '#64748b' }}>No review text</em>}</p>

                {rv.ownerResponse ? (
                  <div style={S.ownerReply}>
                    <div style={S.ownerReplyLabel}>✅ Your existing reply:</div>
                    <p style={S.ownerReplyText}>{rv.ownerResponse}</p>
                  </div>
                ) : replies[idx] ? (
                  <div style={S.aiReply}>
                    <div style={S.aiReplyLabel}>🤖 AI-Generated Reply:</div>
                    <p style={S.aiReplyText}>{replies[idx]}</p>
                    <button
                      onClick={() => handleCopy(replies[idx], idx)}
                      style={S.copyBtn}
                    >
                      {copied === idx ? '✅ Copied!' : '📋 Copy Reply'}
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => handleReply(rv, idx)}
                    disabled={replyLoading[idx]}
                    style={{
                      ...S.genReplyBtn,
                      ...(!isPro && repliesUsed >= FREE_REPLIES ? S.genReplyLocked : {}),
                      opacity: replyLoading[idx] ? 0.6 : 1,
                    }}
                  >
                    {replyLoading[idx] ? 'Writing...' :
                      !isPro && repliesUsed >= FREE_REPLIES ? '🔒 Unlock Pro for unlimited replies' :
                      '🤖 Generate AI Reply'}
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Upsell CTAs */}
          {!isPro && (
            <div style={S.upsellBox}>
              <h3 style={S.upsellTitle}>⚡ Upgrade to Pro — $19/mo</h3>
              <p style={S.upsellDesc}>Unlimited AI replies • Review request links for customers • Monthly audit reports</p>
              <button onClick={() => user ? handleCheckout() : (setAuthMode('signup'), setShowAuth(true))} style={S.upsellBtn}>
                Start Pro — $19/mo
              </button>
            </div>
          )}

          <div style={S.fullServiceBox}>
            <h3 style={S.fullServiceTitle}>🏗️ Want Us To Handle Everything?</h3>
            <p style={S.fullServiceDesc}>
              Website + Automated Google Reviews + AI Missed-Call Texts + Referral System — all done for you.
            </p>
            <a href={STRIPE_297_LINK} target="_blank" rel="noopener" style={S.fullServiceBtn}>
              Go Full Service — $297/mo →
            </a>
            <p style={S.fullServiceNote}>
              Or <a href={`${TALONICA_URL}`} style={S.footLink}>learn more about Talonica</a>
            </p>
          </div>

          {/* Scan another */}
          <div style={S.scanAnother}>
            <button onClick={() => { setView('landing'); setAudit(null); setReplies({}); setRepliesUsed(0); }} style={S.scanAnotherBtn}>
              ← Scan Another Business
            </button>
          </div>
        </div>
      )}

      {/* ─── Auth Modal ─── */}
      {showAuth && (
        <div style={S.overlay} onClick={() => setShowAuth(false)}>
          <div style={S.modal} onClick={e => e.stopPropagation()}>
            <button onClick={() => setShowAuth(false)} style={S.modalClose}>✕</button>
            <h2 style={S.modalTitle}>{authMode === 'signup' ? 'Create Account' : 'Log In'}</h2>
            <p style={S.modalSub}>
              {authMode === 'signup' ? 'Sign up to unlock Pro features' : 'Welcome back'}
            </p>

            <button onClick={handleGoogleAuth} style={S.googleBtn}>
              <svg width="18" height="18" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
              </svg>
              Continue with Google
            </button>

            <div style={S.authDivider}>
              <div style={S.authDividerLine} />
              <span style={S.authDividerText}>or</span>
              <div style={S.authDividerLine} />
            </div>

            <form onSubmit={handleAuth} style={S.authForm}>
              <input type="email" placeholder="Email" value={authEmail}
                onChange={e => setAuthEmail(e.target.value)} style={S.authInput} required />
              <input type="password" placeholder="Password (6+ chars)" value={authPass}
                onChange={e => setAuthPass(e.target.value)} style={S.authInput} required minLength={6} />
              {authError && <div style={S.authErr}>{authError}</div>}
              <button type="submit" disabled={authLoading} style={S.authSubmit}>
                {authLoading ? 'Please wait...' : authMode === 'signup' ? 'Create Account' : 'Log In'}
              </button>
            </form>
            <p style={S.authSwitch}>
              {authMode === 'signup' ? 'Already have an account? ' : "Don't have an account? "}
              <span style={S.authLink} onClick={() => setAuthMode(authMode === 'signup' ? 'login' : 'signup')}>
                {authMode === 'signup' ? 'Log in' : 'Sign up'}
              </span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Styles ───
const S = {
  root: { minHeight: '100vh', background: '#0c1220', fontFamily: "'Manrope', sans-serif", color: '#e2e8f0' },

  // Nav
  nav: { position: 'sticky', top: 0, zIndex: 100, background: 'rgba(12,18,32,0.85)', backdropFilter: 'blur(20px)', borderBottom: '1px solid rgba(255,255,255,0.06)' },
  navInner: { maxWidth: 1100, margin: '0 auto', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  logo: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' },
  logoIcon: { fontSize: 22 },
  logoText: { fontFamily: "'Outfit', sans-serif", fontWeight: 800, fontSize: 20, color: '#f59e0b' },
  logoBadge: { fontSize: 11, color: '#64748b', fontWeight: 500, marginLeft: 4 },
  navRight: { display: 'flex', alignItems: 'center', gap: 12 },
  navBtn: { background: 'rgba(255,255,255,0.08)', border: 'none', color: '#e2e8f0', padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600 },
  proBadge: { background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: '#0c1220', padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 800, letterSpacing: 1 },
  userEmail: { fontSize: 13, color: '#94a3b8' },

  // Landing
  landing: { position: 'relative', overflow: 'hidden' },
  heroGlow: { position: 'absolute', top: -200, left: '50%', transform: 'translateX(-50%)', width: 800, height: 600, background: 'radial-gradient(ellipse, rgba(245,158,11,0.08) 0%, transparent 70%)', pointerEvents: 'none' },
  hero: { maxWidth: 700, margin: '0 auto', padding: '100px 24px 60px', textAlign: 'center', position: 'relative' },
  heroBadge: { display: 'inline-block', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.25)', color: '#f59e0b', padding: '6px 18px', borderRadius: 50, fontSize: 12, fontWeight: 700, letterSpacing: 1.5, marginBottom: 28 },
  heroTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 'clamp(32px, 5.5vw, 56px)', fontWeight: 900, lineHeight: 1.1, letterSpacing: -1.5, color: '#f8fafc', marginBottom: 20 },
  heroAccent: { background: 'linear-gradient(135deg, #f59e0b, #fbbf24)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' },
  heroSub: { fontSize: 18, color: '#94a3b8', lineHeight: 1.6, maxWidth: 500, margin: '0 auto 40px' },

  // Scan box
  scanBox: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 16, padding: 28, textAlign: 'left' },
  scanLabel: { fontSize: 13, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 },
  scanRow: { display: 'flex', gap: 10 },
  scanInput: { flex: 1, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '14px 16px', color: '#f8fafc', fontSize: 15, fontFamily: "'Manrope', sans-serif", outline: 'none' },
  scanBtn: { background: 'linear-gradient(135deg, #f59e0b, #d97706)', border: 'none', color: '#0c1220', padding: '14px 28px', borderRadius: 10, fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", whiteSpace: 'nowrap', letterSpacing: -0.3 },
  scanHint: { fontSize: 13, color: '#64748b', marginTop: 12 },
  error: { background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', padding: '10px 16px', borderRadius: 8, marginTop: 12, fontSize: 14 },

  // Steps
  steps: { maxWidth: 900, margin: '0 auto', padding: '60px 24px' },
  stepsTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 32, fontWeight: 800, textAlign: 'center', marginBottom: 40, color: '#f8fafc' },
  stepsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 24 },
  stepCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: 28, textAlign: 'center' },
  stepNum: { fontSize: 40, marginBottom: 16 },
  stepTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 20, fontWeight: 700, marginBottom: 8, color: '#f8fafc' },
  stepDesc: { fontSize: 14, color: '#94a3b8', lineHeight: 1.5 },

  // Stats
  whySection: { maxWidth: 900, margin: '0 auto', padding: '40px 24px 60px' },
  statsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 20 },
  statCard: { background: 'rgba(245,158,11,0.05)', border: '1px solid rgba(245,158,11,0.15)', borderRadius: 14, padding: 24, textAlign: 'center' },
  statNum: { fontFamily: "'Outfit', sans-serif", fontSize: 36, fontWeight: 900, color: '#f59e0b', marginBottom: 6 },
  statLabel: { fontSize: 13, color: '#94a3b8', lineHeight: 1.5 },

  // Pricing
  pricingSection: { maxWidth: 1000, margin: '0 auto', padding: '60px 24px 80px' },
  pricingGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24 },
  priceCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: 32, position: 'relative' },
  priceCardPro: { border: '2px solid #f59e0b', background: 'rgba(245,158,11,0.04)' },
  pricePopular: { position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)', background: '#f59e0b', color: '#0c1220', padding: '4px 16px', borderRadius: 50, fontSize: 11, fontWeight: 800, letterSpacing: 1 },
  priceHeader: { fontFamily: "'Outfit', sans-serif", fontSize: 22, fontWeight: 700, marginBottom: 12, color: '#f8fafc' },
  priceAmount: { marginBottom: 24 },
  priceBig: { fontFamily: "'Outfit', sans-serif", fontSize: 48, fontWeight: 900, color: '#f8fafc' },
  priceSmall: { fontSize: 18, color: '#64748b', fontWeight: 500 },
  priceFeatures: { listStyle: 'none', padding: 0, marginBottom: 28 },
  priceFeat: { padding: '7px 0', fontSize: 14, color: '#cbd5e1', borderBottom: '1px solid rgba(255,255,255,0.04)' },
  priceBtn: { width: '100%', padding: '14px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.06)', color: '#e2e8f0', fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: "'Outfit', sans-serif" },
  priceBtnPro: { width: '100%', padding: '14px', borderRadius: 10, border: 'none', background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: '#0c1220', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif" },
  priceBtnFull: { background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981' },

  // Footer
  footer: { maxWidth: 900, margin: '0 auto', padding: '30px 24px 40px', textAlign: 'center', fontSize: 13, color: '#475569' },
  footLink: { color: '#f59e0b', textDecoration: 'none' },

  // Loading
  loadingWrap: { display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '70vh', padding: 24 },
  loadingBox: { textAlign: 'center' },
  spinner: { width: 48, height: 48, border: '4px solid rgba(245,158,11,0.15)', borderTopColor: '#f59e0b', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 24px' },
  loadingPhase: { fontFamily: "'Outfit', sans-serif", fontSize: 18, fontWeight: 600, color: '#f8fafc', marginBottom: 20 },
  loadingBar: { width: 260, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.1)', margin: '0 auto', overflow: 'hidden' },
  loadingFill: { height: '100%', width: '100%', background: 'linear-gradient(90deg, #f59e0b, #fbbf24)', borderRadius: 2, animation: 'loadbar 3.5s ease-in-out forwards' },

  // Results
  results: { maxWidth: 800, margin: '0 auto', padding: '40px 24px 80px' },

  // Business header
  bizHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24, marginBottom: 32, flexWrap: 'wrap' },
  bizInfo: { flex: 1 },
  bizName: { fontFamily: "'Outfit', sans-serif", fontSize: 28, fontWeight: 800, color: '#f8fafc', marginBottom: 4 },
  bizAddr: { fontSize: 14, color: '#64748b', marginBottom: 12 },
  bizRatingRow: { display: 'flex', alignItems: 'center', gap: 8 },
  bizStars: { color: '#f59e0b', fontSize: 20, letterSpacing: 2 },
  bizRatingNum: { fontFamily: "'Outfit', sans-serif", fontWeight: 800, fontSize: 22, color: '#f8fafc' },
  bizCount: { color: '#64748b', fontSize: 14 },
  gradeWrap: { textAlign: 'center' },
  gradeCircle: { width: 80, height: 80, borderRadius: '50%', border: '4px solid', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  gradeLetter: { fontFamily: "'Outfit', sans-serif", fontSize: 40, fontWeight: 900 },
  gradeLabel: { fontSize: 12, color: '#64748b', fontWeight: 600, marginTop: 6 },

  // Metrics
  metricsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 14, marginBottom: 32 },
  metricCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 14, padding: 20, textAlign: 'center' },
  metricIcon: { fontSize: 24, marginBottom: 8 },
  metricValue: { fontFamily: "'Outfit', sans-serif", fontSize: 26, fontWeight: 900, marginBottom: 4 },
  metricLabel: { fontSize: 13, fontWeight: 700, color: '#94a3b8', marginBottom: 4 },
  metricNote: { fontSize: 11, color: '#64748b' },

  // Reviews
  reviewsSection: { marginBottom: 40 },
  reviewsTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 22, fontWeight: 700, color: '#f8fafc', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  freeTag: { background: 'rgba(245,158,11,0.15)', color: '#f59e0b', padding: '4px 12px', borderRadius: 50, fontSize: 12, fontWeight: 600 },
  reviewCard: { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 14, padding: 24, marginBottom: 16 },
  reviewHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 },
  reviewAuthor: { display: 'flex', alignItems: 'center', gap: 12 },
  reviewAvatar: { width: 36, height: 36, borderRadius: '50%', background: 'rgba(245,158,11,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#f59e0b', fontSize: 16, fontFamily: "'Outfit', sans-serif" },
  reviewName: { fontWeight: 700, fontSize: 15, color: '#f8fafc' },
  reviewTime: { fontSize: 12, color: '#64748b' },
  reviewStars: { fontSize: 16, letterSpacing: 2 },
  reviewText: { fontSize: 14, lineHeight: 1.6, color: '#cbd5e1', marginBottom: 16 },

  // Owner reply
  ownerReply: { background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.15)', borderRadius: 10, padding: 16 },
  ownerReplyLabel: { fontSize: 12, fontWeight: 700, color: '#10b981', marginBottom: 6 },
  ownerReplyText: { fontSize: 13, color: '#94a3b8', lineHeight: 1.5 },

  // AI reply
  aiReply: { background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.15)', borderRadius: 10, padding: 16 },
  aiReplyLabel: { fontSize: 12, fontWeight: 700, color: '#f59e0b', marginBottom: 6 },
  aiReplyText: { fontSize: 14, color: '#e2e8f0', lineHeight: 1.6, marginBottom: 12 },
  copyBtn: { background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', color: '#e2e8f0', padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: "'Manrope', sans-serif" },

  genReplyBtn: { width: '100%', padding: '12px', borderRadius: 10, border: '1px dashed rgba(245,158,11,0.3)', background: 'rgba(245,158,11,0.05)', color: '#f59e0b', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: "'Manrope', sans-serif" },
  genReplyLocked: { borderColor: 'rgba(100,116,139,0.3)', background: 'rgba(100,116,139,0.05)', color: '#64748b' },

  // Upsell
  upsellBox: { background: 'linear-gradient(135deg, rgba(245,158,11,0.08), rgba(245,158,11,0.02))', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 16, padding: 32, textAlign: 'center', marginBottom: 24 },
  upsellTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 24, fontWeight: 800, color: '#f8fafc', marginBottom: 8 },
  upsellDesc: { fontSize: 15, color: '#94a3b8', marginBottom: 20 },
  upsellBtn: { background: 'linear-gradient(135deg, #f59e0b, #d97706)', border: 'none', color: '#0c1220', padding: '14px 40px', borderRadius: 10, fontSize: 16, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif" },

  // Full service
  fullServiceBox: { background: 'rgba(16,185,129,0.04)', border: '1px solid rgba(16,185,129,0.15)', borderRadius: 16, padding: 32, textAlign: 'center', marginBottom: 24 },
  fullServiceTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 22, fontWeight: 800, color: '#f8fafc', marginBottom: 8 },
  fullServiceDesc: { fontSize: 14, color: '#94a3b8', marginBottom: 20, lineHeight: 1.6 },
  fullServiceBtn: { display: 'inline-block', background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', padding: '14px 36px', borderRadius: 10, fontSize: 16, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", textDecoration: 'none' },
  fullServiceNote: { fontSize: 13, color: '#64748b', marginTop: 12 },

  // Scan another
  scanAnother: { textAlign: 'center', marginTop: 20 },
  scanAnotherBtn: { background: 'none', border: '1px solid rgba(255,255,255,0.1)', color: '#94a3b8', padding: '12px 28px', borderRadius: 10, cursor: 'pointer', fontSize: 14, fontWeight: 600, fontFamily: "'Manrope', sans-serif" },

  // Benchmark
  benchmarkBox: { background: 'rgba(239,68,68,0.04)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 16, padding: 32, marginBottom: 32 },
  benchmarkTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 22, fontWeight: 800, color: '#f8fafc', marginBottom: 6 },
  benchmarkSubtitle: { fontSize: 14, color: '#94a3b8', marginBottom: 20 },
  issuesList: { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 },
  issueRow: { display: 'flex', alignItems: 'flex-start', gap: 10, background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: '14px 16px', borderLeft: '3px solid' },
  issueIcon: { fontSize: 18, flexShrink: 0, marginTop: 1 },
  issueText: { fontSize: 14, color: '#e2e8f0', lineHeight: 1.5 },

  benchmarkCompare: { background: 'rgba(0,0,0,0.25)', borderRadius: 12, padding: 20, marginBottom: 20 },
  compareTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 15, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14, textAlign: 'center' },
  compareGrid: { display: 'flex', flexDirection: 'column', gap: 8 },
  compareRow: { display: 'grid', gridTemplateColumns: '1fr 80px 30px 80px', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'rgba(255,255,255,0.03)', borderRadius: 8 },
  compareLabel: { fontSize: 13, color: '#94a3b8', fontWeight: 600 },
  compareYours: { fontSize: 14, fontWeight: 800, textAlign: 'center', fontFamily: "'Outfit', sans-serif" },
  compareArrow: { fontSize: 12, color: '#475569', textAlign: 'center' },
  compareBest: { fontSize: 14, fontWeight: 700, color: '#10b981', textAlign: 'center', fontFamily: "'Outfit', sans-serif" },

  benchmarkCTA: { display: 'flex', gap: 16, alignItems: 'flex-start', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 12, padding: 20 },
  benchmarkCTAIcon: { fontSize: 28, flexShrink: 0 },
  benchmarkCTATitle: { fontFamily: "'Outfit', sans-serif", fontSize: 16, fontWeight: 800, color: '#f59e0b', marginBottom: 4 },
  benchmarkCTADesc: { fontSize: 13, color: '#cbd5e1', lineHeight: 1.6 },
  benchmarkBtn: { background: 'linear-gradient(135deg, #f59e0b, #d97706)', border: 'none', color: '#0c1220', padding: '14px 32px', borderRadius: 10, fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif" },
  benchmarkBtnFull: { display: 'inline-block', background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', padding: '14px 32px', borderRadius: 10, fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: "'Outfit', sans-serif", textDecoration: 'none' },

  // Competitor comparison
  competitorSection: { background: 'rgba(245,158,11,0.03)', border: '1px solid rgba(245,158,11,0.12)', borderRadius: 16, padding: 28, marginBottom: 32 },
  competitorTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 22, fontWeight: 800, color: '#f8fafc', marginBottom: 4 },
  competitorSubtitle: { fontSize: 13, color: '#64748b', marginBottom: 20 },

  competitorTable: { borderRadius: 10, overflow: 'hidden', marginBottom: 20 },
  compRow: { display: 'grid', gridTemplateColumns: '1.5fr 0.7fr 0.7fr 0.7fr', gap: 1, background: 'rgba(255,255,255,0.02)', borderBottom: '1px solid rgba(255,255,255,0.04)', padding: '12px 16px', alignItems: 'center' },
  compRowYou: { background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 10, marginBottom: 4 },
  compRowAvg: { background: 'rgba(255,255,255,0.04)', borderBottom: 'none', borderTop: '2px solid rgba(255,255,255,0.06)' },
  compCell: { minWidth: 0 },
  compHeaderCell: { fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: 1 },
  compBizName: { fontSize: 14, fontWeight: 700, color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  compBizAddr: { fontSize: 11, color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  compRating: { fontFamily: "'Outfit', sans-serif", fontWeight: 800, fontSize: 16 },
  compReviews: { fontFamily: "'Outfit', sans-serif", fontWeight: 800, fontSize: 16 },
  compStatusBad: { background: 'rgba(239,68,68,0.15)', color: '#ef4444', padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700 },
  compStatusGood: { background: 'rgba(16,185,129,0.15)', color: '#10b981', padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700 },

  gapCallout: { display: 'flex', gap: 14, alignItems: 'flex-start', background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: 20 },
  gapIcon: { fontSize: 24, flexShrink: 0 },
  gapTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 16, fontWeight: 800, color: '#fca5a5', marginBottom: 6 },
  gapText: { fontSize: 13, color: '#cbd5e1', lineHeight: 1.7 },

  // Auth modal
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 200, padding: 24 },
  modal: { background: '#1a2332', borderRadius: 18, padding: 36, maxWidth: 400, width: '100%', position: 'relative', border: '1px solid rgba(255,255,255,0.08)' },
  modalClose: { position: 'absolute', top: 14, right: 14, background: 'none', border: 'none', color: '#64748b', fontSize: 20, cursor: 'pointer' },
  modalTitle: { fontFamily: "'Outfit', sans-serif", fontSize: 26, fontWeight: 800, color: '#f8fafc', marginBottom: 6 },
  modalSub: { fontSize: 14, color: '#64748b', marginBottom: 24 },
  authForm: { display: 'flex', flexDirection: 'column', gap: 12 },
  authInput: { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '14px 16px', color: '#f8fafc', fontSize: 15, fontFamily: "'Manrope', sans-serif", outline: 'none' },
  authErr: { background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', padding: '10px', borderRadius: 8, fontSize: 13 },
  authSubmit: { background: 'linear-gradient(135deg, #f59e0b, #d97706)', border: 'none', color: '#0c1220', padding: '14px', borderRadius: 10, fontWeight: 800, fontSize: 16, cursor: 'pointer', fontFamily: "'Outfit', sans-serif" },
  googleBtn: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, width: '100%', padding: '13px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.06)', color: '#e2e8f0', fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: "'Manrope', sans-serif", marginBottom: 0 },
  authDivider: { display: 'flex', alignItems: 'center', gap: 12, margin: '4px 0' },
  authDividerLine: { flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' },
  authDividerText: { fontSize: 12, color: '#475569', fontWeight: 600 },
  authSwitch: { textAlign: 'center', marginTop: 16, fontSize: 14, color: '#64748b' },
  authLink: { color: '#f59e0b', cursor: 'pointer', fontWeight: 600 },
};

// Inject keyframes
if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = `
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes loadbar { 0% { width: 0%; } 100% { width: 100%; } }
    input::placeholder { color: #475569; }
    textarea::placeholder { color: #475569; }
    button:hover { filter: brightness(1.1); }
    @media (max-width: 600px) {
      .scanRow { flex-direction: column !important; }
    }
  `;
  document.head.appendChild(style);
}
