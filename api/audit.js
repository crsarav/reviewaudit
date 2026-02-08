// /api/audit.js — Scan Google reviews + find local competitors

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'Missing Google Maps URL' });

    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'Google Places API not configured. Add GOOGLE_PLACES_API_KEY to env vars.' });

    // 1. Extract search query from Google Maps URL
    const query = extractQuery(url);
    if (!query) return res.status(400).json({ error: 'Could not parse that URL. Please paste a Google Maps link for a specific business.' });

    console.log('[Audit] Searching for:', query);

    // 2. Find place via Text Search
    const searchRes = await fetch(
      `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&key=${apiKey}`
    );
    const searchData = await searchRes.json();

    if (!searchData.results?.length) {
      return res.status(404).json({ error: `No business found for "${query}". Try copying the full Google Maps URL.` });
    }

    const place = searchData.results[0];

    // 3. Get Place Details with reviews
    const detailRes = await fetch(
      `https://maps.googleapis.com/maps/api/place/details/json?place_id=${place.place_id}&fields=name,rating,user_ratings_total,formatted_address,reviews,url,types,geometry&reviews_sort=newest&key=${apiKey}`
    );
    const detailData = await detailRes.json();

    if (detailData.status !== 'OK' || !detailData.result) {
      return res.status(404).json({ error: 'Could not fetch business details. Try again.' });
    }

    const biz = detailData.result;
    const lat = biz.geometry?.location?.lat;
    const lng = biz.geometry?.location?.lng;

    // 4. Format reviews
    const reviews = (biz.reviews || []).map(r => ({
      authorName: r.author_name,
      rating: r.rating,
      text: r.text || '',
      relativeTime: r.relative_time_description,
      time: r.time,
      ownerResponse: null,
    }));

    // 5. Find competitors — same type, same area
    let competitors = [];
    try {
      if (lat && lng && biz.types?.length) {
        const skipTypes = ['point_of_interest', 'establishment', 'premise', 'street_address', 'route', 'political', 'locality', 'sublocality'];
        const bizType = biz.types.find(t => !skipTypes.includes(t)) || biz.types[0];
        const tradeKeyword = extractTrade(biz.name, biz.types);

        console.log('[Audit] Finding competitors. Type:', bizType, 'Trade:', tradeKeyword, 'at', lat, lng);

        // Search nearby for similar businesses (25km / ~15mi radius)
        const compUrl = tradeKeyword
          ? `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(tradeKeyword)}&location=${lat},${lng}&radius=25000&key=${apiKey}`
          : `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lng}&radius=25000&type=${bizType}&key=${apiKey}`;

        const compRes = await fetch(compUrl);
        const compData = await compRes.json();

        if (compData.results?.length) {
          competitors = compData.results
            .filter(c => c.place_id !== place.place_id)
            .filter(c => c.user_ratings_total >= 3)
            .sort((a, b) => {
              const scoreA = (a.rating || 0) * 0.4 + Math.min(a.user_ratings_total || 0, 200) / 200 * 0.6;
              const scoreB = (b.rating || 0) * 0.4 + Math.min(b.user_ratings_total || 0, 200) / 200 * 0.6;
              return scoreB - scoreA;
            })
            .slice(0, 3)
            .map(c => ({
              name: c.name,
              rating: c.rating || 0,
              totalReviews: c.user_ratings_total || 0,
              address: c.formatted_address || c.vicinity || '',
              placeId: c.place_id,
            }));
        }
        console.log(`[Audit] Found ${competitors.length} competitors`);
      }
    } catch (compErr) {
      console.error('Competitor search error (non-fatal):', compErr.message);
    }

    // 6. Calculate competitor averages
    let competitorAvg = null;
    if (competitors.length > 0) {
      const avgRating = competitors.reduce((sum, c) => sum + c.rating, 0) / competitors.length;
      const avgReviews = competitors.reduce((sum, c) => sum + c.totalReviews, 0) / competitors.length;
      const best = competitors.reduce((b, c) =>
        (c.rating > b.rating || (c.rating === b.rating && c.totalReviews > b.totalReviews)) ? c : b
      , competitors[0]);

      competitorAvg = {
        avgRating: Math.round(avgRating * 10) / 10,
        avgReviews: Math.round(avgReviews),
        best,
      };
    }

    return res.status(200).json({
      name: biz.name,
      address: biz.formatted_address,
      rating: biz.rating || 0,
      totalReviews: biz.user_ratings_total || 0,
      googleUrl: biz.url || url,
      placeId: place.place_id,
      types: biz.types || [],
      reviews,
      competitors,
      competitorAvg,
    });
  } catch (err) {
    console.error('Audit error:', err);
    return res.status(500).json({ error: 'Scan failed: ' + err.message });
  }
}

// Extract trade/niche keyword for competitor search
function extractTrade(name, types) {
  const nameLower = (name || '').toLowerCase();
  const allTypes = (types || []).join(' ').toLowerCase();
  const combined = nameLower + ' ' + allTypes;

  const trades = [
    { keywords: ['plumb'], search: 'plumber' },
    { keywords: ['electric'], search: 'electrician' },
    { keywords: ['hvac', 'heating', 'cooling', 'air condition'], search: 'HVAC contractor' },
    { keywords: ['roof'], search: 'roofing contractor' },
    { keywords: ['paint'], search: 'painting contractor' },
    { keywords: ['landscap', 'lawn'], search: 'landscaping company' },
    { keywords: ['remodel', 'renovation', 'kitchen', 'bath'], search: 'home remodeling contractor' },
    { keywords: ['general contractor', 'construction', 'builder'], search: 'general contractor' },
    { keywords: ['flooring', 'tile', 'hardwood'], search: 'flooring contractor' },
    { keywords: ['concrete', 'masonry', 'pav'], search: 'concrete contractor' },
    { keywords: ['fenc'], search: 'fencing contractor' },
    { keywords: ['garage', 'overhead door'], search: 'garage door company' },
    { keywords: ['window', 'glass', 'door'], search: 'window installation' },
    { keywords: ['siding'], search: 'siding contractor' },
    { keywords: ['tree', 'arborist'], search: 'tree service' },
    { keywords: ['pest', 'exterminat', 'termite'], search: 'pest control' },
    { keywords: ['clean', 'maid', 'janitorial'], search: 'cleaning service' },
    { keywords: ['pool', 'spa'], search: 'pool contractor' },
    { keywords: ['solar', 'energy'], search: 'solar installation' },
    { keywords: ['deck', 'patio', 'pergola'], search: 'deck builder' },
    { keywords: ['drywall'], search: 'drywall contractor' },
    { keywords: ['insulation'], search: 'insulation contractor' },
    { keywords: ['septic', 'sewer'], search: 'septic service' },
    { keywords: ['moving', 'movers'], search: 'moving company' },
    { keywords: ['handyman'], search: 'handyman service' },
    { keywords: ['carpet'], search: 'carpet cleaning' },
    { keywords: ['fire', 'restoration', 'water damage'], search: 'restoration company' },
    { keywords: ['auto', 'mechanic', 'car'], search: 'auto repair shop' },
    { keywords: ['dental', 'dentist'], search: 'dentist' },
    { keywords: ['chiropract'], search: 'chiropractor' },
  ];

  for (const trade of trades) {
    if (trade.keywords.some(kw => combined.includes(kw))) return trade.search;
  }

  if (allTypes.includes('general_contractor')) return 'general contractor';
  if (allTypes.includes('plumber')) return 'plumber';
  if (allTypes.includes('electrician')) return 'electrician';
  if (allTypes.includes('roofing_contractor')) return 'roofing contractor';
  if (allTypes.includes('painter')) return 'painting contractor';
  if (allTypes.includes('car_repair')) return 'auto repair shop';
  if (allTypes.includes('dentist')) return 'dentist';
  if (allTypes.includes('restaurant')) return 'restaurant';

  return null;
}

function extractQuery(url) {
  try {
    const u = new URL(url.trim());
    const placeMatch = u.pathname.match(/\/maps\/place\/([^/@]+)/);
    if (placeMatch) return decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    const searchMatch = u.pathname.match(/\/maps\/search\/([^/]+)/);
    if (searchMatch) return decodeURIComponent(searchMatch[1].replace(/\+/g, ' '));
    if (u.searchParams.get('q')) return u.searchParams.get('q');
    const pathParts = u.pathname.split('/').filter(Boolean);
    if (pathParts.length > 0) {
      const lastPart = pathParts[pathParts.length - 1];
      if (lastPart && !lastPart.startsWith('@')) return decodeURIComponent(lastPart.replace(/\+/g, ' '));
    }
    return null;
  } catch {
    const trimmed = url.trim();
    if (trimmed.length > 2 && trimmed.length < 200 && !trimmed.includes('<')) return trimmed;
    return null;
  }
}
