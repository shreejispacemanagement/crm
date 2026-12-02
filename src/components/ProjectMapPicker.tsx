import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, ExternalLink, Loader2, MapPin, Navigation, RotateCcw, Search } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { ProjectMapLocation } from '../types.ts';

const AHMEDABAD_CENTER = { lat: 23.0225, lng: 72.5714 };
const METRO_BIAS_CENTER = { lat: 23.08, lng: 72.58 };
// Covers Ahmedabad & Gandhinagar metropolitan region (Bopal, Shela, Sanand, Nikol, Adalaj, GIFT City, Gandhinagar Sectors)
const AHMEDABAD_GANDHINAGAR_BOUNDS = {
  minLat: 22.82,
  maxLat: 23.38,
  minLng: 72.28,
  maxLng: 72.88,
};

function isWithinAhmedabadGandhinagar(lat: number, lng: number): boolean {
  return (
    lat >= AHMEDABAD_GANDHINAGAR_BOUNDS.minLat &&
    lat <= AHMEDABAD_GANDHINAGAR_BOUNDS.maxLat &&
    lng >= AHMEDABAD_GANDHINAGAR_BOUNDS.minLng &&
    lng <= AHMEDABAD_GANDHINAGAR_BOUNDS.maxLng
  );
}

interface SearchSuggestion {
  id: string;
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
  osmKey?: string;
}

const createBrandPinIcon = () =>
  L.divIcon({
    className: 'ssm-map-pin-icon',
    html: `<div class="w-[30px] h-[38px] flex items-center justify-center drop-shadow-md cursor-pointer">
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14 1C6.82 1 1 6.82 1 14C1 24 14 34.5 14 34.5C14 34.5 27 24 27 14C27 6.82 21.18 1 14 1Z" fill="#16273A" stroke="#C99B56" stroke-width="2"/>
        <circle cx="14" cy="14" r="5" fill="#C99B56"/>
      </svg>
    </div>`,
    iconSize: [30, 38],
    iconAnchor: [15, 37],
  });

function parseCoordinateInput(raw: string): { lat: number; lng: number } | null {
  const match = raw.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

function dedupeSuggestions(items: SearchSuggestion[]): SearchSuggestion[] {
  const seen = new Set<string>();
  const out: SearchSuggestion[] = [];
  for (const item of items) {
    const key = `${item.label.toLowerCase()}::${(item.sublabel || '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 8) break;
  }
  return out;
}

async function searchPlacesFree(queryText: string, signal: AbortSignal): Promise<SearchSuggestion[]> {
  const coordMatch = parseCoordinateInput(queryText);
  if (coordMatch) {
    return [
      {
        id: `coord_${coordMatch.lat}_${coordMatch.lng}`,
        label: `Coordinates: ${coordMatch.lat.toFixed(5)}, ${coordMatch.lng.toFixed(5)}`,
        sublabel: 'Jump directly to latitude & longitude',
        lat: coordMatch.lat,
        lng: coordMatch.lng,
      },
    ];
  }

  const bboxStr = `${AHMEDABAD_GANDHINAGAR_BOUNDS.minLng},${AHMEDABAD_GANDHINAGAR_BOUNDS.minLat},${AHMEDABAD_GANDHINAGAR_BOUNDS.maxLng},${AHMEDABAD_GANDHINAGAR_BOUNDS.maxLat}`;

  // Primary: Photon restricted strictly to Ahmedabad & Gandhinagar bbox (no API key required)
  try {
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      queryText
    )}&bbox=${bboxStr}&lat=${METRO_BIAS_CENTER.lat}&lon=${METRO_BIAS_CENTER.lng}&limit=12&lang=en`;
    const res = await fetch(photonUrl, { signal });
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            osm_id?: number | string;
            osm_type?: string;
            name?: string;
            street?: string;
            housenumber?: string;
            suburb?: string;
            district?: string;
            city?: string;
            state?: string;
            country?: string;
          };
        }>;
      };
      const items: SearchSuggestion[] = [];
      for (const feat of json.features || []) {
        const coords = feat.geometry?.coordinates;
        const p = feat.properties || {};
        if (!coords || coords.length < 2) continue;
        const lng = Number(Number(coords[0]).toFixed(6));
        const lat = Number(Number(coords[1]).toFixed(6));
        if (!isWithinAhmedabadGandhinagar(lat, lng)) continue;
        const primaryParts = [p.name, [p.housenumber, p.street].filter(Boolean).join(' ')].filter(Boolean);
        const secondaryParts = [p.suburb, p.district, p.city, p.state].filter(Boolean);
        const label = Array.from(new Set(primaryParts)).join(', ') || secondaryParts[0] || `${lat}, ${lng}`;
        const sublabel = Array.from(new Set(secondaryParts)).join(', ');
        items.push({
          id: `ph_${p.osm_type || 'n'}_${p.osm_id || `${lat}_${lng}`}_${items.length}`,
          label,
          sublabel: sublabel || undefined,
          lat,
          lng,
          osmKey: p.osm_id ? `osm:${p.osm_type || 'N'}:${p.osm_id}` : undefined,
        });
      }
      const deduped = dedupeSuggestions(items);
      if (deduped.length > 0) return deduped;
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  // Fallback: OpenStreetMap Nominatim bounded strictly to Ahmedabad & Gandhinagar (India)
  try {
    const viewbox = `${AHMEDABAD_GANDHINAGAR_BOUNDS.minLng},${AHMEDABAD_GANDHINAGAR_BOUNDS.maxLat},${AHMEDABAD_GANDHINAGAR_BOUNDS.maxLng},${AHMEDABAD_GANDHINAGAR_BOUNDS.minLat}`;
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      queryText
    )}&viewbox=${viewbox}&bounded=1&countrycodes=in&limit=10&addressdetails=1`;
    const nomRes = await fetch(nomUrl, { signal });
    if (!nomRes.ok) return [];
    const nomData = (await nomRes.json()) as Array<{
      place_id?: number;
      osm_type?: string;
      osm_id?: number;
      display_name?: string;
      lat?: string;
      lon?: string;
    }>;
    const filtered = (nomData || [])
      .map((row, idx) => {
        const lat = Number(Number(row.lat).toFixed(6));
        const lng = Number(Number(row.lon).toFixed(6));
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isWithinAhmedabadGandhinagar(lat, lng)) {
          return null;
        }
        const full = (row.display_name || '').trim();
        const [first, ...rest] = full.split(',').map((s) => s.trim());
        return {
          id: `nom_${row.place_id || idx}`,
          label: first || `${lat}, ${lng}`,
          sublabel: rest.join(', ') || undefined,
          lat,
          lng,
          osmKey: row.osm_id ? `osm:${row.osm_type || 'N'}:${row.osm_id}` : undefined,
        } as SearchSuggestion;
      })
      .filter((x): x is SearchSuggestion => Boolean(x));
    return dedupeSuggestions(filtered);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return [];
  }
}

async function reverseGeocodeFree(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`
    );
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          properties?: {
            name?: string;
            street?: string;
            suburb?: string;
            district?: string;
            city?: string;
            state?: string;
          };
        }>;
      };
      const p = json.features?.[0]?.properties;
      if (p) {
        const parts = Array.from(
          new Set([p.name, p.street, p.suburb, p.district, p.city, p.state].filter(Boolean))
        );
        if (parts.length > 0) return parts.join(', ');
      }
    }
  } catch {
    // fallback below
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
    );
    if (res.ok) {
      const data = (await res.json()) as { display_name?: string };
      if (data.display_name) return data.display_name;
    }
  } catch {
    // ignore reverse geocode errors
  }

  return null;
}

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
  heightClass = 'h-72',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const reverseReqIdRef = useRef(0);

  onChangeRef.current = onChange;
  valueRef.current = value;

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [locatingMe, setLocatingMe] = useState(false);

  const commitPinCoordinates = async (lat: number, lng: number, presetAddress?: string, placeId?: string) => {
    if (!onChangeRef.current) return;
    const reqId = ++reverseReqIdRef.current;
    const cleanLat = Number(lat.toFixed(6));
    const cleanLng = Number(lng.toFixed(6));
    const fallbackAddr = presetAddress || `Pinned (${cleanLat.toFixed(5)}, ${cleanLng.toFixed(5)})`;

    onChangeRef.current({
      lat: cleanLat,
      lng: cleanLng,
      formatted_address: fallbackAddr,
      place_id: placeId,
    });

    if (!presetAddress) {
      const resolved = await reverseGeocodeFree(cleanLat, cleanLng);
      if (resolved && reqId === reverseReqIdRef.current && onChangeRef.current) {
        onChangeRef.current({
          lat: cleanLat,
          lng: cleanLng,
          formatted_address: resolved,
          place_id: placeId,
        });
      }
    }
  };

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const initial = valueRef.current;
    const startCenter: [number, number] = initial
      ? [initial.lat, initial.lng]
      : [AHMEDABAD_CENTER.lat, AHMEDABAD_CENTER.lng];

    const map = L.map(el, {
      center: startCenter,
      zoom: initial ? 15 : 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    if (!readonly) {
      map.on('click', (ev: L.LeafletMouseEvent) => {
        void commitPinCoordinates(ev.latlng.lat, ev.latlng.lng);
      });
    }

    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(el);
    const timer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.clearTimeout(timer);
      resizeObserver.disconnect();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [readonly]);

  // Sync marker & map view when `value` changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!value) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const latLng: [number, number] = [value.lat, value.lng];

    if (!markerRef.current) {
      const marker = L.marker(latLng, {
        icon: createBrandPinIcon(),
        draggable: !readonly,
      }).addTo(map);

      if (!readonly) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          void commitPinCoordinates(pos.lat, pos.lng);
        });
      }
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng(latLng);
    }

    map.panTo(latLng, { animate: true });
    if (map.getZoom() < 14) {
      map.setZoom(15);
    }
  }, [value?.lat, value?.lng, readonly]);

  // Debounced address search via OpenStreetMap Photon / Nominatim (no API key)
  useEffect(() => {
    if (readonly) return;
    const q = searchQuery.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const results = await searchPlacesFree(q, controller.signal);
        setSuggestions(results);
        setShowSuggestions(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSuggestions([]);
          setSearchError('Search temporarily unavailable. Click directly on the map to drop a pin.');
        }
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, readonly]);

  const handleSelectSuggestion = (item: SearchSuggestion) => {
    const fullAddress = item.sublabel ? `${item.label}, ${item.sublabel}` : item.label;
    setSearchQuery(item.label);
    setShowSuggestions(false);
    setSuggestions([]);
    if (mapRef.current) {
      mapRef.current.setView([item.lat, item.lng], 16);
    }
    void commitPinCoordinates(item.lat, item.lng, fullAddress, item.osmKey);
  };

  const handleUseCurrentLocation = () => {
    if (readonly || typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocatingMe(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingMe(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (mapRef.current) {
          mapRef.current.setView([lat, lng], 16);
        }
        void commitPinCoordinates(lat, lng);
      },
      () => {
        setLocatingMe(false);
        setSearchError('Location permission denied or unavailable.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="space-y-2">
      {!readonly && onChange && (
        <div className="relative z-20">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => {
                  if (suggestions.length > 0) setShowSuggestions(true);
                }}
                onBlur={() => {
                  window.setTimeout(() => setShowSuggestions(false), 180);
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (suggestions.length > 0) {
                      handleSelectSuggestion(suggestions[0]);
                    }
                  }
                }}
                placeholder="Search Ahmedabad / Gandhinagar area, road, landmark, or paste lat, lng..."
                className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-8 pr-8 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
              />
              {searching && (
                <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#C99B56]" />
              )}
            </div>

            {typeof navigator !== 'undefined' && 'geolocation' in navigator && (
              <button
                type="button"
                onClick={handleUseCurrentLocation}
                disabled={locatingMe}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-[11px] font-semibold text-[#16273A] hover:bg-[#F8FAFC] disabled:opacity-60 dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white dark:hover:bg-[#1A2C40]"
              >
                {locatingMe ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C99B56]" />
                ) : (
                  <Crosshair className="h-3.5 w-3.5 text-[#C99B56]" />
                )}
                Current Location
              </button>
            )}
          </div>

          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1 max-h-56 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white shadow-lg dark:border-[#1E3349] dark:bg-[#121E2C]">
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onMouseDown={(ev) => {
                    ev.preventDefault();
                    handleSelectSuggestion(s);
                  }}
                  className="w-full flex items-start gap-2 border-b border-[#F1F5F9] px-3 py-2 text-left text-xs hover:bg-[#FBF6EE] last:border-b-0 dark:border-[#1E3349] dark:hover:bg-[#1A2C40]"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C99B56]" />
                  <div className="min-w-0">
                    <div className="font-semibold text-[#16273A] dark:text-white truncate">{s.label}</div>
                    {s.sublabel && (
                      <div className="text-[11px] text-[#737373] dark:text-[#A3A3A3] truncate">{s.sublabel}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {showSuggestions && !searching && searchQuery.trim().length >= 3 && suggestions.length === 0 && !searchError && (
            <div className="absolute left-0 right-0 top-full mt-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-[11px] text-[#737373] shadow-lg dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-[#A3A3A3]">
              No matching location found in Ahmedabad &amp; Gandhinagar. Try a nearby road/area name or click directly on the map.
            </div>
          )}

          {searchError && (
            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{searchError}</p>
          )}
        </div>
      )}

      <div
        className={`relative z-0 isolate w-full ${heightClass} rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-[#1E3349] bg-[#F1F5F9] dark:bg-[#0C141E]`}
      >
        <div ref={containerRef} className="w-full h-full" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525252] dark:text-[#A3A3A3]">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C99B56]" />
          {value ? (
            <span className="truncate">
              {value.formatted_address ? `${value.formatted_address} · ` : ''}
              <span className="font-mono-tabular">
                {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
              </span>
            </span>
          ) : (
            <span>
              {readonly
                ? 'No map pin saved for this project.'
                : 'Search above or click anywhere on the map to drop the project pin (drag pin to fine-tune).'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {value && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${value.lat}&mlon=${value.lng}#map=16/${value.lat}/${value.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
            >
              <Navigation className="h-3 w-3" /> Open Map <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {!readonly && value && onChange && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-medium hover:bg-[#F8FAFC] dark:border-[#1E3349] dark:hover:bg-[#1A2C40]"
            >
              <RotateCcw className="h-3 w-3" /> Clear Pin
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
