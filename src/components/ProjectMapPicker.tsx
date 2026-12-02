import { CheckCircle2, ExternalLink, Link2, Loader2, MapPin, Navigation, RotateCcw } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { auth } from '../lib/firebase.ts';
import {
  buildGoogleMapsOpenUrl,
  extractGoogleMapsCoordinates,
  isShortGoogleMapsLink,
  isValidLatLng,
  sanitizeSafeHttpUrl,
} from '../lib/googleMapsLink.ts';
import type { ProjectMapLocation } from '../types.ts';

interface ProjectMapPickerProps {
  value: ProjectMapLocation | null;
  onChange?: (loc: ProjectMapLocation | null) => void;
  readonly?: boolean;
  heightClass?: string;
}

export const ProjectMapPicker: React.FC<ProjectMapPickerProps> = ({
  value,
  onChange,
  readonly = false,
}) => {
  const [linkInput, setLinkInput] = useState(value?.maps_url || '');
  const [latInput, setLatInput] = useState(value ? String(value.lat) : '');
  const [lngInput, setLngInput] = useState(value ? String(value.lng) : '');
  const [labelInput, setLabelInput] = useState(value?.formatted_address || '');
  const [resolving, setResolving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setLinkInput(value?.maps_url || '');
    setLatInput(value ? String(value.lat) : '');
    setLngInput(value ? String(value.lng) : '');
    setLabelInput(value?.formatted_address || '');
  }, [value?.lat, value?.lng, value?.formatted_address, value?.maps_url]);

  const applyResolvedCoordinates = (
    lat: number,
    lng: number,
    placeName?: string,
    rawUrl?: string
  ) => {
    const cleanLat = Number(lat.toFixed(6));
    const cleanLng = Number(lng.toFixed(6));
    const safeUrl = sanitizeSafeHttpUrl(rawUrl) || value?.maps_url;
    const nextLabel = (placeName || labelInput || '').trim() || undefined;

    setLatInput(String(cleanLat));
    setLngInput(String(cleanLng));
    if (nextLabel) setLabelInput(nextLabel);

    onChange?.({
      lat: cleanLat,
      lng: cleanLng,
      ...(nextLabel ? { formatted_address: nextLabel } : {}),
      ...(safeUrl ? { maps_url: safeUrl } : {}),
    });
  };

  const resolveLinkNow = async (rawToParse: string) => {
    const trimmed = rawToParse.trim();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!trimmed) {
      setErrorMessage('Paste a Google Maps link or coordinates first.');
      return;
    }

    // 1. Direct client-side extraction for full Google Maps URLs or "lat, lng"
    const direct = extractGoogleMapsCoordinates(trimmed);
    if (direct) {
      applyResolvedCoordinates(
        direct.lat,
        direct.lng,
        direct.placeName,
        sanitizeSafeHttpUrl(trimmed) || direct.normalizedUrl
      );
      setStatusMessage(`Coordinates fetched: ${direct.lat.toFixed(6)}, ${direct.lng.toFixed(6)}`);
      return;
    }

    // 2. Short link expansion via server (maps.app.goo.gl / goo.gl/maps)
    if (isShortGoogleMapsLink(trimmed)) {
      setResolving(true);
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        const res = await fetch('./api/maps/resolve-link', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ url: trimmed }),
        });

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('application/json')) {
          throw new Error('UNSUPPORTED_STATIC_HOST');
        }

        const data = (await res.json()) as {
          lat?: number;
          lng?: number;
          placeName?: string | null;
          resolvedUrl?: string;
          error?: string;
        };

        if (!res.ok || typeof data.lat !== 'number' || typeof data.lng !== 'number') {
          setErrorMessage(
            data.error ||
              'Could not extract coordinates from this short link. Open it in a browser tab and paste the full google.com/maps URL.'
          );
          return;
        }

        applyResolvedCoordinates(
          data.lat,
          data.lng,
          data.placeName || undefined,
          data.resolvedUrl || trimmed
        );
        setStatusMessage(`Coordinates fetched: ${data.lat.toFixed(6)}, ${data.lng.toFixed(6)}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'UNSUPPORTED_STATIC_HOST') {
          setErrorMessage(
            'Short links (maps.app.goo.gl) cannot be expanded automatically on static hosting. Open the link in your browser and paste the full google.com/maps URL from the address bar.'
          );
        } else {
          setErrorMessage(
            'Unable to resolve short link automatically. Open the link in Google Maps and paste the full google.com/maps URL from the address bar.'
          );
        }
      } finally {
        setResolving(false);
      }
      return;
    }

    setErrorMessage(
      'No coordinates found in this link. Please paste a full Google Maps URL containing coordinates (e.g. .../@23.0265,72.5066,17z) or enter Latitude & Longitude directly below.'
    );
  };

  const handleLinkChange = (nextVal: string) => {
    setLinkInput(nextVal);
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmed = nextVal.trim();
    if (!trimmed) return;

    const direct = extractGoogleMapsCoordinates(trimmed);
    if (direct) {
      applyResolvedCoordinates(
        direct.lat,
        direct.lng,
        direct.placeName,
        sanitizeSafeHttpUrl(trimmed) || direct.normalizedUrl
      );
      setStatusMessage(`Coordinates fetched: ${direct.lat.toFixed(6)}, ${direct.lng.toFixed(6)}`);
    } else if (isShortGoogleMapsLink(trimmed)) {
      void resolveLinkNow(trimmed);
    }
  };

  const handleManualCoordsOrLabelChange = (
    nextLatStr: string,
    nextLngStr: string,
    nextLabel: string
  ) => {
    setLatInput(nextLatStr);
    setLngInput(nextLngStr);
    setLabelInput(nextLabel);
    setErrorMessage(null);

    const lat = Number(nextLatStr);
    const lng = Number(nextLngStr);
    if (nextLatStr.trim() && nextLngStr.trim() && isValidLatLng(lat, lng)) {
      const safeUrl = sanitizeSafeHttpUrl(linkInput);
      onChange?.({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        ...(nextLabel.trim() ? { formatted_address: nextLabel.trim() } : {}),
        ...(safeUrl ? { maps_url: safeUrl } : {}),
      });
    } else if (!nextLatStr.trim() && !nextLngStr.trim() && !linkInput.trim()) {
      onChange?.(null);
    }
  };

  const handleClear = () => {
    setLinkInput('');
    setLatInput('');
    setLngInput('');
    setLabelInput('');
    setStatusMessage(null);
    setErrorMessage(null);
    onChange?.(null);
  };

  if (readonly) {
    if (!value) {
      return (
        <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-[#A3A3A3]">
          No Google Map location saved for this project.
        </div>
      );
    }

    const openUrl = buildGoogleMapsOpenUrl(value);
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-4 space-y-3 dark:border-[#1E3349] dark:bg-[#0C141E]/70">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            {value.formatted_address && (
              <div className="text-xs font-semibold text-[#16273A] dark:text-white break-words">
                {value.formatted_address}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#525252] dark:text-[#A3A3A3]">
              <span>
                Latitude:{' '}
                <strong className="font-mono-tabular text-[#16273A] dark:text-white">
                  {value.lat.toFixed(6)}
                </strong>
              </span>
              <span>
                Longitude:{' '}
                <strong className="font-mono-tabular text-[#16273A] dark:text-white">
                  {value.lng.toFixed(6)}
                </strong>
              </span>
            </div>
            {value.maps_url && (
              <div className="text-[11px] text-[#737373] truncate max-w-full" title={value.maps_url}>
                {value.maps_url}
              </div>
            )}
          </div>

          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#16273A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E3349] shrink-0 dark:bg-[#C99B56] dark:text-[#16273A] dark:hover:bg-[#D4AD72]"
          >
            <Navigation className="h-3.5 w-3.5" /> Open in Google Maps <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-4 space-y-3 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
      <div>
        <label className="block text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1">
          Google Maps Location Link
        </label>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={linkInput}
              onChange={(e) => handleLinkChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void resolveLinkNow(linkInput);
                }
              }}
              placeholder="Paste Google Maps link (e.g. https://www.google.com/maps/place/.../@23.0265,72.5066,17z or https://maps.app.goo.gl/...)"
              className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-8 pr-3 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
            />
          </div>
          <button
            type="button"
            disabled={resolving || !linkInput.trim()}
            onClick={() => void resolveLinkNow(linkInput)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#16273A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E3349] disabled:opacity-50 shrink-0 dark:bg-[#C99B56] dark:text-[#16273A] dark:hover:bg-[#D4AD72]"
          >
            {resolving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MapPin className="h-3.5 w-3.5" />
            )}
            {resolving ? 'Fetching...' : 'Fetch Coordinates'}
          </button>
        </div>
        <p className="mt-1 text-[10px] text-[#737373] dark:text-[#A3A3A3]">
          Copy the project URL from Google Maps and paste it above — latitude and longitude will be extracted automatically.
        </p>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1">
            Latitude
          </label>
          <input
            type="number"
            step="any"
            value={latInput}
            onChange={(e) => handleManualCoordsOrLabelChange(e.target.value, lngInput, labelInput)}
            placeholder="e.g. 23.026564"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-mono-tabular text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1">
            Longitude
          </label>
          <input
            type="number"
            step="any"
            value={lngInput}
            onChange={(e) => handleManualCoordsOrLabelChange(latInput, e.target.value, labelInput)}
            placeholder="e.g. 72.506642"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-mono-tabular text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1">
            Location Label / Address (Optional)
          </label>
          <input
            type="text"
            value={labelInput}
            onChange={(e) => handleManualCoordsOrLabelChange(latInput, lngInput, e.target.value)}
            placeholder="Auto-filled from link or type address landmark"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
          />
        </div>
      </div>

      {(value || linkInput.trim()) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
          <div className="flex items-center gap-1.5 text-[#525252] dark:text-[#A3A3A3]">
            <MapPin className="h-3.5 w-3.5 text-[#C99B56]" />
            {value ? (
              <span>
                Saved coordinates:{' '}
                <span className="font-mono-tabular font-semibold text-[#16273A] dark:text-white">
                  {value.lat.toFixed(6)}, {value.lng.toFixed(6)}
                </span>
              </span>
            ) : (
              <span>Coordinates not yet extracted.</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {value && (
              <a
                href={buildGoogleMapsOpenUrl(value)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
              >
                <Navigation className="h-3 w-3" /> Open in Google Maps <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-medium hover:bg-white dark:border-[#1E3349] dark:hover:bg-[#1A2C40]"
            >
              <RotateCcw className="h-3 w-3" /> Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
