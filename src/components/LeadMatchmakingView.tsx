import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  Check,
  ExternalLink,
  Home,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, formatBudgetRange, formatINR, getSubtypeAreaMode } from '../lib/api.ts';
import type {
  LeadMatchmakingResponse,
  ProjectMatchResult,
  PropertyMatchResult,
} from '../lib/matchmakingService.ts';
import type { LeadRecord, LeadShortlistItem } from '../types.ts';

interface LeadMatchmakingViewProps {
  lead: LeadRecord;
  initialShortlist?: LeadShortlistItem[];
  canEditShortlist: boolean;
  onShortlistChanged?: (shortlist: LeadShortlistItem[]) => void;
  onEditRequirement?: () => void;
  onOpenProperty?: (propertyId: string) => void;
  onOpenProject?: (projectId: string) => void;
}

export const LeadMatchmakingView: React.FC<LeadMatchmakingViewProps> = ({
  lead,
  initialShortlist = [],
  canEditShortlist,
  onShortlistChanged,
  onEditRequirement,
  onOpenProperty,
  onOpenProject,
}) => {
  const [tolerancePct, setTolerancePct] = useState<number>(15);
  const [strictLocality, setStrictLocality] = useState<boolean>(lead.localities.length > 0);
  const [includeOnHold, setIncludeOnHold] = useState<boolean>(false);
  const [includeNearMatches, setIncludeNearMatches] = useState<boolean>(true);
  const [scopeTab, setScopeTab] = useState<'all' | 'properties' | 'projects'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [matchesData, setMatchesData] = useState<LeadMatchmakingResponse | null>(null);
  const [shortlist, setShortlist] = useState<LeadShortlistItem[]>(initialShortlist);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyEntityKey, setBusyEntityKey] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const onShortlistChangedRef = useRef(onShortlistChanged);
  useEffect(() => {
    onShortlistChangedRef.current = onShortlistChanged;
  }, [onShortlistChanged]);

  useEffect(() => {
    setShortlist(initialShortlist);
  }, [initialShortlist]);

  useEffect(() => {
    setStrictLocality(lead.localities.length > 0);
  }, [lead.id, lead.localities.length]);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        tolerancePct: String(tolerancePct),
        strictLocality: String(strictLocality),
        includeOnHold: String(includeOnHold),
        includeNearMatches: String(includeNearMatches),
      });
      const res = await apiFetch<{
        lead: LeadRecord;
        matches: LeadMatchmakingResponse;
        shortlist: LeadShortlistItem[];
      }>(`/api/leads/${lead.id}/matches?${qs.toString()}`);
      setMatchesData(res.matches);
      setShortlist(res.shortlist);
      onShortlistChangedRef.current?.(res.shortlist);
    } catch (err) {
      setError((err as Error).message || 'Unable to evaluate matching inventory.');
    } finally {
      setLoading(false);
    }
  }, [lead.id, tolerancePct, strictLocality, includeOnHold, includeNearMatches]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const shortlistByKey = useMemo(() => {
    const map = new Map<string, LeadShortlistItem>();
    for (const item of shortlist) {
      map.set(`${item.item_type}:${item.entity_id}`, item);
    }
    return map;
  }, [shortlist]);

  const filteredProperties = useMemo(() => {
    if (!matchesData) return [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return matchesData.propertyMatches;
    return matchesData.propertyMatches.filter((m) => {
      const p = m.property;
      const hay = `${p.property_code} ${p.project_name} ${p.project_code} ${p.unit_number} ${p.block || ''} ${p.locality} ${p.property_subtype} ${p.bhk_config || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [matchesData, searchTerm]);

  const filteredProjects = useMemo(() => {
    if (!matchesData) return [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return matchesData.projectMatches;
    return matchesData.projectMatches.filter((m) => {
      const pr = m.project;
      const hay = `${pr.project_code} ${pr.project_name} ${pr.developer_name} ${pr.locality} ${pr.property_subtype}`.toLowerCase();
      return hay.includes(q);
    });
  }, [matchesData, searchTerm]);

  const handleTogglePropertyShortlist = async (m: PropertyMatchResult) => {
    if (!canEditShortlist) return;
    const key = `property:${m.property.id}`;
    const existing = shortlistByKey.get(key);
    setBusyEntityKey(key);
    setError(null);
    try {
      if (existing) {
        const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
          `/api/leads/${lead.id}/shortlist/${existing.id}`,
          { method: 'DELETE' }
        );
        setShortlist(res.shortlist);
        onShortlistChanged?.(res.shortlist);
      } else {
        const p = m.property;
        const unitLabel = p.block ? `${p.block} · Unit ${p.unit_number}` : `Unit ${p.unit_number}`;
        const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
          `/api/leads/${lead.id}/shortlist`,
          {
            method: 'POST',
            body: JSON.stringify({
              item_type: 'property',
              entity_id: p.id,
              entity_code: p.property_code,
              title: `${p.project_name} · ${unitLabel}`,
              subtitle: `${p.transaction_type} · ${p.property_subtype}${p.bhk_config ? ` · ${p.bhk_config}` : ''}`,
              project_id: p.project_id,
              locality: p.locality,
              match_tier: m.tier,
              matched_criteria: m.matchedCriteria,
              missed_criteria: [...m.nearCriteria, ...m.missedCriteria],
              display_price: m.effectivePrice,
            }),
          }
        );
        setShortlist(res.shortlist);
        onShortlistChanged?.(res.shortlist);
      }
    } catch (err) {
      setError((err as Error).message || 'Unable to update shortlist.');
    } finally {
      setBusyEntityKey(null);
    }
  };

  const handleToggleProjectShortlist = async (m: ProjectMatchResult) => {
    if (!canEditShortlist) return;
    const key = `project:${m.project.id}`;
    const existing = shortlistByKey.get(key);
    setBusyEntityKey(key);
    setError(null);
    try {
      if (existing) {
        const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
          `/api/leads/${lead.id}/shortlist/${existing.id}`,
          { method: 'DELETE' }
        );
        setShortlist(res.shortlist);
        onShortlistChanged?.(res.shortlist);
      } else {
        const pr = m.project;
        const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
          `/api/leads/${lead.id}/shortlist`,
          {
            method: 'POST',
            body: JSON.stringify({
              item_type: 'project',
              entity_id: pr.id,
              entity_code: pr.project_code,
              title: pr.project_name,
              subtitle: `${pr.developer_name} · ${pr.property_subtype}`,
              project_id: pr.id,
              locality: pr.locality,
              match_tier: m.tier,
              matched_criteria: m.matchedCriteria,
              missed_criteria: [...m.nearCriteria, ...m.missedCriteria],
              display_price: m.priceMin,
            }),
          }
        );
        setShortlist(res.shortlist);
        onShortlistChanged?.(res.shortlist);
      }
    } catch (err) {
      setError((err as Error).message || 'Unable to update shortlist.');
    } finally {
      setBusyEntityKey(null);
    }
  };

  const handleRemoveShortlistItem = async (item: LeadShortlistItem) => {
    if (!canEditShortlist) return;
    setBusyEntityKey(`shortlist:${item.id}`);
    setError(null);
    try {
      const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
        `/api/leads/${lead.id}/shortlist/${item.id}`,
        { method: 'DELETE' }
      );
      setShortlist(res.shortlist);
      onShortlistChanged?.(res.shortlist);
    } catch (err) {
      setError((err as Error).message || 'Unable to remove shortlisted option.');
    } finally {
      setBusyEntityKey(null);
    }
  };

  const handleSaveNote = async (item: LeadShortlistItem) => {
    if (!canEditShortlist) return;
    setBusyEntityKey(`note:${item.id}`);
    setError(null);
    try {
      const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
        `/api/leads/${lead.id}/shortlist/${item.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ consultant_notes: noteDraft.trim() || null }),
        }
      );
      setShortlist(res.shortlist);
      onShortlistChanged?.(res.shortlist);
      setEditingNoteId(null);
      setNoteDraft('');
    } catch (err) {
      setError((err as Error).message || 'Unable to save note.');
    } finally {
      setBusyEntityKey(null);
    }
  };

  const handleMoveShortlistItem = async (idx: number, direction: -1 | 1) => {
    if (!canEditShortlist) return;
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= shortlist.length) return;
    const reordered = [...shortlist];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, moved);
    setShortlist(reordered);
    try {
      const res = await apiFetch<{ shortlist: LeadShortlistItem[] }>(
        `/api/leads/${lead.id}/shortlist`,
        {
          method: 'PATCH',
          body: JSON.stringify({ orderedIds: reordered.map((x) => x.id) }),
        }
      );
      setShortlist(res.shortlist);
      onShortlistChanged?.(res.shortlist);
    } catch (err) {
      setError((err as Error).message || 'Unable to reorder shortlist.');
    }
  };

  const areaMode = getSubtypeAreaMode(lead.property_subtype);
  const requirementAreaText = useMemo(() => {
    if (areaMode === 'plot_and_construction') {
      const parts: string[] = [];
      if (lead.min_plot_area || lead.max_plot_area) {
        parts.push(`Plot ${lead.min_plot_area ?? '—'}–${lead.max_plot_area ?? '—'} ${lead.area_unit || ''}`);
      }
      if (lead.min_construction_area || lead.max_construction_area) {
        parts.push(
          `Const. ${lead.min_construction_area ?? '—'}–${lead.max_construction_area ?? '—'} ${lead.area_unit || ''}`
        );
      }
      return parts.join(' · ') || 'Any Area';
    }
    if (areaMode === 'plot_only') {
      const lo = lead.min_plot_area ?? lead.min_area;
      const hi = lead.max_plot_area ?? lead.max_area;
      return lo || hi ? `Plot ${lo ?? '—'}–${hi ?? '—'} ${lead.area_unit || ''}` : 'Any Area';
    }
    return lead.min_area || lead.max_area
      ? `${lead.min_area ?? '—'}–${lead.max_area ?? '—'} ${lead.area_unit || 'Sq. Ft.'}`
      : 'Any Area';
  }, [areaMode, lead]);

  const showProperties = scopeTab === 'all' || scopeTab === 'properties';
  const showProjects = scopeTab === 'all' || scopeTab === 'projects';
  const totalMatchedCount = filteredProperties.length + filteredProjects.length;
  const exactTotalCount =
    filteredProperties.filter((m) => m.tier === 'exact').length +
    filteredProjects.filter((m) => m.tier === 'exact').length;

  const shortlistedPropCount = shortlist.filter((s) => s.item_type === 'property').length;
  const shortlistedProjCount = shortlist.filter((s) => s.item_type === 'project').length;

  return (
    <div className="space-y-4">
      {/* Lead Requirement Snapshot Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#1E3349]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#C99B56]" />
            <h2 className="text-sm font-semibold text-[#16273A] dark:text-white">
              Requirement Matchmaking · {lead.customer_name}
            </h2>
            <span className="font-mono-tabular text-xs font-semibold text-[#C99B56]">{lead.lead_code}</span>
          </div>
          <div className="flex items-center gap-2">
            {onEditRequirement && (
              <button
                type="button"
                onClick={onEditRequirement}
                className="rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-white dark:hover:bg-[#1A2C40]"
              >
                Adjust Requirement
              </button>
            )}
            <button
              type="button"
              onClick={loadMatches}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16273A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#20364F] disabled:opacity-50 dark:bg-[#C99B56] dark:text-[#16273A]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Matches
            </button>
          </div>
        </div>

        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <dt className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">Type &amp; Transaction</dt>
            <dd className="font-medium text-[#16273A] dark:text-white mt-0.5">
              {lead.property_type} · {lead.property_subtype} · {lead.transaction_type}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">Localities</dt>
            <dd className="font-medium text-[#16273A] dark:text-white mt-0.5 truncate" title={lead.localities.join(', ')}>
              {lead.localities.length > 0 ? lead.localities.join(' · ') : 'Any Locality'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">Budget (INR)</dt>
            <dd className="font-mono-tabular font-semibold text-[#16273A] dark:text-white mt-0.5">
              {lead.budget_from || lead.budget_to ? formatBudgetRange(lead.budget_from, lead.budget_to) : 'Any Budget'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">Area Requirement</dt>
            <dd className="font-mono-tabular font-medium text-[#16273A] dark:text-white mt-0.5">{requirementAreaText}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
              {lead.property_type === 'Residential' ? 'BHK & Furnishing' : 'Workspace & Furnishing'}
            </dt>
            <dd className="font-medium text-[#16273A] dark:text-white mt-0.5">
              {lead.property_type === 'Residential'
                ? `${lead.bhk_config || 'Any BHK'}${lead.furnishing_type ? ` · ${lead.furnishing_type}` : ''}`
                : `${lead.required_workstations ? `${lead.required_workstations} WS` : 'Any WS'}${
                    lead.required_cabins ? ` · ${lead.required_cabins} Cabins` : ''
                  }${lead.furnishing_type ? ` · ${lead.furnishing_type}` : ''}`}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">Floor &amp; Possession</dt>
            <dd className="font-medium text-[#16273A] dark:text-white mt-0.5">
              {lead.preferred_floor || 'Any Floor'} · {lead.possession_pref || 'Any Possession'}
            </dd>
          </div>
        </dl>
      </div>

      {/* Matchmaking Controls & Filter Toolbar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#E2E8F0] p-0.5 dark:border-[#1E3349]">
              {[
                { key: 'all', label: `All (${totalMatchedCount})` },
                { key: 'properties', label: `Property Units (${filteredProperties.length})` },
                { key: 'projects', label: `Projects (${filteredProjects.length})` },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setScopeTab(t.key as typeof scopeTab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    scopeTab === t.key
                      ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                      : 'text-[#525252] hover:text-[#16273A] dark:text-[#A3A3A3] dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[200px] sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter results by project, unit, locality..."
                className="w-full rounded-lg border border-[#E2E8F0] bg-white py-1.5 pl-8 pr-2.5 text-xs dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 text-[#525252] dark:text-[#A3A3A3]">
              <span>Budget/Area Tolerance</span>
              <select
                value={tolerancePct}
                onChange={(e) => setTolerancePct(Number(e.target.value))}
                className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-medium text-[#16273A] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
              >
                <option value={0}>Strict (0%)</option>
                <option value={10}>±10%</option>
                <option value={15}>±15%</option>
                <option value={25}>±25%</option>
              </select>
            </label>

            {lead.localities.length > 0 && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#16273A] dark:text-white">
                <input
                  type="checkbox"
                  checked={strictLocality}
                  onChange={(e) => setStrictLocality(e.target.checked)}
                  className="accent-[#C99B56]"
                />
                <span>Strict Locality</span>
              </label>
            )}

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#16273A] dark:text-white">
              <input
                type="checkbox"
                checked={includeNearMatches}
                onChange={(e) => setIncludeNearMatches(e.target.checked)}
                className="accent-[#C99B56]"
              />
              <span>Show Near Matches</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#16273A] dark:text-white">
              <input
                type="checkbox"
                checked={includeOnHold}
                onChange={(e) => setIncludeOnHold(e.target.checked)}
                className="accent-[#C99B56]"
              />
              <span>Include On-Hold</span>
            </label>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Main 2-Column Match Results + Shortlist Tray */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Matching Units & Projects */}
        <div className="lg:col-span-8 space-y-4">
          {loading ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#121E2C]">
              Evaluating active Properties and Projects against {lead.lead_code} requirements...
            </div>
          ) : (
            <>
              {/* Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#525252] dark:text-[#A3A3A3]">
                <span>
                  Found <strong className="font-mono-tabular text-[#16273A] dark:text-white">{totalMatchedCount}</strong> matching{' '}
                  {totalMatchedCount === 1 ? 'option' : 'options'} ({exactTotalCount} exact ·{' '}
                  {Math.max(0, totalMatchedCount - exactTotalCount)} near) across{' '}
                  <span className="font-mono-tabular">{matchesData?.evaluatedPropertyCount ?? 0}</span> properties &amp;{' '}
                  <span className="font-mono-tabular">{matchesData?.evaluatedProjectCount ?? 0}</span> projects
                </span>
              </div>

              {/* Property Units Section */}
              {showProperties && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E3349] dark:bg-[#0C141E]">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#16273A] dark:text-white">
                      <Home className="h-3.5 w-3.5 text-[#C99B56]" />
                      Matching Property Units ({filteredProperties.length})
                    </div>
                  </div>

                  {filteredProperties.length === 0 ? (
                    <div className="p-6 text-center space-y-2.5">
                      <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        No active property units matched the current tolerance and locality settings.
                      </p>
                      {(tolerancePct < 25 || strictLocality || !includeNearMatches) && (
                        <button
                          type="button"
                          onClick={() => {
                            setTolerancePct(25);
                            setStrictLocality(false);
                            setIncludeNearMatches(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#C99B56] px-3 py-1.5 text-xs font-medium text-[#16273A] hover:bg-[#FBF6EE] dark:text-[#FBF6EE] dark:hover:bg-[#2A2318]"
                        >
                          Widen to ±25% &amp; All Localities
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                      {filteredProperties.map((m) => {
                        const p = m.property;
                        const key = `property:${p.id}`;
                        const isShortlisted = shortlistByKey.has(key);
                        const isBusy = busyEntityKey === key;
                        const unitLabel = p.block ? `${p.block} · Unit ${p.unit_number}` : `Unit ${p.unit_number}`;

                        return (
                          <div
                            key={p.id}
                            className={`p-4 transition-colors ${
                              isShortlisted ? 'bg-[#FBF6EE]/45 dark:bg-[#2A2318]/35' : 'hover:bg-[#F8FAFC]/70 dark:hover:bg-[#162436]/50'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                {p.cover_image_url ? (
                                  <img
                                    src={p.cover_image_url}
                                    alt={unitLabel}
                                    className="h-14 w-16 rounded-lg object-cover border border-[#E2E8F0] shrink-0 dark:border-[#1E3349]"
                                  />
                                ) : (
                                  <div className="flex h-14 w-16 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#737373] dark:border-[#1E3349] dark:bg-[#0C141E]">
                                    <Home className="h-5 w-5" />
                                  </div>
                                )}

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-mono-tabular text-xs font-bold text-[#C99B56]">
                                      {p.property_code}
                                    </span>
                                    <span className="text-sm font-semibold text-[#16273A] dark:text-white">
                                      {p.project_name} · {unitLabel}
                                    </span>
                                    <span
                                      className={`text-[11px] font-semibold ${
                                        m.tier === 'exact'
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-amber-700 dark:text-amber-400'
                                      }`}
                                    >
                                      · {m.tier === 'exact' ? 'Exact Match' : 'Near Match'}
                                    </span>
                                    {p.availability_status !== 'Available' && (
                                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                        · {p.availability_status}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525252] dark:text-[#A3A3A3]">
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-[#C99B56]" /> {p.locality}
                                    </span>
                                    <span>·</span>
                                    <span>{p.property_subtype}</span>
                                    {p.floor && (
                                      <>
                                        <span>·</span>
                                        <span>{p.floor}</span>
                                      </>
                                    )}
                                    {p.bhk_config && (
                                      <>
                                        <span>·</span>
                                        <span>{p.bhk_config}</span>
                                      </>
                                    )}
                                    {p.furnishing_status && (
                                      <>
                                        <span>·</span>
                                        <span>{p.furnishing_status}</span>
                                      </>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs pt-0.5">
                                    <span className="font-mono-tabular font-semibold text-[#16273A] dark:text-white">
                                      {m.effectivePrice !== null ? formatINR(m.effectivePrice, true) : 'Price on Request'}
                                      {p.other_charges.length > 0 && m.effectivePrice !== null ? ' (incl. other charges)' : ''}
                                    </span>
                                    {m.primaryAreaLabel && (
                                      <span className="font-mono-tabular text-[#525252] dark:text-[#A3A3A3]">
                                        · {m.primaryAreaLabel}
                                      </span>
                                    )}
                                    {p.carpet_area && p.carpet_area > 0 && (
                                      <span className="font-mono-tabular text-[#737373] dark:text-[#A3A3A3]">
                                        · Carpet: {p.carpet_area.toLocaleString('en-IN')} {p.carpet_area_uom || 'Sq. Ft.'}
                                      </span>
                                    )}
                                    {p.project_type === 'Commercial' && (p.workstations !== null || p.director_cabins !== null || p.small_cabins !== null) && (
                                      <span className="font-mono-tabular text-[#525252] dark:text-[#A3A3A3]">
                                        · {p.workstations ?? 0} WS · {(p.director_cabins ?? 0) + (p.small_cabins ?? 0)} Cabins
                                      </span>
                                    )}
                                  </div>

                                  {/* Factual Criteria Assessment */}
                                  <div className="pt-1 space-y-0.5 text-[11px]">
                                    {m.matchedCriteria.length > 0 && (
                                      <div className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-400">
                                        <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                        <span>{m.matchedCriteria.join(' · ')}</span>
                                      </div>
                                    )}
                                    {(m.nearCriteria.length > 0 || m.missedCriteria.length > 0) && (
                                      <div className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                        <span>{[...m.nearCriteria, ...m.missedCriteria].join(' · ')}</span>
                                      </div>
                                    )}
                                    {m.neutralCriteria.length > 0 && (
                                      <div className="text-[#737373] dark:text-[#A3A3A3] pl-5">
                                        Note: {m.neutralCriteria.join(' · ')}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                                {canEditShortlist && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleTogglePropertyShortlist(m)}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                                      isShortlisted
                                        ? 'border border-[#C99B56] bg-[#C99B56] text-[#16273A]'
                                        : 'bg-[#16273A] text-white hover:bg-[#20364F] dark:bg-[#1E3349] dark:hover:bg-[#29435F]'
                                    }`}
                                  >
                                    {isShortlisted ? (
                                      <>
                                        <Check className="h-3.5 w-3.5" /> Shortlisted
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="h-3.5 w-3.5" /> Shortlist
                                      </>
                                    )}
                                  </button>
                                )}
                                {onOpenProperty && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenProperty(p.id)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[#C99B56] hover:underline whitespace-nowrap"
                                  >
                                    View Unit <ExternalLink className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Projects Section */}
              {showProjects && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E3349] dark:bg-[#0C141E]">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#16273A] dark:text-white">
                      <Building2 className="h-3.5 w-3.5 text-[#C99B56]" />
                      Matching Projects ({filteredProjects.length})
                    </div>
                  </div>

                  {matchesData?.projectSkipReason ? (
                    <div className="p-5 text-xs text-[#737373] dark:text-[#A3A3A3]">
                      {matchesData.projectSkipReason}
                    </div>
                  ) : filteredProjects.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        No active Project Master records matched the current tolerance and locality settings.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                      {filteredProjects.map((m) => {
                        const pr = m.project;
                        const key = `project:${pr.id}`;
                        const isShortlisted = shortlistByKey.has(key);
                        const isBusy = busyEntityKey === key;

                        return (
                          <div
                            key={pr.id}
                            className={`p-4 transition-colors ${
                              isShortlisted ? 'bg-[#FBF6EE]/45 dark:bg-[#2A2318]/35' : 'hover:bg-[#F8FAFC]/70 dark:hover:bg-[#162436]/50'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                {pr.cover_image_url ? (
                                  <img
                                    src={pr.cover_image_url}
                                    alt={pr.project_name}
                                    className="h-14 w-16 rounded-lg object-cover border border-[#E2E8F0] shrink-0 dark:border-[#1E3349]"
                                  />
                                ) : (
                                  <div className="flex h-14 w-16 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#737373] dark:border-[#1E3349] dark:bg-[#0C141E]">
                                    <Building2 className="h-5 w-5" />
                                  </div>
                                )}

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-mono-tabular text-xs font-bold text-[#C99B56]">
                                      {pr.project_code}
                                    </span>
                                    <span className="text-sm font-semibold text-[#16273A] dark:text-white">
                                      {pr.project_name}
                                    </span>
                                    <span
                                      className={`text-[11px] font-semibold ${
                                        m.tier === 'exact'
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-amber-700 dark:text-amber-400'
                                      }`}
                                    >
                                      · {m.tier === 'exact' ? 'Exact Match' : 'Near Match'}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525252] dark:text-[#A3A3A3]">
                                    <span>{pr.developer_name}</span>
                                    <span>·</span>
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-[#C99B56]" /> {pr.locality}
                                    </span>
                                    <span>·</span>
                                    <span>{pr.project_status}</span>
                                    {pr.rera_registered && (
                                      <>
                                        <span>·</span>
                                        <span>RERA Registered</span>
                                      </>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs pt-0.5">
                                    <span className="font-mono-tabular font-semibold text-[#16273A] dark:text-white">
                                      {m.priceMin !== null
                                        ? m.priceMax !== null && m.priceMax !== m.priceMin
                                          ? `${formatINR(m.priceMin, true)} – ${formatINR(m.priceMax, true)}`
                                          : formatINR(m.priceMin, true)
                                        : 'Reference Pricing Pending'}
                                    </span>
                                    {m.areaSummary && (
                                      <span className="font-mono-tabular text-[#525252] dark:text-[#A3A3A3]">
                                        · {m.areaSummary}
                                      </span>
                                    )}
                                    <span className="font-mono-tabular text-[#737373] dark:text-[#A3A3A3]">
                                      · {m.matchingAvailableUnitCount} available unit
                                      {m.matchingAvailableUnitCount === 1 ? '' : 's'}
                                    </span>
                                  </div>

                                  <div className="pt-1 space-y-0.5 text-[11px]">
                                    {m.matchedCriteria.length > 0 && (
                                      <div className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-400">
                                        <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                        <span>{m.matchedCriteria.join(' · ')}</span>
                                      </div>
                                    )}
                                    {(m.nearCriteria.length > 0 || m.missedCriteria.length > 0) && (
                                      <div className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                        <span>{[...m.nearCriteria, ...m.missedCriteria].join(' · ')}</span>
                                      </div>
                                    )}
                                    {m.neutralCriteria.length > 0 && (
                                      <div className="text-[#737373] dark:text-[#A3A3A3] pl-5">
                                        Note: {m.neutralCriteria.join(' · ')}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                                {canEditShortlist && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleToggleProjectShortlist(m)}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                                      isShortlisted
                                        ? 'border border-[#C99B56] bg-[#C99B56] text-[#16273A]'
                                        : 'bg-[#16273A] text-white hover:bg-[#20364F] dark:bg-[#1E3349] dark:hover:bg-[#29435F]'
                                    }`}
                                  >
                                    {isShortlisted ? (
                                      <>
                                        <Check className="h-3.5 w-3.5" /> Shortlisted
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="h-3.5 w-3.5" /> Shortlist
                                      </>
                                    )}
                                  </button>
                                )}
                                {onOpenProject && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenProject(pr.id)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[#C99B56] hover:underline whitespace-nowrap"
                                  >
                                    View Project <ExternalLink className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Right: Persistent Proposal Shortlist Tray */}
        <aside className="lg:col-span-4 rounded-xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C] lg:sticky lg:top-20">
          <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#FBF6EE]/60 dark:border-[#1E3349] dark:bg-[#2A2318]/40">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#16273A] dark:text-[#FBF6EE]">
                Shortlisted for Proposal ({shortlist.length})
              </h3>
              <span className="font-mono-tabular text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                {shortlistedPropCount} Units · {shortlistedProjCount} Projects
              </span>
            </div>
          </div>

          {shortlist.length === 0 ? (
            <div className="p-6 text-center space-y-1.5">
              <p className="text-xs font-medium text-[#16273A] dark:text-white">No options shortlisted yet</p>
              <p className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                Click <strong>Shortlist</strong> on any matched Property Unit or Project to curate options for{' '}
                {lead.customer_name}&apos;s proposal.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349] max-h-[65vh] overflow-y-auto">
              {shortlist.map((item, idx) => {
                const isEditingNote = editingNoteId === item.id;
                return (
                  <div key={item.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-tabular text-[11px] font-bold text-[#737373]">#{idx + 1}</span>
                          <span className="font-mono-tabular text-[11px] font-bold text-[#C99B56]">
                            {item.entity_code}
                          </span>
                          <span className="text-[11px] text-[#737373]">
                            · {item.item_type === 'project' ? 'Project' : 'Unit'}
                          </span>
                        </div>
                        <div className="font-semibold text-[#16273A] dark:text-white truncate">{item.title}</div>
                        <div className="text-[11px] text-[#525252] dark:text-[#A3A3A3] truncate">
                          {item.subtitle} · {item.locality}
                        </div>
                        {item.display_price !== null && (
                          <div className="font-mono-tabular text-xs font-semibold text-[#16273A] dark:text-white mt-0.5">
                            {formatINR(item.display_price, true)}
                          </div>
                        )}
                      </div>

                      {canEditShortlist && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveShortlistItem(idx, -1)}
                            title="Move Up"
                            className="rounded border border-[#E2E8F0] p-1 text-[#737373] hover:text-[#16273A] disabled:opacity-30 dark:border-[#1E3349] dark:hover:text-white"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === shortlist.length - 1}
                            onClick={() => handleMoveShortlistItem(idx, 1)}
                            title="Move Down"
                            className="rounded border border-[#E2E8F0] p-1 text-[#737373] hover:text-[#16273A] disabled:opacity-30 dark:border-[#1E3349] dark:hover:text-white"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busyEntityKey === `shortlist:${item.id}`}
                            onClick={() => handleRemoveShortlistItem(item)}
                            title="Remove from Shortlist"
                            className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditingNote ? (
                      <div className="space-y-1.5">
                        <textarea
                          rows={2}
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          maxLength={500}
                          placeholder="Add pitch note or negotiation remark for proposal..."
                          className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(null);
                              setNoteDraft('');
                            }}
                            className="text-[11px] text-[#737373]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busyEntityKey === `note:${item.id}`}
                            onClick={() => handleSaveNote(item)}
                            className="rounded bg-[#16273A] px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-[#C99B56] dark:text-[#16273A]"
                          >
                            Save Note
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2 text-[11px]">
                        <span className="text-[#525252] dark:text-[#A3A3A3]">
                          {item.consultant_notes ? `Note: ${item.consultant_notes}` : 'No consultant note'}
                        </span>
                        {canEditShortlist && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(item.id);
                              setNoteDraft(item.consultant_notes || '');
                            }}
                            className="shrink-0 font-medium text-[#C99B56] hover:underline"
                          >
                            {item.consultant_notes ? 'Edit Note' : '+ Add Note'}
                          </button>
                        )}
                      </div>
                    )}

                    {(onOpenProperty || onOpenProject) && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (item.item_type === 'property') onOpenProperty?.(item.entity_id);
                            else onOpenProject?.(item.entity_id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C99B56] hover:underline"
                        >
                          Open {item.item_type === 'project' ? 'Project' : 'Property'} <ExternalLink className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E3349] dark:bg-[#0C141E]">
            <p className="text-[11px] text-[#525252] dark:text-[#A3A3A3]">
              Shortlisted options are saved on <strong className="text-[#16273A] dark:text-white">{lead.lead_code}</strong>{' '}
              in order and ready for Proposal Generation.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
