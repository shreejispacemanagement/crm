import type { ProjectMapLocation } from '../types.ts';

export interface ParsedGoogleMapsCoordinates {
  lat: number;
  lng: number;
  placeName?: string;
  normalizedUrl?: string;
}

const SHORT_MAPS_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.co']);

const ALLOWED_GOOGLE_MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'g.co',
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.co.in',
  'www.google.co.in',
  'maps.google.co.in',
]);

export function sanitizeSafeHttpUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    return parsed.toString().slice(0, 1000);
  } catch {
    return undefined;
  }
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export function isAllowedGoogleMapsUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (!ALLOWED_GOOGLE_MAPS_HOSTS.has(host)) return false;
    if (host === 'goo.gl' && !u.pathname.startsWith('/maps')) return false;
    if (host === 'g.co' && !u.pathname.startsWith('/maps') && !u.pathname.startsWith('/kgs')) return false;
    if (
      (host === 'google.com' ||
        host === 'www.google.com' ||
        host === 'google.co.in' ||
        host === 'www.google.co.in') &&
      !u.pathname.startsWith('/maps')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isShortGoogleMapsLink(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (!SHORT_MAPS_HOSTS.has(host)) return false;
    if (host === 'goo.gl') return u.pathname.startsWith('/maps');
    if (host === 'g.co') return u.pathname.startsWith('/maps') || u.pathname.startsWith('/kgs');
    return true;
  } catch {
    return false;
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function extractPlaceNameFromUrl(urlStr: string): string | undefined {
  try {
    const u = new URL(urlStr);
    const placeMatch = u.pathname.match(/\/maps\/place\/([^/@]+)/i);
    if (placeMatch && placeMatch[1]) {
      const cleaned = safeDecode(placeMatch[1].replace(/\+/g, ' ')).trim();
      if (cleaned && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(cleaned)) {
        return cleaned.slice(0, 200);
      }
    }
    const qParam = u.searchParams.get('q') || u.searchParams.get('query');
    if (qParam) {
      const cleaned = qParam.replace(/^loc:/i, '').trim();
      if (cleaned && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(cleaned)) {
        return cleaned.slice(0, 200);
      }
    }
  } catch {
    // ignore non-URL strings
  }
  return undefined;
}

export function extractGoogleMapsCoordinates(rawInput: string): ParsedGoogleMapsCoordinates | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  // 1. Direct coordinate pair input: "23.02692, 72.50604"
  const rawCoordMatch = raw.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (rawCoordMatch) {
    const lat = Number(rawCoordMatch[1]);
    const lng = Number(rawCoordMatch[2]);
    if (isValidLatLng(lat, lng)) {
      const cLat = Number(lat.toFixed(6));
      const cLng = Number(lng.toFixed(6));
      return {
        lat: cLat,
        lng: cLng,
        normalizedUrl: `https://www.google.com/maps/search/?api=1&query=${cLat},${cLng}`,
      };
    }
  }

  // Normalize escaped/encoded forms from pasted URLs or Google HTML metadata
  const candidates = [
    raw,
    safeDecode(raw),
    raw.replace(/\\u0026/gi, '&').replace(/\\\//g, '/'),
  ];

  const patterns: RegExp[] = [
    // Exact entity pin in Google Maps URLs (!8m2!3dLAT!4dLNG)
    /!8m2!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/g,
    // General !3dLAT!4dLNG data pin
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/g,
    // Viewport center /@LAT,LNG
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/g,
    // Query parameters (?q=LAT,LNG, ?query=LAT,LNG, ?ll=LAT,LNG, ?center=LAT,LNG, ?destination=LAT,LNG)
    /[?&](?:q|query|ll|sll|center|destination)=(?:loc:)?\s*(-?\d{1,2}\.\d+)\s*[,+\s]\s*(-?\d{1,3}\.\d+)/gi,
    // /maps/search/LAT,+LNG or /maps/dir//LAT,LNG
    /\/(?:search|dir)\/(?:[^/]*\/)?(-?\d{1,2}\.\d+)\s*,\s*\+?(-?\d{1,3}\.\d+)/gi,
  ];

  const safeUrl = sanitizeSafeHttpUrl(raw);
  const placeName = safeUrl ? extractPlaceNameFromUrl(safeUrl) : undefined;

  for (const text of candidates) {
    for (const regex of patterns) {
      regex.lastIndex = 0;
      const matches = Array.from(text.matchAll(regex));
      // For !3d...!4d... take the last match when multiple exist (selected place pin)
      const chosen = matches.length > 0 ? matches[matches.length - 1] : null;
      if (!chosen) continue;
      const lat = Number(chosen[1]);
      const lng = Number(chosen[2]);
      if (isValidLatLng(lat, lng)) {
        return {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          ...(placeName ? { placeName } : {}),
          ...(safeUrl ? { normalizedUrl: safeUrl } : {}),
        };
      }
    }
  }

  return null;
}

export function buildGoogleMapsOpenUrl(loc: ProjectMapLocation): string {
  const safeSaved = sanitizeSafeHttpUrl(loc.maps_url);
  if (safeSaved) return safeSaved;
  return `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`;
}
