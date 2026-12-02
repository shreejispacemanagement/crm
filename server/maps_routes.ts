import { type NextFunction, type Request, type Response, Router } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import {
  extractGoogleMapsCoordinates,
  isAllowedGoogleMapsUrl,
} from '../src/lib/googleMapsLink.ts';

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadProjectId(): string | null {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw.projectId;
  } catch {
    return null;
  }
}

function getFirebaseAdminAuth() {
  const projectId = loadProjectId();
  if (!projectId) {
    throw new Error('Firebase project is not configured.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

async function requireFirebaseToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
    if (!decoded.email || decoded.email_verified !== true) {
      res.status(403).json({ error: 'Verified email required.' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase session token.' });
  }
}

async function resolveAllowlistedGoogleMapsRedirects(startUrl: string): Promise<{
  finalUrl: string;
  bodyText: string;
}> {
  let currentUrl = startUrl;
  const maxHops = 6;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    if (!isAllowedGoogleMapsUrl(currentUrl)) {
      throw new Error('Only official Google Maps URLs are allowed.');
    }

    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SSM-CRM/1.0)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(7000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      if (!isAllowedGoogleMapsUrl(nextUrl)) {
        throw new Error('Redirect target is not an allowed Google Maps URL.');
      }
      currentUrl = nextUrl;
      continue;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    let bodyText = '';
    if (contentType.includes('text/html') || contentType.includes('text/plain')) {
      const rawText = await res.text();
      bodyText = rawText.slice(0, 512 * 1024);
    }
    return { finalUrl: currentUrl, bodyText };
  }

  return { finalUrl: currentUrl, bodyText: '' };
}

export const mapsRouter = Router();

mapsRouter.post('/resolve-link', requireFirebaseToken, async (req, res) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2000) {
      res.status(400).json({ error: 'Please provide a valid Google Maps link.' });
      return;
    }

    // Fast path: full URL already contains coordinates
    const direct = extractGoogleMapsCoordinates(rawUrl);
    if (direct) {
      res.json({
        resolvedUrl: direct.normalizedUrl || rawUrl,
        lat: direct.lat,
        lng: direct.lng,
        placeName: direct.placeName || null,
      });
      return;
    }

    if (!isAllowedGoogleMapsUrl(rawUrl)) {
      res.status(400).json({
        error: 'Only official Google Maps links (google.com/maps, maps.google.com, maps.app.goo.gl, goo.gl/maps) are supported.',
      });
      return;
    }

    const { finalUrl, bodyText } = await resolveAllowlistedGoogleMapsRedirects(rawUrl);

    let parsed = extractGoogleMapsCoordinates(finalUrl);
    if (!parsed && bodyText) {
      // Check canonical / og:url meta tags first
      const metaMatches = [
        bodyText.match(/property=["']og:url["'][^>]*content=["']([^"']+)["']/i)?.[1],
        bodyText.match(/content=["']([^"']+)["'][^>]*property=["']og:url["']/i)?.[1],
        bodyText.match(/rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1],
      ].filter((x): x is string => Boolean(x));

      for (const metaUrl of metaMatches) {
        parsed = extractGoogleMapsCoordinates(metaUrl);
        if (parsed) break;
      }

      // Fallback: inspect Google Maps static embed / initialization coordinates in HTML
      if (!parsed) {
        const htmlMatches = [
          bodyText.match(/!8m2!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/),
          bodyText.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/),
          bodyText.match(/center=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i),
          bodyText.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/),
        ].find(Boolean);

        if (htmlMatches) {
          const synthetic = `@${htmlMatches[1]},${htmlMatches[2]}`;
          parsed = extractGoogleMapsCoordinates(synthetic);
        }
      }
    }

    if (!parsed) {
      res.status(422).json({
        error:
          'Could not extract coordinates from this Google Maps link. Open the link in your browser and paste the full google.com/maps URL from the address bar.',
        resolvedUrl: finalUrl,
      });
      return;
    }

    res.json({
      resolvedUrl: finalUrl,
      lat: parsed.lat,
      lng: parsed.lng,
      placeName: parsed.placeName || null,
    });
  } catch (err) {
    res.status(400).json({
      error: (err as Error).message || 'Unable to resolve Google Maps link.',
    });
  }
});
