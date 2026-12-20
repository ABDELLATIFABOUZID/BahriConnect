/**
 * BahriConnect — data layer (Morocco edition)
 * ---------------------------------------------------------------
 * Single source of truth: Moroccan Atlantic ports, local species,
 * fishermen, seed landings, price history and community stories.
 * Exposed as window.BAHRI_DATA so the site works from file:// with
 * no build step or module/CORS requirements.
 *
 * Prices are indicative MAD (DH) per kg based on typical Moroccan
 * landing rates. Sea conditions are refreshed live in script.js from
 * the free Open-Meteo APIs; values here are the offline fallback.
 */
(function () {
  'use strict';

  const HOUR = 60 * 60 * 1000;
  const now = Date.now();

  const species = [
    { id: 'sardine',      name: 'Atlantic Sardine',  scientific: 'Sardina pilchardus',      color: '#5aa9a3', price: 12,  kg: [40, 250], habitat: 'Coastal shoals' },
    { id: 'chub-mackerel',name: 'Chub Mackerel',     scientific: 'Scomber colias',          color: '#3d8bbc', price: 18,  kg: [20, 90],  habitat: 'Coastal shoals' },
    { id: 'anchovy',      name: 'European Anchovy',  scientific: 'Engraulis encrasicolus',  color: '#7fb3a5', price: 24,  kg: [15, 80],  habitat: 'Coastal shoals' },
    { id: 'european-hake',name: 'European Hake',     scientific: 'Merluccius merluccius',   color: '#7a9cc6', price: 75,  kg: [8, 35],   habitat: 'Deep water' },
    { id: 'yellowfin-tuna',name:'Yellowfin Tuna',    scientific: 'Thunnus albacares',       color: '#c96f4b', price: 62,  kg: [15, 60],  habitat: 'Open sea' },
    { id: 'albacore',     name: 'Albacore Tuna',     scientific: 'Thunnus alalunga',        color: '#e8734a', price: 85,  kg: [12, 45],  habitat: 'Open sea' },
    { id: 'octopus',      name: 'Common Octopus',    scientific: 'Octopus vulgaris',        color: '#9b7fc4', price: 95,  kg: [5, 25],   habitat: 'Rocky coast' },
    { id: 'rose-shrimp',  name: 'Rose Shrimp',       scientific: 'Parapenaeus longirostris',color: '#f08a5d', price: 130, kg: [3, 15],   habitat: 'Deep water' },
    { id: 'common-sole',  name: 'Common Sole',       scientific: 'Solea solea',             color: '#8aa3b8', price: 150, kg: [4, 18],   habitat: 'Seabed' }
  ];

  // Seven-day price series, oldest → newest. Last value = today's rate.
  const priceHistory = {
    'sardine':        [11, 11, 10, 11, 12, 11, 12],
    'chub-mackerel':  [16, 16, 17, 17, 18, 17, 18],
    'anchovy':        [22, 23, 22, 24, 23, 24, 24],
    'european-hake':  [68, 70, 69, 72, 71, 73, 75],
    'yellowfin-tuna': [58, 60, 59, 61, 60, 61, 62],
    'albacore':       [80, 82, 81, 84, 83, 84, 85],
    'octopus':        [88, 90, 92, 91, 93, 92, 95],
    'rose-shrimp':    [120, 124, 122, 126, 125, 128, 130],
    'common-sole':    [142, 144, 143, 146, 148, 147, 150]
  };

  const ports = [
    {
      id: 'casablanca', name: 'Casablanca', region: 'Casablanca-Settat', lat: 33.5731, lon: -7.5898,
      fallback: { windKmh: 24, windDir: 'SW', waveM: 1.1, swellS: 6, visibilityKm: 9, tempC: 21, weather: '🌤' }
    },
    {
      id: 'agadir', name: 'Agadir', region: 'Souss-Massa', lat: 30.4278, lon: -9.5981,
      fallback: { windKmh: 30, windDir: 'W', waveM: 1.4, swellS: 5, visibilityKm: 8, tempC: 23, weather: '☀' }
    },
    {
      id: 'essaouira', name: 'Essaouira', region: 'Marrakech-Safi', lat: 31.5085, lon: -9.7595,
      fallback: { windKmh: 38, windDir: 'SW', waveM: 1.9, swellS: 4, visibilityKm: 6, tempC: 20, weather: '🌬' }
    },
    {
      id: 'tangier', name: 'Tangier', region: 'Tanger-Tétouan-Al Hoceïma', lat: 35.7575, lon: -5.9202,
      fallback: { windKmh: 28, windDir: 'NE', waveM: 1.3, swellS: 5, visibilityKm: 7, tempC: 22, weather: '🌤' }
    },
    {
      id: 'safi', name: 'Safi', region: 'Marrakech-Safi', lat: 32.2998, lon: -9.2372,
      fallback: { windKmh: 26, windDir: 'NW', waveM: 1.2, swellS: 6, visibilityKm: 8, tempC: 21, weather: '☀' }
    },
    {
      id: 'dakhla', name: 'Dakhla', region: 'Dakhla-Oued Ed-Dahab', lat: 23.7189, lon: -15.9658,
      fallback: { windKmh: 42, windDir: 'NE', waveM: 2.2, swellS: 3, visibilityKm: 5, tempC: 24, weather: '🌬' }
    },
    {
      id: 'larache', name: 'Larache', region: 'Tanger-Tétouan-Al Hoceïma', lat: 35.1936, lon: -6.1564,
      fallback: { windKmh: 22, windDir: 'W', waveM: 0.9, swellS: 7, visibilityKm: 10, tempC: 22, weather: '☀' }
    }
  ];

  const fishermen = [
    { id: 'ab', name: 'Ahmed Bennani',     initials: 'AB', port: 'Casablanca', years: 16 },
    { id: 'yf', name: 'Youssef El Fassi',  initials: 'YF', port: 'Agadir',     years: 12 },
    { id: 'ha', name: 'Hassan Aït Ali',    initials: 'HA', port: 'Essaouira',  years: 9 },
    { id: 'mi', name: 'Mustapha Idrissi',  initials: 'MI', port: 'Safi',       years: 14 },
    { id: 'sb', name: 'Saïd Bouziane',     initials: 'SB', port: 'Dakhla',     years: 11 },
    { id: 'ot', name: 'Omar Tazi',         initials: 'OT', port: 'Tangier',    years: 8 },
    { id: 'ml', name: 'Mohamed Lamrani',   initials: 'ML', port: 'Larache',    years: 13 }
  ];

  // hoursAgo is converted to a real ISO timestamp when the app starts.
  const catches = [
    { id: 'c1', speciesId: 'sardine',       kg: 180, port: 'Casablanca', fishermanId: 'ab', hoursAgo: 2,  tag: 'Just landed' },
    { id: 'c2', speciesId: 'octopus',       kg: 22,  port: 'Agadir',     fishermanId: 'yf', hoursAgo: 4,  tag: 'Premium' },
    { id: 'c3', speciesId: 'european-hake', kg: 34,  port: 'Safi',       fishermanId: 'mi', hoursAgo: 5,  tag: 'Fresh' },
    { id: 'c4', speciesId: 'chub-mackerel', kg: 72,  port: 'Essaouira',  fishermanId: 'ha', hoursAgo: 6,  tag: 'Bulk lot' },
    { id: 'c5', speciesId: 'rose-shrimp',   kg: 12,  port: 'Dakhla',     fishermanId: 'sb', hoursAgo: 8,  tag: 'Cold water' },
    { id: 'c6', speciesId: 'yellowfin-tuna',kg: 46,  port: 'Tangier',    fishermanId: 'ot', hoursAgo: 9,  tag: 'Auction soon' },
    { id: 'c7', speciesId: 'anchovy',       kg: 58,  port: 'Casablanca', fishermanId: 'ab', hoursAgo: 11, tag: 'Fresh' },
    { id: 'c8', speciesId: 'common-sole',   kg: 14,  port: 'Larache',    fishermanId: 'ml', hoursAgo: 14, tag: 'Premium' },
    { id: 'c9', speciesId: 'albacore',      kg: 28,  port: 'Agadir',     fishermanId: 'yf', hoursAgo: 16, tag: 'Cold water' }
  ].map(c => ({ ...c, createdAt: new Date(now - c.hoursAgo * HOUR).toISOString() }));

  const testimonials = [
    {
      quote: "I used to wait for the wholesaler to tell me the price. Now I check BahriConnect before I even dock and know exactly what my sardines are worth.",
      name: 'Ahmed Bennani', initials: 'AB', detail: 'Fisherman · Casablanca, 16 years at sea'
    },
    {
      quote: "The sea-condition updates changed how I plan trips. I turned back twice when the swell was too strong off Agadir — that is my boat and crew safe.",
      name: 'Youssef El Fassi', initials: 'YF', detail: 'Boat owner · Agadir'
    },
    {
      quote: "My octopus sells the same morning now. The buyers on the app are verified and nearby. It feels like the whole harbour is in my pocket.",
      name: 'Hassan Aït Ali', initials: 'HA', detail: 'Fisherman · Essaouira'
    }
  ];

  const steps = [
    { num: '01', icon: 'i-users', title: 'Create your profile', text: 'Tell us your boat, your port, and the fish you usually land. Takes less than two minutes.' },
    { num: '02', icon: 'i-fish', title: 'Share your catch', text: 'Log weight, species, and a photo right after you dock. Your listing goes live instantly.' },
    { num: '03', icon: 'i-tag', title: 'Connect & sell fair', text: 'Buyers nearby see your catch and make offers. No middlemen, no guesswork on price.' }
  ];

  window.BAHRI_DATA = {
    version: 2,
    country: 'Morocco',
    timezone: 'Africa/Casablanca',
    currency: 'MAD',
    currencySymbol: 'DH',
    locale: 'en-MA',
    species,
    priceHistory,
    ports,
    fishermen,
    catches,
    testimonials,
    steps,
    endpoints: {
      weather: 'https://api.open-meteo.com/v1/forecast',
      marine: 'https://marine-api.open-meteo.com/v1/marine'
    }
  };
})();
