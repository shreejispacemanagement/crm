import {
  ArrowUpDown,
  Building2,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, formatINR } from '../lib/api.ts';
import {
  INVENTORY_AREA_UOMS,
  PROJECT_STATUS_OPTIONS,
  PROJECT_SUBTYPES_BY_TYPE,
  type InventoryAreaUom,
  type MasterItem,
  type ProjectRecord,
} from '../types.ts';
import { ProjectFormModal } from './ProjectFormModal.tsx';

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

function getProjectQuickSummary(p: ProjectRecord): {
  configText: string;
  priceText: string;
  secondarySizeText: string;
} {
  const bhkSet = Array.from(
    new Set([
      ...p.apartment_configs.map((c) => c.bhk).filter(Boolean),
      ...p.residential_pricing.map((rp) => rp.bhk).filter(Boolean),
    ])
  );
  let configText = '';
  if (bhkSet.length > 0) {
    configText = bhkSet.slice(0, 3).join(', ') + (bhkSet.length > 3 ? ` +${bhkSet.length - 3}` : '');
  } else if (p.bhk_range_min || p.bhk_range_max) {
    configText = [p.bhk_range_min, p.bhk_range_max].filter(Boolean).join(' – ');
  }

  let sizeStr = '';
  let secondarySizeText = '';
  if (p.apartment_configs.length > 0) {
    const sizes = p.apartment_configs.map((c) => c.size).filter((n) => n > 0);
    if (sizes.length > 0) {
      const lo = Math.min(...sizes);
      const hi = Math.max(...sizes);
      const uom = p.apartment_configs[0].uom;
      sizeStr =
        lo === hi
          ? `${lo.toLocaleString('en-IN')} ${uom}`
          : `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${uom}`;
    }
  } else if (p.showroom_configs.length > 0) {
    const sizes = p.showroom_configs.map((c) => c.size).filter((n) => n > 0);
    if (sizes.length > 0) {
      const lo = Math.min(...sizes);
      const hi = Math.max(...sizes);
      const uom = p.showroom_configs[0].uom;
      sizeStr =
        lo === hi
          ? `${lo.toLocaleString('en-IN')} ${uom}`
          : `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${uom}`;
    }
  } else if (p.commercial_configs && p.commercial_configs.length > 0) {
    const mins = p.commercial_configs.map((c) => c.min_size).filter((n): n is number => n !== null && n > 0);
    const maxs = p.commercial_configs.map((c) => c.max_size).filter((n): n is number => n !== null && n > 0);
    const allSizes = [...mins, ...maxs];
    if (allSizes.length > 0) {
      const lo = Math.min(...allSizes);
      const hi = Math.max(...allSizes);
      const uom = p.commercial_configs[0].uom || 'Sq. Ft.';
      sizeStr =
        lo === hi
          ? `${lo.toLocaleString('en-IN')} ${uom}`
          : `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${uom}`;
    }
  } else if (p.commercial_min_size || p.commercial_max_size) {
    const lo = p.commercial_min_size || p.commercial_max_size || 0;
    const hi = p.commercial_max_size || lo;
    if (lo > 0) {
      const uom = p.commercial_size_uom || 'Sq. Ft.';
      sizeStr =
        lo === hi
          ? `${lo.toLocaleString('en-IN')} ${uom}`
          : `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${uom}`;
    }
  } else {
    if (p.min_plot_area || p.max_plot_area) {
      const lo = p.min_plot_area || p.max_plot_area || 0;
      const hi = p.max_plot_area || lo;
      if (lo > 0) {
        const uom = p.plot_area_uom || 'Sq. Yard';
        sizeStr = `Plot: ${
          lo === hi
            ? `${lo.toLocaleString('en-IN')} ${uom}`
            : `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${uom}`
        }`;
      }
    }
    if (p.construction_compulsory && (p.min_construction_area || p.max_construction_area)) {
      const lo = p.min_construction_area || p.max_construction_area || 0;
      const hi = p.max_construction_area || lo;
      if (lo > 0) {
        const uom = p.construction_area_uom || 'Sq. Ft.';
        const st = p.construction_size_type ? ` (${p.construction_size_type})` : '';
        secondarySizeText = `Const: ${
          lo === hi
            ? `${lo.toLocaleString('en-IN')} ${uom}${st}`
            : `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${uom}${st}`
        }`;
      }
    }
  }

  const combinedConfig = [configText, sizeStr].filter(Boolean).join(' · ') || secondarySizeText || '—';

  // Indicative price/rate
  let priceText = '';
  const unitPrices = p.residential_pricing
    .filter((rp) => rp.pricing_method === 'unit_wise' && rp.total_price && rp.total_price > 0)
    .map((rp) => rp.total_price as number);
  const resRates = p.residential_pricing
    .filter((rp) => rp.pricing_method === 'rate_based')
    .flatMap((rp) =>
      [rp.regular_rate, rp.dp_rate, rp.semi_dp_rate]
        .filter((v): v is number => typeof v === 'number' && v > 0)
        .map((v) => ({ val: v, uom: rp.rate_uom || 'Per Sq. Ft.' }))
    );
  const comRates = p.commercial_pricing
    .filter((cp) => cp.rate && cp.rate > 0)
    .map((cp) => ({ val: cp.rate as number, uom: cp.rate_uom || 'Per Sq. Ft.' }));

  if (unitPrices.length > 0) {
    const lo = Math.min(...unitPrices);
    const hi = Math.max(...unitPrices);
    priceText = lo === hi ? formatINR(lo, true) : `${formatINR(lo, true)} – ${formatINR(hi, true)}`;
  } else if (resRates.length > 0) {
    const lo = Math.min(...resRates.map((r) => r.val));
    const hi = Math.max(...resRates.map((r) => r.val));
    const uomShort = resRates[0].uom.replace(/^Per\s+/i, '/');
    priceText =
      lo === hi
        ? `₹${lo.toLocaleString('en-IN')}${uomShort}`
        : `₹${lo.toLocaleString('en-IN')}–₹${hi.toLocaleString('en-IN')}${uomShort}`;
  } else if (comRates.length > 0) {
    const lo = Math.min(...comRates.map((r) => r.val));
    const hi = Math.max(...comRates.map((r) => r.val));
    const uomShort = comRates[0].uom.replace(/^Per\s+/i, '/');
    priceText =
      lo === hi
        ? `₹${lo.toLocaleString('en-IN')}${uomShort}`
        : `₹${lo.toLocaleString('en-IN')}–₹${hi.toLocaleString('en-IN')}${uomShort}`;
  }

  return {
    configText: combinedConfig,
    priceText,
    secondarySizeText: combinedConfig === secondarySizeText ? '' : secondarySizeText,
  };
}

interface ProjectsViewProps {
  masters: MasterItem[];
  onOpenProject: (projectId: string) => void;
  onAddPropertyForProject: (project: ProjectRecord) => void;
  refreshSignal: number;
  onMutated: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  masters,
  onOpenProject,
  onAddPropertyForProject,
  refreshSignal,
  onMutated,
}) => {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [propertyCounts, setPropertyCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [projectTypeFilter, setProjectTypeFilter] = useState('');
  const [subtypeFilter, setSubtypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [localityFilter, setLocalityFilter] = useState('');
  const [bhkFilter, setBhkFilter] = useState('');
  const [sizeMin, setSizeMin] = useState('');
  const [sizeMax, setSizeMax] = useState('');
  const [sizeUom, setSizeUom] = useState<InventoryAreaUom | ''>('');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [sortBy, setSortBy] = useState<'updated_desc' | 'created_desc' | 'name_asc' | 'units_desc'>('updated_desc');
  const [showCreate, setShowCreate] = useState(false);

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

  const budgetMinInr = useMemo(() => parseRupeeInput(budgetMin), [budgetMin]);
  const budgetMaxInr = useMemo(() => parseRupeeInput(budgetMax), [budgetMax]);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (projectTypeFilter) qs.set('project_type', projectTypeFilter);
      if (subtypeFilter) qs.set('property_subtype', subtypeFilter);
      if (statusFilter) qs.set('project_status', statusFilter);
      if (localityFilter) qs.set('locality', localityFilter);
      if (bhkFilter && projectTypeFilter !== 'Commercial') qs.set('bhk', bhkFilter);
      if (sizeMin.trim()) qs.set('size_min', sizeMin.trim());
      if (sizeMax.trim()) qs.set('size_max', sizeMax.trim());
      if (sizeUom) qs.set('size_uom', sizeUom);
      if (budgetMinInr !== null) qs.set('budget_min', String(budgetMinInr));
      if (budgetMaxInr !== null) qs.set('budget_max', String(budgetMaxInr));
      const res = await apiFetch<{ projects: ProjectRecord[]; propertyCounts: Record<string, number> }>(
        `/api/projects?${qs.toString()}`
      );
      setProjects(res.projects);
      setPropertyCounts(res.propertyCounts || {});
    } catch (err) {
      setError((err as Error).message || 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }, [
    search,
    projectTypeFilter,
    subtypeFilter,
    statusFilter,
    localityFilter,
    bhkFilter,
    sizeMin,
    sizeMax,
    sizeUom,
    budgetMinInr,
    budgetMaxInr,
  ]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects, refreshSignal]);

  const subtypeChoices = useMemo(() => {
    if (projectTypeFilter === 'Residential') return PROJECT_SUBTYPES_BY_TYPE.Residential;
    if (projectTypeFilter === 'Commercial') return PROJECT_SUBTYPES_BY_TYPE.Commercial;
    return [...PROJECT_SUBTYPES_BY_TYPE.Residential, ...PROJECT_SUBTYPES_BY_TYPE.Commercial];
  }, [projectTypeFilter]);

  const advancedFilterCount = useMemo(() => {
    let n = 0;
    if (subtypeFilter) n += 1;
    if (statusFilter) n += 1;
    if (bhkFilter && projectTypeFilter === 'Residential') n += 1;
    if (sizeMin.trim() || sizeMax.trim()) n += 1;
    if (budgetMin.trim() || budgetMax.trim()) n += 1;
    return n;
  }, [subtypeFilter, statusFilter, bhkFilter, projectTypeFilter, sizeMin, sizeMax, budgetMin, budgetMax]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (projectTypeFilter) {
      chips.push({
        key: 'type',
        label: projectTypeFilter,
        clear: () => {
          setProjectTypeFilter('');
          setSubtypeFilter('');
          setBhkFilter('');
        },
      });
    }
    if (subtypeFilter) {
      chips.push({ key: 'subtype', label: subtypeFilter, clear: () => setSubtypeFilter('') });
    }
    if (statusFilter) {
      chips.push({ key: 'status', label: statusFilter, clear: () => setStatusFilter('') });
    }
    if (localityFilter) {
      chips.push({ key: 'locality', label: localityFilter, clear: () => setLocalityFilter('') });
    }
    if (bhkFilter && projectTypeFilter === 'Residential') {
      chips.push({ key: 'bhk', label: bhkFilter, clear: () => setBhkFilter('') });
    }
    if (sizeMin.trim() || sizeMax.trim()) {
      const sLabel = `Size: ${sizeMin.trim() || '0'} – ${sizeMax.trim() || 'Any'}${sizeUom ? ` ${sizeUom}` : ''}`;
      chips.push({
        key: 'size',
        label: sLabel,
        clear: () => {
          setSizeMin('');
          setSizeMax('');
          setSizeUom('');
        },
      });
    }
    if (budgetMinInr !== null || budgetMaxInr !== null) {
      const bLabel = `Budget: ${budgetMinInr !== null ? formatCompactBudget(budgetMinInr) || '₹0' : 'Any'} – ${
        budgetMaxInr !== null ? formatCompactBudget(budgetMaxInr) || '₹0' : 'Any'
      }`;
      chips.push({
        key: 'budget',
        label: bLabel,
        clear: () => {
          setBudgetMin('');
          setBudgetMax('');
        },
      });
    }
    return chips;
  }, [
    projectTypeFilter,
    subtypeFilter,
    statusFilter,
    localityFilter,
    bhkFilter,
    sizeMin,
    sizeMax,
    sizeUom,
    budgetMinInr,
    budgetMaxInr,
  ]);

  const hasActiveFilters = Boolean(search.trim() || activeChips.length > 0 || sizeUom);

  const resetFilters = () => {
    setSearch('');
    setProjectTypeFilter('');
    setSubtypeFilter('');
    setStatusFilter('');
    setLocalityFilter('');
    setBhkFilter('');
    setSizeMin('');
    setSizeMax('');
    setSizeUom('');
    setBudgetMin('');
    setBudgetMax('');
  };

  const counts = useMemo(() => {
    const residential = projects.filter((p) => p.project_type === 'Residential').length;
    const commercial = projects.filter((p) => p.project_type === 'Commercial').length;
    const ready = projects.filter((p) => p.project_status === 'Ready to Move').length;
    return { total: projects.length, residential, commercial, ready };
  }, [projects]);

  const sortedProjects = useMemo(() => {
    const copy = projects.slice();
    switch (sortBy) {
      case 'name_asc':
        return copy.sort((a, b) => a.project_name.localeCompare(b.project_name, 'en', { sensitivity: 'base' }));
      case 'units_desc':
        return copy.sort((a, b) => (propertyCounts[b.id] || 0) - (propertyCounts[a.id] || 0));
      case 'created_desc':
        return copy.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      case 'updated_desc':
      default:
        return copy.sort((a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || ''));
    }
  }, [projects, sortBy, propertyCounts]);

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#16273A] dark:text-white">Project Master</h1>
          <p className="text-xs text-[#737373]">
            Standardized project catalogue with configurations, developer contacts, and map coordinates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#16273A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#20364F] dark:bg-[#C99B56] dark:text-[#16273A]"
        >
          <Plus className="h-3.5 w-3.5" /> New Project
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Total Projects</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#16273A] dark:text-white">
            {counts.total}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Residential</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#16273A] dark:text-white">
            {counts.residential}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Commercial</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#C99B56]">{counts.commercial}</div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Ready to Move</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
            {counts.ready}
          </div>
        </div>
      </div>

      {/* Compact Toolbar & Collapsible Filters */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search PRJ ID, project name, developer, RERA..."
              className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-8 pr-3 py-2 text-xs focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E]"
            />
          </div>

          <select
            value={projectTypeFilter}
            onChange={(e) => {
              const next = e.target.value;
              setProjectTypeFilter(next);
              setSubtypeFilter('');
              if (next === 'Commercial') setBhkFilter('');
            }}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
          >
            <option value="">All Project Types</option>
            <option value="Residential">Residential</option>
            <option value="Commercial">Commercial</option>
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

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              showFilters || advancedFilterCount > 0
                ? 'border-[#C99B56] bg-[#FBF6EE] text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]'
                : 'border-[#E2E8F0] text-[#525252] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#D4D4D4]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filters</span>
            {advancedFilterCount > 0 && (
              <span className="rounded-full bg-[#16273A] px-1.5 py-0.2 text-[10px] font-bold text-white dark:bg-[#C99B56] dark:text-[#16273A]">
                {advancedFilterCount}
              </span>
            )}
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-2 text-xs font-medium text-[#C99B56] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:hover:bg-[#1A2C40]"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          )}

          <div className="ml-auto flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]">
              <ArrowUpDown className="h-3 w-3 text-[#737373] shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                aria-label="Sort projects"
                className="bg-transparent text-xs font-medium text-[#16273A] focus:outline-none dark:text-white"
              >
                <option value="updated_desc" className="dark:bg-[#0C141E]">Recently Updated</option>
                <option value="created_desc" className="dark:bg-[#0C141E]">Newest Created</option>
                <option value="name_asc" className="dark:bg-[#0C141E]">Project Name (A–Z)</option>
                <option value="units_desc" className="dark:bg-[#0C141E]">Most Linked Units</option>
              </select>
            </div>

            <div className="flex items-center rounded-lg border border-[#E2E8F0] p-0.5 dark:border-[#1E3349]">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`rounded-md p-1.5 transition-colors ${
                  viewMode === 'table'
                    ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                    : 'text-[#737373] hover:text-[#16273A] dark:hover:text-white'
                }`}
                title="Table View"
                aria-label="Table View"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`rounded-md p-1.5 transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                    : 'text-[#737373] hover:text-[#16273A] dark:hover:text-white'
                }`}
                title="Card Grid View"
                aria-label="Card Grid View"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Advanced Filter Drawer */}
        {showFilters && (
          <div className="space-y-2.5 pt-2.5 border-t border-[#F1F5F9] dark:border-[#1E3349]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <select
                value={subtypeFilter}
                onChange={(e) => setSubtypeFilter(e.target.value)}
                className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
              >
                <option value="">All Sub Types</option>
                {subtypeChoices.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs dark:border-[#1E3349] dark:bg-[#0C141E]"
              >
                <option value="">All Statuses</option>
                {PROJECT_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              {projectTypeFilter === 'Residential' && (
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
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Size Range Min & Max */}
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

              {/* Budget Range Min & Max */}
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
            </div>
          </div>
        )}

        {/* Active Filter Chips */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1 rounded-full border border-[#C99B56]/40 bg-[#FBF6EE] px-2.5 py-0.5 text-[11px] font-medium text-[#16273A] hover:border-[#C99B56] dark:bg-[#2A2318] dark:text-[#C99B56]"
              >
                <span>{chip.label}</span>
                <X className="h-3 w-3 opacity-70" />
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Projects Table or Grid */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C]">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#737373]">Loading Project Master...</div>
        ) : sortedProjects.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <Building2 className="h-7 w-7 mx-auto text-[#C99B56] opacity-70" />
            <div className="text-xs font-semibold text-[#16273A] dark:text-white">No projects found</div>
            <p className="text-[11px] text-[#737373]">
              {hasActiveFilters
                ? 'No projects match your current filters. Try clearing some filters.'
                : 'Create a Project Master record first before adding individual Property units.'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
              >
                <RotateCcw className="h-3 w-3" /> Clear All Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16273A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#20364F] dark:bg-[#C99B56] dark:text-[#16273A]"
              >
                <Plus className="h-3.5 w-3.5" /> New Project
              </button>
            )}
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373] border-b border-[#E2E8F0] dark:border-[#1E3349]">
                <tr>
                  <th className="px-4 py-3 text-left">Project</th>
                  <th className="px-3 py-3 text-left">Type & Subtype</th>
                  <th className="px-3 py-3 text-left">Config & Pricing</th>
                  <th className="px-3 py-3 text-left">Locality</th>
                  <th className="px-3 py-3 text-left">Status & Collateral</th>
                  <th className="px-3 py-3 text-left">RERA</th>
                  <th className="px-3 py-3 text-center">Units</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                {sortedProjects.map((p) => {
                  const unitCount = propertyCounts[p.id] || 0;
                  const summary = getProjectQuickSummary(p);
                  const collateralItems = [
                    p.brochure_doc ? 'Brochure' : null,
                    p.fact_sheet_doc ? 'Fact Sheet' : null,
                    p.image_count > 0 ? `${p.image_count} Photos` : null,
                    p.google_map_location ? 'Map' : null,
                  ].filter(Boolean);

                  return (
                    <tr
                      key={p.id}
                      onClick={() => onOpenProject(p.id)}
                      className="cursor-pointer transition-colors hover:bg-[#FBF6EE]/50 dark:hover:bg-[#1A2C40]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {p.cover_image_url ? (
                            <img
                              src={p.cover_image_url}
                              alt={p.project_name}
                              referrerPolicy="no-referrer"
                              className="h-11 w-14 rounded-lg object-cover border border-[#E2E8F0] shrink-0 dark:border-[#1E3349]"
                            />
                          ) : (
                            <div className="h-11 w-14 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0 text-[#737373] dark:bg-[#0C141E] dark:border-[#1E3349]">
                              <Building2 className="h-4 w-4 opacity-45" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-mono tabular-nums text-[11px] font-bold text-[#C99B56]">
                              {p.project_code}
                            </div>
                            <div className="font-semibold text-[#16273A] dark:text-white truncate">
                              {p.project_name}
                            </div>
                            <div className="text-[11px] text-[#737373] truncate">{p.developer_name}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-[#16273A] dark:text-white">{p.project_type}</div>
                        <div className="text-[11px] text-[#737373]">
                          {p.property_subtype}
                          {p.apartment_category ? ` · ${p.apartment_category}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-[#16273A] dark:text-white font-medium">{summary.configText}</div>
                        {summary.secondarySizeText && (
                          <div className="text-[11px] text-[#737373]">{summary.secondarySizeText}</div>
                        )}
                        {summary.priceText && (
                          <div className="text-[11px] font-mono tabular-nums text-[#C99B56] font-semibold">
                            {summary.priceText}
                            {p.other_charges.length > 0 ? ` · +${p.other_charges.length} charges` : ''}
                          </div>
                        )}
                        {!summary.priceText && p.other_charges.length > 0 && (
                          <div className="text-[11px] text-[#737373]">
                            {p.other_charges.length} other {p.other_charges.length === 1 ? 'charge' : 'charges'}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1 text-[#16273A] dark:text-[#D4D4D4]">
                          <MapPin className="h-3 w-3 text-[#C99B56] shrink-0" /> {p.locality}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div
                          className={`font-semibold ${
                            p.project_status === 'Ready to Move'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {p.project_status}
                        </div>
                        {collateralItems.length > 0 && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#737373]">
                            <FileText className="h-3 w-3 text-[#C99B56] shrink-0" />
                            <span>{collateralItems.join(' · ')}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {p.rera_registered ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Yes
                          </span>
                        ) : (
                          <span className="text-[#737373]">No</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center font-mono tabular-nums font-bold text-[#16273A] dark:text-[#C99B56]">
                        {unitCount}
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onAddPropertyForProject(p)}
                          className="rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] whitespace-nowrap shrink-0 hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                        >
                          + Add Unit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
            {sortedProjects.map((p) => {
              const unitCount = propertyCounts[p.id] || 0;
              const summary = getProjectQuickSummary(p);
              const collateralItems = [
                p.brochure_doc ? 'Brochure' : null,
                p.fact_sheet_doc ? 'Fact Sheet' : null,
                p.image_count > 0 ? `${p.image_count} Photos` : null,
              ].filter(Boolean);

              return (
                <div
                  key={p.id}
                  onClick={() => onOpenProject(p.id)}
                  className="group cursor-pointer rounded-xl border border-[#E2E8F0] overflow-hidden bg-white hover:border-[#C99B56] transition-colors flex flex-col dark:border-[#1E3349] dark:bg-[#0C141E]"
                >
                  <div className="relative h-40 bg-gradient-to-br from-[#F8FAFC] to-[#EEF2F6] dark:from-[#121E2C] dark:to-[#0C141E] overflow-hidden">
                    {p.cover_image_url ? (
                      <>
                        <img
                          src={p.cover_image_url}
                          alt={p.project_name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                      </>
                    ) : (
                      <div className="h-full w-full flex flex-col items-center justify-center text-[#737373] gap-1">
                        <Building2 className="h-8 w-8 opacity-35 text-[#C99B56]" />
                        <span className="text-[11px] font-medium opacity-70">{p.property_subtype}</span>
                      </div>
                    )}
                    <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          p.cover_image_url ? 'text-[#C99B56]' : 'text-[#C99B56]'
                        }`}
                      >
                        {p.project_code}
                      </span>
                      <span
                        className={`font-semibold ${
                          p.cover_image_url
                            ? 'text-white'
                            : p.project_status === 'Ready to Move'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {p.project_status}
                      </span>
                    </div>
                  </div>
                  <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="text-[11px] text-[#737373] truncate">
                        {p.project_type} · {p.property_subtype} · {p.developer_name}
                      </div>
                      <div className="text-sm font-bold text-[#16273A] dark:text-white truncate">
                        {p.project_name}
                      </div>
                      <div className="text-[11px] text-[#525252] dark:text-[#A3A3A3] flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-[#C99B56] shrink-0" />
                        <span className="truncate">{p.locality}</span>
                      </div>
                      <div className="pt-1.5 text-[11px] text-[#16273A] dark:text-white space-y-0.5">
                        <div className="font-medium">{summary.configText}</div>
                        {summary.secondarySizeText && (
                          <div className="text-[#737373]">{summary.secondarySizeText}</div>
                        )}
                        {summary.priceText && (
                          <div className="font-mono tabular-nums font-semibold text-[#C99B56]">
                            {summary.priceText}
                          </div>
                        )}
                      </div>
                      {collateralItems.length > 0 && (
                        <div className="pt-1 flex items-center gap-1 text-[11px] text-[#737373]">
                          <ImageIcon className="h-3 w-3 text-[#C99B56] shrink-0" />
                          <span className="truncate">{collateralItems.join(' · ')}</span>
                        </div>
                      )}
                    </div>
                    <div
                      className="pt-2.5 border-t border-[#E2E8F0] dark:border-[#1E3349] flex items-center justify-between text-[11px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[#737373]">
                        <strong className="font-mono tabular-nums text-[#16273A] dark:text-white">
                          {unitCount}
                        </strong>{' '}
                        units
                        {p.rera_registered ? ' · RERA' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAddPropertyForProject(p)}
                        className="rounded-lg border border-[#E2E8F0] px-2.5 py-1 font-semibold text-[#16273A] whitespace-nowrap shrink-0 hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                      >
                        + Add Unit
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showCreate && (
        <ProjectFormModal
          masters={masters}
          onClose={() => setShowCreate(false)}
          onSaved={(created) => {
            setShowCreate(false);
            loadProjects();
            onMutated();
            onOpenProject(created.id);
          }}
        />
      )}
    </div>
  );
};
