import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  type MapMouseEvent,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Navigation, RotateCcw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { ProjectMapLocation } from '../types.ts';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const INTERNAL_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const AHMEDABAD_CENTER = { lat: 23.0225, lng: 72.5714 };

type MapsViewport = Record<string, unknown>;

interface PlaceSelectEvent extends Event {
  placePrediction?: {
    toPlace: () => {
      id?: string;
      displayName?: string;
      formattedAddress?: string;
      location?: { lat: () => number; lng: () => number };
      viewport?: MapsViewport;
      fetchFields: (opts: { fields: string[] }) => Promise<void>;
    };
  };
}

interface AutocompleteBoxProps {
  onPlacePicked: (loc: ProjectMapLocation, viewport?: MapsViewport) => void;
}

const PlacesAutocompleteBox: React.FC<AutocompleteBoxProps> = ({ onPlacePicked }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const placesLib = useMapsLibrary('places');
  const callbackRef = useRef(onPlacePicked);
  callbackRef.current = onPlacePicked;

  useEffect(() => {
    const container = hostRef.current;
    if (!placesLib || !container) return;

    const PlacesNamespace = placesLib as unknown as {
      PlaceAutocompleteElement?: new (opts?: Record<string, unknown>) => HTMLElement;
    };
    if (!PlacesNamespace.PlaceAutocompleteElement) return;

    let el: HTMLElement;
    try {
      el = new PlacesNamespace.PlaceAutocompleteElement({
        locationBias: { center: AHMEDABAD_CENTER, radius: 40000 },
      });
    } catch {
      el = new PlacesNamespace.PlaceAutocompleteElement();
    }
    el.setAttribute('placeholder', 'Search project address, road, or landmark in Ahmedabad...');
    el.style.width = '100%';
    el.style.display = 'block';

    const handleSelect = async (rawEv: Event) => {
      const ev = rawEv as PlaceSelectEvent;
      if (!ev.placePrediction) return;
      try {
        const place = ev.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['location', 'viewport', 'displayName', 'formattedAddress', 'id'],
        });
        if (!place.location) return;
        const lat = Number(place.location.lat().toFixed(6));
        const lng = Number(place.location.lng().toFixed(6));
        const formatted = place.formattedAddress || place.displayName || `${lat}, ${lng}`;
        callbackRef.current(
          {
            lat,
            lng,
            formatted_address: formatted,
            place_id: place.id || undefined,
          },
          place.viewport
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    };

    el.addEventListener('gmp-select', handleSelect);
    container.innerHTML = '';
    container.appendChild(el);

    return () => {
      el.removeEventListener('gmp-select', handleSelect);
      container.innerHTML = '';
    };
  }, [placesLib]);

  return (
    <div
      ref={hostRef}
      className="w-full min-h-[40px] rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
    />
  );
};

interface InteractiveMapCanvasProps {
  value: ProjectMapLocation | null;
  onChange?: (loc: ProjectMapLocation | null) => void;
  readonly?: boolean;
  heightClass?: string;
}

const MapCanvasInner: React.FC<InteractiveMapCanvasProps> = ({
  value,
  onChange,
  readonly = false,
  heightClass = 'h-72',
}) => {
  const map = useMap();
  const [center, setCenter] = useState<{ lat: number; lng: number }>(
    value ? { lat: value.lat, lng: value.lng } : AHMEDABAD_CENTER
  );

  useEffect(() => {
    if (value) {
      setCenter({ lat: value.lat, lng: value.lng });
      if (map) {
        map.panTo({ lat: value.lat, lng: value.lng });
      }
    }
  }, [value?.lat, value?.lng, map]);

  const handleMapClick = (e: MapMouseEvent) => {
    if (readonly || !onChange || !e.detail.latLng) return;
    const lat = Number(e.detail.latLng.lat.toFixed(6));
    const lng = Number(e.detail.latLng.lng.toFixed(6));
    onChange({
      lat,
      lng,
      formatted_address: value?.formatted_address || `Pinned (${lat}, ${lng})`,
      place_id: value?.place_id,
    });
  };

  const handleMarkerDragEnd = (e: { latLng?: { lat: () => number; lng: () => number } | null }) => {
    if (readonly || !onChange || !e.latLng) return;
    const lat = Number(e.latLng.lat().toFixed(6));
    const lng = Number(e.latLng.lng().toFixed(6));
    onChange({
      lat,
      lng,
      formatted_address: value?.formatted_address || `Pinned (${lat}, ${lng})`,
      place_id: value?.place_id,
    });
  };

  return (
    <div className="space-y-2">
      {!readonly && onChange && (
        <PlacesAutocompleteBox
          onPlacePicked={(loc, viewport) => {
            onChange(loc);
            if (map) {
              if (viewport) {
                map.fitBounds(viewport);
              } else {
                map.panTo({ lat: loc.lat, lng: loc.lng });
                map.setZoom(16);
              }
            }
          }}
        />
      )}

      <div
        className={`w-full ${heightClass} rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-[#1E3349] bg-[#F1F5F9] dark:bg-[#0C141E]`}
      >
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={center}
          defaultZoom={value ? 15 : 12}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          internalUsageAttributionIds={INTERNAL_ATTRIBUTION_IDS}
          onClick={handleMapClick}
          style={{ width: '100%', height: '100%' }}
        >
          {value && (
            <AdvancedMarker
              position={{ lat: value.lat, lng: value.lng }}
              draggable={!readonly}
              onDragEnd={handleMarkerDragEnd}
              title={value.formatted_address || 'Project Location'}
            >
              <Pin background="#16273A" borderColor="#C99B56" glyphColor="#C99B56" />
            </AdvancedMarker>
          )}
        </GoogleMap>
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
                ? 'No Google Map pin saved for this project.'
                : 'Search above or click anywhere on the map to drop the project pin.'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {value && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${value.lat},${value.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
            >
              <Navigation className="h-3 w-3" /> Open Maps <ExternalLink className="h-3 w-3" />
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

interface ProjectMapPickerProps {
  value: ProjectMapLocation | null;
  onChange?: (loc: ProjectMapLocation | null) => void;
  readonly?: boolean;
  heightClass?: string;
}

let cachedRuntimeMapsApiKey: string | null = MAPS_API_KEY || null;

function getInitialMapsApiKey(): string {
  if (cachedRuntimeMapsApiKey) return cachedRuntimeMapsApiKey;
  if (typeof window !== 'undefined') {
    const winCfg = (window as Window & { __SSM_PUBLIC_CONFIG__?: { googleMapsApiKey?: unknown } })
      .__SSM_PUBLIC_CONFIG__;
    if (typeof winCfg?.googleMapsApiKey === 'string' && winCfg.googleMapsApiKey.trim()) {
      cachedRuntimeMapsApiKey = winCfg.googleMapsApiKey.trim();
      return cachedRuntimeMapsApiKey;
    }
  }
  return '';
}

export const ProjectMapPicker: React.FC<ProjectMapPickerProps> = ({
  value,
  onChange,
  readonly = false,
  heightClass = 'h-72',
}) => {
  const [apiKey, setApiKey] = useState<string>(() => getInitialMapsApiKey());
  const [loadingConfig, setLoadingConfig] = useState<boolean>(() => !getInitialMapsApiKey());

  useEffect(() => {
    const existing = getInitialMapsApiKey();
    if (existing) {
      setApiKey(existing);
      setLoadingConfig(false);
      return;
    }

    let cancelled = false;
    fetch('./api/public-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { googleMapsApiKey: '' }))
      .then((data: { googleMapsApiKey?: unknown }) => {
        if (cancelled) return;
        const resolved = typeof data?.googleMapsApiKey === 'string' ? data.googleMapsApiKey.trim() : '';
        if (resolved) {
          cachedRuntimeMapsApiKey = resolved;
        }
        setApiKey(resolved);
      })
      .catch(() => {
        if (cancelled) return;
        setApiKey('');
      })
      .finally(() => {
        if (!cancelled) setLoadingConfig(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (loadingConfig) {
    return (
      <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#0C141E]">
        Loading Google Maps configuration...
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#0C141E]">
        Google Maps API key is not configured. Map selection is currently unavailable.
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={['places']}>
      <MapCanvasInner value={value} onChange={onChange} readonly={readonly} heightClass={heightClass} />
    </APIProvider>
  );
};
