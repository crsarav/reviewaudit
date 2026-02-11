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

    // 5. Find competitors — same trade, same area
    let competitors = [];
    let competitorTrade = ''; // What we searched for (to display in UI)
    try {
      if (lat && lng) {
        const tradeKeyword = extractTrade(biz.name, biz.types);
        
        // If no keyword match, try to build a search from the business name
        // e.g. "Cortes Towing LLC" → "towing" (strip LLC, Inc, Co, etc.)
        const fallbackKeyword = tradeKeyword || buildFallbackQuery(biz.name, biz.types);
        
        competitorTrade = fallbackKeyword || 'businesses';
        console.log('[Audit] Finding competitors. Trade:', fallbackKeyword, 'Types:', biz.types?.join(','), 'at', lat, lng);

        if (fallbackKeyword) {
          // Search same trade within 80km (~50 miles)
          const compUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(fallbackKeyword)}&location=${lat},${lng}&radius=80000&key=${apiKey}`;
          
          const compRes = await fetch(compUrl);
          const compData = await compRes.json();

          if (compData.results?.length) {
            // Get the scanned business's Google types for filtering
            const skipTypes = new Set(['point_of_interest', 'establishment', 'premise', 'street_address', 'route', 'political', 'locality', 'sublocality', 'neighborhood', 'administrative_area_level_1', 'administrative_area_level_2', 'country', 'postal_code', 'plus_code', 'geocode']);
            const bizSpecificTypes = new Set((biz.types || []).filter(t => !skipTypes.has(t)));
            
            competitors = compData.results
              .filter(c => c.place_id !== place.place_id) // exclude self
              .filter(c => c.user_ratings_total >= 3) // need some reviews
              .filter(c => {
                // Must share at least one specific business type with the scanned business
                // OR the competitor's name contains the trade keyword
                const compTypes = new Set((c.types || []).filter(t => !skipTypes.has(t)));
                const hasTypeOverlap = [...bizSpecificTypes].some(t => compTypes.has(t));
                const nameMatchesTrade = fallbackKeyword && c.name.toLowerCase().includes(fallbackKeyword.toLowerCase().split(' ')[0]);
                return hasTypeOverlap || nameMatchesTrade;
              })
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
          
          // If type filtering was too strict and returned 0, retry without type filter
          if (competitors.length === 0 && compData.results?.length > 1) {
            console.log('[Audit] Type filter too strict, retrying with name match only');
            const kwParts = fallbackKeyword.toLowerCase().split(' ');
            competitors = compData.results
              .filter(c => c.place_id !== place.place_id)
              .filter(c => c.user_ratings_total >= 3)
              .filter(c => {
                const cName = c.name.toLowerCase();
                // Competitor name must contain at least one word from the trade keyword
                return kwParts.some(kw => kw.length >= 3 && cName.includes(kw));
              })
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
        }
        console.log(`[Audit] Found ${competitors.length} competitors for "${fallbackKeyword}"`);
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
      competitorTrade,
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
    // Automotive & Towing
    { keywords: ['tow', 'towing', 'roadside'], search: 'towing service' },
    { keywords: ['auto repair', 'mechanic', 'car repair', 'auto shop', 'automotive repair'], search: 'auto repair shop' },
    { keywords: ['auto body', 'collision', 'body shop'], search: 'auto body shop' },
    { keywords: ['oil change', 'lube', 'jiffy'], search: 'oil change service' },
    { keywords: ['tire', 'wheel'], search: 'tire shop' },
    { keywords: ['car wash', 'detailing', 'detail'], search: 'car wash' },
    { keywords: ['transmission'], search: 'transmission repair' },
    { keywords: ['muffler', 'exhaust'], search: 'muffler shop' },
    { keywords: ['windshield', 'auto glass'], search: 'auto glass repair' },

    // Home Trades
    { keywords: ['plumb'], search: 'plumber' },
    { keywords: ['electric'], search: 'electrician' },
    { keywords: ['hvac', 'heating', 'cooling', 'air condition', 'furnace', 'a/c ', ' ac '], search: 'HVAC contractor' },
    { keywords: ['roof'], search: 'roofing contractor' },
    { keywords: ['paint'], search: 'painting contractor' },
    { keywords: ['landscap', 'lawn', 'yard', 'mowing'], search: 'landscaping company' },
    { keywords: ['remodel', 'renovation', 'kitchen', 'bath'], search: 'home remodeling contractor' },
    { keywords: ['general contractor', 'construction', 'builder', 'building'], search: 'general contractor' },
    { keywords: ['flooring', 'tile', 'hardwood'], search: 'flooring contractor' },
    { keywords: ['concrete', 'masonry', 'pav'], search: 'concrete contractor' },
    { keywords: ['fenc'], search: 'fencing contractor' },
    { keywords: ['garage door', 'overhead door'], search: 'garage door company' },
    { keywords: ['window', 'glass', 'glazing'], search: 'window installation' },
    { keywords: ['siding'], search: 'siding contractor' },
    { keywords: ['tree', 'arborist', 'stump'], search: 'tree service' },
    { keywords: ['pest', 'exterminat', 'termite', 'bug', 'rodent'], search: 'pest control' },
    { keywords: ['clean', 'maid', 'janitorial', 'housekeep'], search: 'cleaning service' },
    { keywords: ['pool', 'spa'], search: 'pool contractor' },
    { keywords: ['solar', 'energy panel'], search: 'solar installation' },
    { keywords: ['deck', 'patio', 'pergola'], search: 'deck builder' },
    { keywords: ['drywall'], search: 'drywall contractor' },
    { keywords: ['insulation'], search: 'insulation contractor' },
    { keywords: ['septic', 'sewer', 'drain'], search: 'septic service' },
    { keywords: ['moving', 'movers', 'hauling', 'junk removal'], search: 'moving company' },
    { keywords: ['handyman'], search: 'handyman service' },
    { keywords: ['carpet clean'], search: 'carpet cleaning' },
    { keywords: ['restoration', 'water damage', 'fire damage', 'mold'], search: 'restoration company' },
    { keywords: ['lock', 'locksmith', 'key'], search: 'locksmith' },
    { keywords: ['sprinkler', 'irrigation'], search: 'irrigation service' },
    { keywords: ['gutter'], search: 'gutter installation' },
    { keywords: ['pressure wash', 'power wash'], search: 'pressure washing service' },
    { keywords: ['chimney', 'fireplace'], search: 'chimney sweep' },
    { keywords: ['foundation', 'basement', 'waterproof'], search: 'foundation repair' },
    { keywords: ['garage', 'carport', 'shed'], search: 'garage builder' },
    { keywords: ['demolition'], search: 'demolition contractor' },
    { keywords: ['excavat', 'grading', 'earthwork'], search: 'excavation contractor' },
    { keywords: ['weld'], search: 'welding service' },
    { keywords: ['cabinet'], search: 'cabinet maker' },
    { keywords: ['countertop', 'granite', 'quartz', 'marble'], search: 'countertop installer' },
    { keywords: ['appliance'], search: 'appliance repair' },
    { keywords: ['carpet install'], search: 'carpet installer' },
    { keywords: ['sign ', 'signage', 'signs'], search: 'sign company' },
    { keywords: ['plow', 'snow removal', 'snow'], search: 'snow removal service' },
    { keywords: ['security', 'alarm', 'cctv', 'camera'], search: 'security system installer' },

    // Medical & Health
    { keywords: ['dental', 'dentist'], search: 'dentist' },
    { keywords: ['chiropract'], search: 'chiropractor' },
    { keywords: ['veterinar', 'vet ', 'animal'], search: 'veterinarian' },
    { keywords: ['optometr', 'eye doctor', 'vision'], search: 'optometrist' },
    { keywords: ['physical therapy', 'physiotherapy'], search: 'physical therapy' },
    { keywords: ['urgent care', 'walk-in clinic'], search: 'urgent care' },
    { keywords: ['pharmacy', 'drug store'], search: 'pharmacy' },

    // Food & Hospitality
    { keywords: ['restaurant', 'grill', 'bistro', 'cafe', 'diner', 'eatery'], search: 'restaurant' },
    { keywords: ['pizza', 'pizzeria'], search: 'pizza restaurant' },
    { keywords: ['bar ', 'pub ', 'tavern', 'brewery', 'taproom'], search: 'bar' },
    { keywords: ['bakery', 'cake', 'pastry'], search: 'bakery' },
    { keywords: ['coffee', 'espresso'], search: 'coffee shop' },
    { keywords: ['catering'], search: 'catering service' },
    { keywords: ['food truck'], search: 'food truck' },

    // Real Estate & Property
    { keywords: ['real estate', 'realty', 'realtor', 'broker'], search: 'real estate agent' },
    { keywords: ['property manag'], search: 'property management' },
    { keywords: ['storage', 'self storage'], search: 'self storage' },

    // Professional Services
    { keywords: ['law ', 'attorney', 'legal', 'lawyer'], search: 'lawyer' },
    { keywords: ['account', 'cpa', 'tax', 'bookkeep'], search: 'accountant' },
    { keywords: ['insurance'], search: 'insurance agent' },
    { keywords: ['mortgage', 'loan'], search: 'mortgage lender' },
    { keywords: ['photo', 'photographer'], search: 'photographer' },
    { keywords: ['print'], search: 'printing service' },
  ];

  for (const trade of trades) {
    if (trade.keywords.some(kw => combined.includes(kw))) return trade.search;
  }

  // Check Google place types as fallback
  const typeMap = {
    'general_contractor': 'general contractor',
    'plumber': 'plumber',
    'electrician': 'electrician',
    'roofing_contractor': 'roofing contractor',
    'painter': 'painting contractor',
    'car_repair': 'auto repair shop',
    'car_wash': 'car wash',
    'dentist': 'dentist',
    'doctor': 'doctor',
    'hospital': 'hospital',
    'veterinary_care': 'veterinarian',
    'pharmacy': 'pharmacy',
    'lawyer': 'lawyer',
    'accounting': 'accountant',
    'insurance_agency': 'insurance agent',
    'real_estate_agency': 'real estate agent',
    'restaurant': 'restaurant',
    'cafe': 'coffee shop',
    'bakery': 'bakery',
    'bar': 'bar',
    'gym': 'gym',
    'beauty_salon': 'beauty salon',
    'hair_care': 'hair salon',
    'spa': 'spa',
    'laundry': 'laundry service',
    'locksmith': 'locksmith',
    'moving_company': 'moving company',
    'storage': 'self storage',
    'travel_agency': 'travel agency',
    'pet_store': 'pet store',
    'florist': 'florist',
  };

  for (const [type, search] of Object.entries(typeMap)) {
    if (allTypes.includes(type)) return search;
  }

  return null;
}

// Build a fallback search query when no trade keyword matches
function buildFallbackQuery(name, types) {
  // Strip common business suffixes to get the core service
  const stripped = (name || '')
    .replace(/\b(LLC|Inc|Co|Corp|Ltd|Group|Services|Service|Solutions|Enterprises|Company|Pro|Plus|Express|24\/7|24-7|247)\b/gi, '')
    .replace(/[,.'"-]/g, '')
    .trim();

  // If the remaining name has useful words, use it as a search
  const words = stripped.split(/\s+/).filter(w => w.length >= 3);
  if (words.length >= 1 && words.length <= 4) {
    // Use the most descriptive word(s) — skip common first-name-like words
    const skipWords = new Set(['the', 'and', 'for', 'all', 'best', 'top', 'new', 'old', 'big', 'great', 'good', 'first', 'one', 'american', 'national', 'local', 'city', 'state', 'north', 'south', 'east', 'west']);
    const useful = words.filter(w => !skipWords.has(w.toLowerCase()));
    if (useful.length > 0) {
      return useful.join(' ');
    }
  }

  // Last resort: use the first non-generic Google type
  const skipTypes = new Set(['point_of_interest', 'establishment', 'premise', 'street_address', 'route', 'political', 'locality', 'sublocality']);
  const usableType = (types || []).find(t => !skipTypes.has(t));
  if (usableType) {
    return usableType.replace(/_/g, ' ');
  }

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
