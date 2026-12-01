import { Building2, Image as ImageIcon, MapPin, Plus, RotateCcw, Search, ShieldCheck } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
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

  const hasActiveFilters = Boolean(
    search.trim() ||
      projectTypeFilter ||
      subtypeFilter ||
      statusFilter ||
      localityFilter ||
      bhkFilter ||
      sizeMin.trim() ||
      sizeMax.trim() ||
      sizeUom ||
      budgetMin.trim() ||
      budgetMax.trim()
  );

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

  return (
    <div className="space-y-5">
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
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Total Projects</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#16273A] dark:text-white">
            {counts.total}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Residential</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#16273A] dark:text-white">
            {counts.residential}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Commercial</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#C99B56]">{counts.commercial}</div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="text-[11px] font-medium text-[#737373]">Ready to Move</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
            {counts.ready}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-2.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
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
        </div>

        {/* Row 2: Residential BHK + Size Range + Budget Range */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#F1F5F9] dark:border-[#1E3349]">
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

      {/* Projects Table */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C]">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#737373]">Loading Project Master...</div>
        ) : projects.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Building2 className="h-7 w-7 mx-auto text-[#C99B56] opacity-70" />
            <div className="text-xs font-semibold text-[#16273A] dark:text-white">No projects found</div>
            <p className="text-[11px] text-[#737373]">
              Create a Project Master record first before adding individual Property units.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373] border-b border-[#E2E8F0] dark:border-[#1E3349]">
                <tr>
                  <th className="px-4 py-3 text-left">Project</th>
                  <th className="px-3 py-3 text-left">Type & Subtype</th>
                  <th className="px-3 py-3 text-left">Locality</th>
                  <th className="px-3 py-3 text-left">Status</th>
                  <th className="px-3 py-3 text-left">RERA</th>
                  <th className="px-3 py-3 text-center">Units</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                {projects.map((p) => {
                  const unitCount = propertyCounts[p.id] || 0;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => onOpenProject(p.id)}
                      className="cursor-pointer hover:bg-[#FBF6EE]/40 dark:hover:bg-[#1A2C40]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {p.cover_image_url ? (
                            <img
                              src={p.cover_image_url}
                              alt={p.project_name}
                              className="h-10 w-12 rounded-lg object-cover border border-[#E2E8F0] shrink-0 dark:border-[#1E3349]"
                            />
                          ) : (
                            <div className="h-10 w-12 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0 text-[#737373] dark:bg-[#0C141E] dark:border-[#1E3349]">
                              <ImageIcon className="h-4 w-4 opacity-50" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-tabular text-[11px] font-bold text-[#C99B56]">
                                {p.project_code}
                              </span>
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
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-[#C99B56]" /> {p.locality}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            p.project_status === 'Ready to Move'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {p.project_status}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {p.rera_registered ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <ShieldCheck className="h-3.5 w-3.5" /> Yes
                          </span>
                        ) : (
                          <span className="text-[#737373]">No</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center font-mono-tabular font-bold text-[#16273A] dark:text-[#C99B56]">
                        {unitCount}
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onAddPropertyForProject(p)}
                          className="rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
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
