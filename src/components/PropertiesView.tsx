import { Home, Image as ImageIcon, MapPin, Plus, RotateCcw, Search } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, formatINR } from '../lib/api.ts';
import {
  INVENTORY_AREA_UOMS,
  PROJECT_SUBTYPES_BY_TYPE,
  PROPERTY_AVAILABILITY_STATUSES,
  PROPERTY_FURNISHING_OPTIONS,
  PROPERTY_OWNERSHIP_TYPES,
  type InventoryAreaUom,
  type MasterItem,
  type ProjectRecord,
  type PropertyRecord,
} from '../types.ts';
import { PropertyFormModal } from './PropertyFormModal.tsx';

function parseRupeeInput(val: string): number | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function formatCompactBudget(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return '';
  const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');
  if (amount >= 10000000) return `₹${trim(amount / 10000000)}Cr`;
  if (amount >= 100000) return `₹${trim(amount / 100000)}L`;
  if (amount >= 1000) return `₹${trim(amount / 1000)}K`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

interface PropertiesViewProps {
  masters: MasterItem[];
  onOpenProperty: (propertyId: string) => void;
  onOpenProject: (projectId: string) => void;
  onCreateProjectShortcut: () => void;
  preselectedProjectForCreate?: ProjectRecord | null;
  onClearPreselectedProject?: () => void;
  refreshSignal: number;
  onMutated: () => void;
}

export const PropertiesView: React.FC<PropertiesViewProps> = ({
  masters,
  onOpenProperty,
  onOpenProject,
  onCreateProjectShortcut,
  preselectedProjectForCreate = null,
  onClearPreselectedProject,
  refreshSignal,
  onMutated,
}) => {
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [txFilter, setTxFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [subtypeFilter, setSubtypeFilter] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState('');
  const [localityFilter, setLocalityFilter] = useState('');
  const [bhkFilter, setBhkFilter] = useState('');
  const [furnishingFilter, setFurnishingFilter] = useState('');
  const [sizeMin, setSizeMin] = useState('');
  const [sizeMax, setSizeMax] = useState('');
  const [sizeUom, setSizeUom] = useState<InventoryAreaUom | ''>('');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');

  const [showCreate, setShowCreate] = useState(Boolean(preselectedProjectForCreate));

  useEffect(() => {
    if (preselectedProjectForCreate) {
      setShowCreate(true);
    }
  }, [preselectedProjectForCreate]);

  const localities = useMemo(
    () =>
      masters
        .filter((m) => m.category === 'locality' && m.is_active === 1)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [masters]
  );

  const bhkOptions = useMemo(
    () =>
      masters
        .filter((m) => m.category === 'bhk_config' && m.is_active === 1)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [masters]
  );

  const allSubtypes = useMemo(
    () => [...PROJECT_SUBTYPES_BY_TYPE.Residential, ...PROJECT_SUBTYPES_BY_TYPE.Commercial],
    []
  );

  const budgetMinInr = useMemo(() => parseRupeeInput(budgetMin), [budgetMin]);
  const budgetMaxInr = useMemo(() => parseRupeeInput(budgetMax), [budgetMax]);

  const loadProperties = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (projectFilter) qs.set('project_id', projectFilter);
      if (txFilter) qs.set('transaction_type', txFilter);
      if (statusFilter) qs.set('availability_status', statusFilter);
      if (subtypeFilter) qs.set('property_subtype', subtypeFilter);
      if (ownershipFilter) qs.set('ownership_type', ownershipFilter);
      if (localityFilter) qs.set('locality', localityFilter);
      if (bhkFilter) qs.set('bhk_config', bhkFilter);
      if (furnishingFilter) qs.set('furnishing_status', furnishingFilter);
      if (sizeMin.trim()) qs.set('size_min', sizeMin.trim());
      if (sizeMax.trim()) qs.set('size_max', sizeMax.trim());
      if (sizeUom) qs.set('size_uom', sizeUom);
      if (budgetMinInr !== null) qs.set('budget_min', String(budgetMinInr));
      if (budgetMaxInr !== null) qs.set('budget_max', String(budgetMaxInr));

      const [propRes, projRes] = await Promise.all([
        apiFetch<{ properties: PropertyRecord[] }>(`/api/properties?${qs.toString()}`),
        apiFetch<{ projects: ProjectRecord[] }>('/api/projects'),
      ]);
      setProperties(propRes.properties);
      setProjects(projRes.projects);
    } catch (err) {
      setError((err as Error).message || 'Unable to load properties.');
    } finally {
      setLoading(false);
    }
  }, [
    search,
    projectFilter,
    txFilter,
    statusFilter,
    subtypeFilter,
    ownershipFilter,
    localityFilter,
    bhkFilter,
    furnishingFilter,
    sizeMin,
    sizeMax,
    sizeUom,
    budgetMinInr,
    budgetMaxInr,
  ]);

  useEffect(() => {
    loadProperties();
  }, [loadProperties, refreshSignal]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      projectFilter ||
      txFilter ||
      statusFilter ||
      subtypeFilter ||
      ownershipFilter ||
      localityFilter ||
      bhkFilter ||
      furnishingFilter ||
      sizeMin.trim() ||
      sizeMax.trim() ||
      sizeUom ||
      budgetMin.trim() ||
      budgetMax.trim()
  );

  const resetFilters = () => {
    setSearch('');
    setProjectFilter('');
    setTxFilter('');
    setStatusFilter('');
    setSubtypeFilter('');
    setOwnershipFilter('');
    setLocalityFilter('');
    setBhkFilter('');
    setFurnishingFilter('');
    setSizeMin('');
    setSizeMax('');
    setSizeUom('');
    setBudgetMin('');
    setBudgetMax('');
  };

  const counts = useMemo(() => {
    return {
      total: properties.length,
      available: properties.filter((p) => p.availability_status === 'Available').length,
      sale: properties.filter((p) => p.transaction_type === 'Sale').length,
      rent: properties.filter((p) => p.transaction_type === 'Rent').length,
    };
  }, [properties]);

  const formatPropertyPrice = (p: PropertyRecord) => {
    if (p.pricing_basis === 'per_area') {
      return `${formatINR(p.price_rate)} / ${p.price_rate_uom?.replace(/^Per\s+/i, '') || 'Sq. Ft.'}`;
    }
    return `${formatINR(p.total_price, true)}${p.transaction_type === 'Rent' ? '/mo' : ''}`;
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#16273A] dark:text-white">Property Master</h1>
          <p className="text-xs text-[#737373]">
            Individual physical units linked to Project Master, with separate Sale & Rent records.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#16273A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#20364F] dark:bg-[#C99B56] dark:text-[#16273A]"
        >
          <Plus className="h-3.5 w-3.5" /> New Property Unit
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Total Property Units</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#16273A] dark:text-white">
            {counts.total}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Available</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
            {counts.available}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">For Sale</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#16273A] dark:text-white">
            {counts.sale}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">For Rent</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#C99B56]">{counts.rent}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search PRP ID, unit, project, contact..."
              className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-8 pr-3 py-2 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E]"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_name}
              </option>
            ))}
          </select>

          <select
            value={txFilter}
            onChange={(e) => setTxFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">Sale & Rent</option>
            <option value="Sale">Sale</option>
            <option value="Rent">Rent</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Statuses</option>
            {PROPERTY_AVAILABILITY_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={subtypeFilter}
            onChange={(e) => setSubtypeFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Sub Types</option>
            {allSubtypes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={ownershipFilter}
            onChange={(e) => setOwnershipFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Ownership</option>
            {PROPERTY_OWNERSHIP_TYPES.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>

          <select
            value={localityFilter}
            onChange={(e) => setLocalityFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Localities</option>
            {localities.map((loc) => (
              <option key={loc.id} value={loc.name}>
                {loc.name}
              </option>
            ))}
          </select>

          <select
            value={bhkFilter}
            onChange={(e) => setBhkFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All BHK</option>
            {bhkOptions.map((b) => (
              <option key={b.id} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={furnishingFilter}
            onChange={(e) => setFurnishingFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Furnishing</option>
            {PROPERTY_FURNISHING_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        {/* Row 3: Size Range & Budget Range */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#F1F5F9] dark:border-[#1E3349]">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]/70 px-2 py-1 dark:border-[#1E3349] dark:bg-[#0C141E]/70">
            <span className="text-[11px] font-semibold text-[#737373] px-1">Size:</span>
            <input
              type="number"
              min="0"
              step="any"
              value={sizeMin}
              onChange={(e) => setSizeMin(e.target.value)}
              placeholder="Min"
              className="w-24 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#121E2C]"
            />
            <span className="text-[11px] text-[#737373]">–</span>
            <input
              type="number"
              min="0"
              step="any"
              value={sizeMax}
              onChange={(e) => setSizeMax(e.target.value)}
              placeholder="Max"
              className="w-24 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#121E2C]"
            />
            <select
              value={sizeUom}
              onChange={(e) => setSizeUom(e.target.value as InventoryAreaUom | '')}
              className="w-24 rounded border border-[#E2E8F0] bg-white px-1.5 py-1 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#121E2C]"
            >
              <option value="">Any UOM</option>
              {INVENTORY_AREA_UOMS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]/70 px-2 py-1 dark:border-[#1E3349] dark:bg-[#0C141E]/70">
            <span className="text-[11px] font-semibold text-[#737373] px-1">Budget (₹):</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                step="any"
                value={budgetMin}
                onChange={(e) => setBudgetMin(e.target.value)}
                placeholder="Min (e.g. 50000)"
                className="w-32 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#121E2C]"
              />
              {budgetMinInr !== null && budgetMinInr > 0 && (
                <span className="text-[11px] font-semibold text-[#C99B56] whitespace-nowrap">
                  {formatCompactBudget(budgetMinInr)}
                </span>
              )}
            </div>
            <span className="text-[11px] text-[#737373]">–</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                step="any"
                value={budgetMax}
                onChange={(e) => setBudgetMax(e.target.value)}
                placeholder="Max (e.g. 5000000)"
                className="w-32 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#121E2C]"
              />
              {budgetMaxInr !== null && budgetMaxInr > 0 && (
                <span className="text-[11px] font-semibold text-[#C99B56] whitespace-nowrap">
                  {formatCompactBudget(budgetMaxInr)}
                </span>
              )}
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-medium text-[#C99B56] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:hover:bg-[#1A2C40]"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C]">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#737373]">Loading Property Master...</div>
        ) : properties.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Home className="h-7 w-7 mx-auto text-[#C99B56] opacity-70" />
            <div className="text-xs font-semibold text-[#16273A] dark:text-white">No property units found</div>
            <p className="text-[11px] text-[#737373]">
              Every property unit links directly to a Project Master record.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373] border-b border-[#E2E8F0] dark:border-[#1E3349]">
                <tr>
                  <th className="px-4 py-3 text-left">Unit</th>
                  <th className="px-3 py-3 text-left">Linked Project</th>
                  <th className="px-3 py-3 text-left">Config & Size</th>
                  <th className="px-3 py-3 text-left">Transaction</th>
                  <th className="px-3 py-3 text-left">Price</th>
                  <th className="px-3 py-3 text-left">Status</th>
                  <th className="px-3 py-3 text-left">Ownership</th>
                  <th className="px-4 py-3 text-left">Primary Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                {properties.map((pr) => {
                  const primaryContact = pr.contacts[0];
                  return (
                    <tr
                      key={pr.id}
                      onClick={() => onOpenProperty(pr.id)}
                      className="cursor-pointer hover:bg-[#FBF6EE]/40 dark:hover:bg-[#1A2C40]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {pr.cover_image_url ? (
                            <img
                              src={pr.cover_image_url}
                              alt={pr.unit_number}
                              className="h-10 w-12 rounded-lg object-cover border border-[#E2E8F0] shrink-0 dark:border-[#1E3349]"
                            />
                          ) : (
                            <div className="h-10 w-12 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0 text-[#737373] dark:bg-[#0C141E] dark:border-[#1E3349]">
                              <ImageIcon className="h-4 w-4 opacity-50" />
                            </div>
                          )}
                          <div>
                            <div className="font-mono-tabular text-[11px] font-bold text-[#C99B56]">
                              {pr.property_code}
                            </div>
                            <div className="font-semibold text-[#16273A] dark:text-white">
                              {pr.block ? `Block ${pr.block} · ` : ''}Unit {pr.unit_number}
                            </div>
                            {pr.floor && <div className="text-[11px] text-[#737373]">{pr.floor}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => onOpenProject(pr.project_id)}
                          className="text-left hover:underline"
                        >
                          <div className="font-semibold text-[#16273A] dark:text-white">{pr.project_name}</div>
                          <div className="text-[11px] text-[#737373] inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-[#C99B56]" /> {pr.locality}
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium">{pr.property_subtype}</div>
                        <div className="text-[11px] text-[#737373]">
                          {[
                            pr.bhk_config,
                            pr.configured_size_value
                              ? `${pr.configured_size_value.toLocaleString('en-IN')} ${pr.configured_size_uom || ''}${
                                  pr.configured_size_type ? ` (${pr.configured_size_type})` : ''
                                }`
                              : pr.super_built_up_area
                              ? `${pr.super_built_up_area.toLocaleString('en-IN')} ${pr.super_built_up_area_uom || ''}`
                              : pr.carpet_area
                              ? `${pr.carpet_area.toLocaleString('en-IN')} ${pr.carpet_area_uom || ''}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            pr.transaction_type === 'Sale'
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300'
                          }`}
                        >
                          {pr.transaction_type}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono-tabular font-semibold text-[#16273A] dark:text-white">
                        {formatPropertyPrice(pr)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            pr.availability_status === 'Available'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : pr.availability_status === 'On Hold'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {pr.availability_status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-[#525252] dark:text-[#A3A3A3]">{pr.ownership_type}</td>
                      <td className="px-4 py-3">
                        {primaryContact ? (
                          <div>
                            <div className="font-medium text-[#16273A] dark:text-white">
                              {primaryContact.contact_name}
                            </div>
                            <div className="text-[11px] font-mono-tabular text-[#737373]">
                              {primaryContact.mobile_number}
                              {pr.contacts.length > 1 ? ` (+${pr.contacts.length - 1})` : ''}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <PropertyFormModal
          masters={masters}
          preselectedProject={preselectedProjectForCreate}
          onClose={() => {
            setShowCreate(false);
            onClearPreselectedProject?.();
          }}
          onSaved={(created) => {
            setShowCreate(false);
            onClearPreselectedProject?.();
            loadProperties();
            onMutated();
            onOpenProperty(created.id);
          }}
          onRequestCreateProject={() => {
            setShowCreate(false);
            onClearPreselectedProject?.();
            onCreateProjectShortcut();
          }}
        />
      )}
    </div>
  );
};
