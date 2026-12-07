import {
  ArrowLeft,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  IndianRupee,
  Layers,
  MapPin,
  Maximize2,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatAmountInWords, formatDateOnly, formatINR } from '../lib/api.ts';
import { fetchProjectPdfBlob, formatPdfFileSize } from '../lib/inventoryService.ts';
import {
  PROJECT_IMAGE_CATEGORIES,
  computePropertyPricingBreakdown,
  type InventoryImageRecord,
  type MasterItem,
  type ProjectDocType,
  type ProjectDocumentMeta,
  type ProjectImageCategory,
  type ProjectRecord,
  type PropertyRecord,
  type UserProfile,
} from '../types.ts';
import { ProjectFormModal } from './ProjectFormModal.tsx';
import { ProjectMapPicker } from './ProjectMapPicker.tsx';
import { ProjectPdfPreviewModal } from './ProjectPdfPreviewModal.tsx';

interface ProjectDetailViewProps {
  projectId: string;
  user: UserProfile;
  masters: MasterItem[];
  onBack: () => void;
  onOpenProperty: (propertyId: string) => void;
  onAddPropertyForProject: (project: ProjectRecord) => void;
  onMutated: () => void;
}

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  projectId,
  user,
  masters,
  onBack,
  onOpenProperty,
  onAddPropertyForProject,
  onMutated,
}) => {
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [images, setImages] = useState<InventoryImageRecord[]>([]);
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'pricing' | 'media' | 'units'>('overview');
  const [activeImageTab, setActiveImageTab] = useState<'All' | ProjectImageCategory>('All');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [loadingDocType, setLoadingDocType] = useState<ProjectDocType | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{
    title: string;
    fileName: string;
    blobUrl: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % images.length));
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + images.length) % images.length));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, images.length]);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        project: ProjectRecord;
        images: InventoryImageRecord[];
        properties: PropertyRecord[];
      }>(`/api/projects/${projectId}`);
      setProject(res.project);
      setImages(res.images);
      setProperties(res.properties);
    } catch (err) {
      setError((err as Error).message || 'Unable to load project.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleDelete = async () => {
    if (!project) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${project.id}`, { method: 'DELETE' });
      onMutated();
      onBack();
    } catch (err) {
      setError((err as Error).message || 'Unable to delete project.');
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const handleViewPdf = async (docType: ProjectDocType, meta: ProjectDocumentMeta) => {
    if (!project) return;
    setError(null);
    setLoadingDocType(docType);
    try {
      const blob = await fetchProjectPdfBlob(project.id, meta);
      const blobUrl = URL.createObjectURL(blob);
      setPdfPreview((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return {
          title: docType === 'brochure' ? 'Project Brochure' : 'Project Fact Sheet',
          fileName: meta.file_name,
          blobUrl,
        };
      });
    } catch (err) {
      setError((err as Error).message || 'Unable to open PDF preview.');
    } finally {
      setLoadingDocType(null);
    }
  };

  const handleDownloadPdf = async (docType: ProjectDocType, meta: ProjectDocumentMeta) => {
    if (!project) return;
    setError(null);
    setLoadingDocType(docType);
    try {
      const blob = await fetchProjectPdfBlob(project.id, meta);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = meta.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError((err as Error).message || 'Unable to download PDF.');
    } finally {
      setLoadingDocType(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-10 text-center text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#121E2C]">
        Loading Project Master details...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Projects
        </button>
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error || 'Project not found.'}
        </div>
      </div>
    );
  }

  const formatPropertyPrice = (p: PropertyRecord) => {
    const breakdown = computePropertyPricingBreakdown(p);
    if (p.pricing_basis === 'per_area') {
      const rateStr = `${formatINR(p.price_rate)} / ${p.price_rate_uom?.replace(/^Per\s+/i, '') || 'Sq. Ft.'}`;
      if (breakdown.grandTotal !== null) {
        return `${formatINR(breakdown.grandTotal, true)} (${rateStr})`;
      }
      return rateStr;
    }
    return formatINR(breakdown.grandTotal ?? p.total_price, true);
  };

  const handleCopySummary = async () => {
    const lines: string[] = [
      `*${project.project_name}* (${project.project_code})`,
      `Developer: ${project.developer_name}`,
      `Location: ${project.locality}`,
      `Type: ${project.project_type} · ${project.property_subtype}${
        project.apartment_category ? ` (${project.apartment_category})` : ''
      }`,
      `Status: ${project.project_status}${
        project.project_status !== 'Ready to Move' && project.possession_date
          ? ` (Possession: ${formatDateOnly(project.possession_date)})`
          : project.building_age
          ? ` (${project.building_age})`
          : ''
      }`,
    ];

    if (project.rera_registered && project.rera_number) {
      lines.push(`RERA: ${project.rera_number}`);
    }

    if (project.project_type === 'Residential' && project.property_subtype === 'Apartments') {
      if (project.apartment_configs.length > 0) {
        const cfgSummary = project.apartment_configs
          .map(
            (c) =>
              `${c.bhk}${c.unit_type ? ` ${c.unit_type}` : ''}: ${c.size.toLocaleString('en-IN')} ${c.uom}${
                c.size_type ? ` (${c.size_type})` : ''
              }`
          )
          .join(' | ');
        lines.push(`Configs: ${cfgSummary}`);
      }
    } else if (
      project.project_type === 'Residential' &&
      (project.property_subtype === 'Bungalows' || project.property_subtype === 'Weekend Homes')
    ) {
      if (project.min_plot_area || project.max_plot_area) {
        lines.push(
          `Plot Area: ${project.min_plot_area ?? '—'}–${project.max_plot_area ?? '—'} ${
            project.plot_area_uom || ''
          }`.trim()
        );
      }
      if (project.construction_compulsory && (project.min_construction_area || project.max_construction_area)) {
        lines.push(
          `Construction Area: ${project.min_construction_area ?? '—'}–${project.max_construction_area ?? '—'} ${
            project.construction_area_uom || ''
          }${project.construction_size_type ? ` (${project.construction_size_type})` : ''}`.trim()
        );
      }
    } else if (project.project_type === 'Commercial') {
      if (project.commercial_configs && project.commercial_configs.length > 0) {
        const cfgSummary = project.commercial_configs
          .map((c) => {
            const range =
              c.min_size != null || c.max_size != null
                ? `${c.min_size ?? '—'}–${c.max_size ?? '—'} ${c.uom} (${c.size_type})`
                : '';
            return `${c.subtype} (${c.floor_from}–${c.floor_to})${range ? `: ${range}` : ''}`;
          })
          .join(' | ');
        lines.push(`Configs: ${cfgSummary}`);
      } else if (project.commercial_min_size || project.commercial_max_size) {
        lines.push(
          `Sizes: ${project.commercial_min_size ?? '—'}–${project.commercial_max_size ?? '—'} ${
            project.commercial_size_uom || ''
          }${project.commercial_size_type ? ` (${project.commercial_size_type})` : ''}`.trim()
        );
      }
    }

    if (project.residential_pricing.length > 0) {
      const rp = project.residential_pricing[0];
      if (rp.pricing_method === 'rate_based' && rp.regular_rate) {
        lines.push(`Indicative Rate: ₹${rp.regular_rate.toLocaleString('en-IN')} ${rp.rate_uom || ''}`.trim());
      } else if (rp.total_price) {
        lines.push(`Starting Price: ${formatINR(rp.total_price, true)}`);
      }
    } else if (project.commercial_pricing.length > 0) {
      const cp = project.commercial_pricing.find((r) => r.rate);
      if (cp?.rate) {
        lines.push(`Indicative Rate: ${formatINR(cp.rate)} ${cp.rate_uom}`.trim());
      }
    }

    if (project.google_map_location?.maps_url) {
      lines.push(`Map: ${project.google_map_location.maps_url}`);
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setError('Unable to copy project summary to clipboard.');
    }
  };

  const coverUrl = images[0]?.data_url || project.cover_image_url || null;
  const pricingCount =
    project.residential_pricing.length + project.commercial_pricing.length + project.other_charges.length;
  const mediaDocsCount =
    images.length + (project.brochure_doc ? 1 : 0) + (project.fact_sheet_doc ? 1 : 0);

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Projects
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onAddPropertyForProject(project)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C99B56] px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#B88B43]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Property Unit
          </button>
          <button
            type="button"
            onClick={() => setShowEdit(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
          >
            <Edit3 className="h-3.5 w-3.5" /> Edit Project
          </button>
          {user.role === 'super_admin' && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          )}
          {user.role === 'super_admin' && confirmDelete && (
            <div className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs dark:border-red-900 dark:bg-red-950/50">
              <span className="text-red-700 dark:text-red-300 font-medium">Confirm delete?</span>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-red-700"
              >
                {deleting ? 'Deleting...' : 'Yes'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded border border-red-200 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Project Hero Card */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="flex-1 min-w-0 space-y-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#16273A] px-2 py-0.5 text-[11px] font-bold font-mono-tabular text-[#C99B56]">
                  {project.project_code}
                </span>
                <span className="rounded bg-[#FBF6EE] px-2 py-0.5 text-[11px] font-semibold text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]">
                  {project.project_type} · {project.property_subtype}
                </span>
                {project.apartment_category && (
                  <span className="rounded border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-medium text-[#525252] dark:border-[#1E3349] dark:text-[#D4D4D4]">
                    {project.apartment_category}
                  </span>
                )}
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                    project.project_status === 'Ready to Move'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                  }`}
                >
                  {project.project_status}
                </span>
              </div>
              <h1 className="text-xl font-bold text-[#16273A] dark:text-white">{project.project_name}</h1>
              <p className="text-xs text-[#525252] dark:text-[#A3A3A3]">
                By <span className="font-semibold text-[#16273A] dark:text-white">{project.developer_name}</span> ·{' '}
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-[#C99B56]" /> {project.locality}
                </span>
              </p>
            </div>

            {/* Quick Collateral & Share Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:border-[#C99B56] hover:bg-[#FBF6EE] transition-colors whitespace-nowrap dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
              >
                {copiedSummary ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" /> Summary Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 text-[#C99B56]" /> Copy Summary
                  </>
                )}
              </button>
              {project.brochure_doc && (
                <button
                  type="button"
                  disabled={loadingDocType === 'brochure'}
                  onClick={() => handleViewPdf('brochure', project.brochure_doc!)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:border-[#C99B56] hover:bg-[#FBF6EE] disabled:opacity-50 transition-colors whitespace-nowrap dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                >
                  <FileText className="h-3 w-3 text-[#C99B56]" />
                  {loadingDocType === 'brochure' ? 'Opening...' : 'View Brochure'}
                </button>
              )}
              {project.fact_sheet_doc && (
                <button
                  type="button"
                  disabled={loadingDocType === 'fact_sheet'}
                  onClick={() => handleViewPdf('fact_sheet', project.fact_sheet_doc!)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:border-[#C99B56] hover:bg-[#FBF6EE] disabled:opacity-50 transition-colors whitespace-nowrap dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                >
                  <FileText className="h-3 w-3 text-[#C99B56]" />
                  {loadingDocType === 'fact_sheet' ? 'Opening...' : 'View Fact Sheet'}
                </button>
              )}
              {project.google_map_location?.maps_url && (
                <a
                  href={project.google_map_location.maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:border-[#C99B56] hover:bg-[#FBF6EE] transition-colors whitespace-nowrap dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                >
                  <ExternalLink className="h-3 w-3 text-[#C99B56]" /> Open in Maps
                </a>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
              <div className="rounded-xl border border-[#E2E8F0] px-3 py-2 dark:border-[#1E3349]">
                <div className="text-[10px] uppercase text-[#737373]">Land Area</div>
                <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                  {project.project_land_area
                    ? `${project.project_land_area.toLocaleString('en-IN')} ${project.project_land_area_uom || ''}`
                    : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] px-3 py-2 dark:border-[#1E3349]">
                <div className="text-[10px] uppercase text-[#737373]">
                  {project.project_status === 'Ready to Move' ? 'Building Age' : 'Possession'}
                </div>
                <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                  {project.project_status === 'Ready to Move'
                    ? project.building_age || '—'
                    : formatDateOnly(project.possession_date)}
                </div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] px-3 py-2 dark:border-[#1E3349]">
                <div className="text-[10px] uppercase text-[#737373]">Loading Factor</div>
                <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                  {project.loading_factor !== null ? `${project.loading_factor}%` : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] px-3 py-2 dark:border-[#1E3349]">
                <div className="text-[10px] uppercase text-[#737373]">Linked Units</div>
                <div className="mt-0.5 font-bold font-mono-tabular text-[#C99B56]">{properties.length}</div>
              </div>
            </div>
          </div>

          {/* Cover Image Preview */}
          <div className="w-full lg:w-72 shrink-0">
            {coverUrl ? (
              <button
                type="button"
                onClick={() => (images.length > 0 ? setLightboxIndex(0) : setActiveTab('media'))}
                className="group relative block w-full h-44 rounded-xl overflow-hidden border border-[#E2E8F0] bg-[#F8FAFC] text-left dark:border-[#1E3349] dark:bg-[#0C141E]"
                title={images.length > 0 ? 'Open full gallery' : 'Project cover photo'}
              >
                <img
                  src={coverUrl}
                  alt={project.project_name}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                {images[0]?.image_category && (
                  <span className="absolute top-2.5 left-2.5 rounded bg-[#16273A]/90 px-2 py-0.5 text-[10px] font-semibold text-[#C99B56]">
                    {images[0].image_category}
                  </span>
                )}
                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between text-white">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                    <ImageIcon className="h-3.5 w-3.5 text-[#C99B56]" />
                    {images.length > 0 ? `View Gallery (${images.length})` : 'Cover Photo'}
                  </span>
                  {images.length > 0 && (
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/15 backdrop-blur-sm">
                      <Maximize2 className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </button>
            ) : (
              <div className="flex flex-col items-center justify-center w-full h-44 rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-4 text-center dark:border-[#1E3349] dark:bg-[#0C141E]">
                <Building2 className="h-7 w-7 text-[#C99B56]/70 mb-1.5" />
                <div className="text-[11px] font-semibold text-[#16273A] dark:text-white">No Cover Photo</div>
                <p className="text-[10px] text-[#737373] mt-0.5">Upload photos to showcase project elevation.</p>
                <button
                  type="button"
                  onClick={() => setShowEdit(true)}
                  className="mt-2 rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-[#C99B56]"
                >
                  Add Media
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Phase, Tower, Block, Floor, Unit & Basement Metrics */}
        {(() => {
          const isBungalowOrWeekend =
            project.project_type === 'Residential' &&
            (project.property_subtype === 'Bungalows' || project.property_subtype === 'Weekend Homes');
          return (
            <div
              className={`grid gap-3 text-xs ${
                isBungalowOrWeekend
                  ? 'grid-cols-2 sm:grid-cols-2 max-w-md'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
              }`}
            >
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 px-3 py-2 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
                <div className="text-[10px] uppercase text-[#737373]">Total Phases</div>
                <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                  {project.total_phases !== null && project.total_phases !== undefined ? project.total_phases : '—'}
                </div>
              </div>
              {!isBungalowOrWeekend && (
                <>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 px-3 py-2 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
                    <div className="text-[10px] uppercase text-[#737373]">Total Towers</div>
                    <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                      {project.total_towers !== null && project.total_towers !== undefined ? project.total_towers : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 px-3 py-2 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
                    <div className="text-[10px] uppercase text-[#737373]">Total Blocks</div>
                    <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                      {project.total_blocks !== null && project.total_blocks !== undefined ? project.total_blocks : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 px-3 py-2 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
                    <div className="text-[10px] uppercase text-[#737373]">Total Floors</div>
                    <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                      {project.total_floors !== null && project.total_floors !== undefined ? project.total_floors : '—'}
                    </div>
                  </div>
                </>
              )}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 px-3 py-2 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
                <div className="text-[10px] uppercase text-[#737373]">Total Units</div>
                <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                  {project.total_units !== null && project.total_units !== undefined ? project.total_units : '—'}
                </div>
              </div>
              {!isBungalowOrWeekend && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 px-3 py-2 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
                  <div className="text-[10px] uppercase text-[#737373]">Basement Floors</div>
                  <div className="mt-0.5 font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                    {project.basement_floors !== null && project.basement_floors !== undefined ? project.basement_floors : '—'}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* RERA & Architects */}
        <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349] flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className={`h-4 w-4 ${project.rera_registered ? 'text-emerald-600' : 'text-[#737373]'}`} />
            <span className="text-[#737373]">RERA:</span>
            <span className="font-semibold text-[#16273A] dark:text-white">
              {project.rera_registered ? project.rera_number || 'Registered' : 'Not Registered'}
            </span>
          </div>
          {project.architect_names.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[#737373]">Architects:</span>
              {project.architect_names.map((arch, idx) => (
                <span
                  key={idx}
                  className="rounded bg-[#F8FAFC] border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-medium dark:bg-[#0C141E] dark:border-[#1E3349]"
                >
                  {arch}
                </span>
              ))}
            </div>
          )}
        </div>

        {project.remarks && (
          <div className="rounded-xl bg-[#F8FAFC] p-3 text-xs text-[#525252] dark:bg-[#0C141E] dark:text-[#D4D4D4]">
            {project.remarks}
          </div>
        )}
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
        {(
          [
            { id: 'overview', label: 'Overview & Configs', icon: Layers },
            { id: 'pricing', label: `Pricing & Charges (${pricingCount})`, icon: IndianRupee },
            { id: 'media', label: `Media & Docs (${mediaDocsCount})`, icon: ImageIcon },
            { id: 'units', label: `Linked Units (${properties.length})`, icon: Building2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#16273A] text-white shadow-sm dark:bg-[#C99B56] dark:text-[#16273A]'
                  : 'text-[#525252] hover:bg-[#FBF6EE] hover:text-[#16273A] dark:text-[#A3A3A3] dark:hover:bg-[#1A2C40] dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & CONFIGS */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Configurations & Size Tables */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#C99B56]" />
              <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                Project Configuration & Size Details
              </h2>
            </div>

        {project.project_type === 'Residential' && project.property_subtype === 'Apartments' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-[#E2E8F0] rounded-xl overflow-hidden dark:border-[#1E3349]">
              <div className="bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#16273A] dark:bg-[#0C141E] dark:text-white">
                Apartment Configurations ({project.apartment_configs.length})
              </div>
              {project.apartment_configs.length === 0 ? (
                <div className="p-4 text-xs text-[#737373]">No apartment configurations added.</div>
              ) : (
                <table className="min-w-full text-xs">
                  <thead className="border-b border-[#E2E8F0] text-[11px] text-[#737373] dark:border-[#1E3349]">
                    <tr>
                      <th className="px-3 py-2 text-left">Block</th>
                      <th className="px-3 py-2 text-left">BHK</th>
                      <th className="px-3 py-2 text-left">Unit Type</th>
                      <th className="px-3 py-2 text-right">Exact Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                    {project.apartment_configs.map((cfg) => (
                      <tr key={cfg.id}>
                        <td className="px-3 py-2 font-medium">{cfg.block}</td>
                        <td className="px-3 py-2">{cfg.bhk}</td>
                        <td className="px-3 py-2">
                          {cfg.unit_type === 'Penthouse' ? (
                            <div className="space-y-0.5">
                              <span className="inline-block rounded bg-[#FBF6EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]">
                                Penthouse
                              </span>
                              {cfg.penthouse_type && (
                                <div className="text-[11px] font-medium text-[#525252] dark:text-[#D4D4D4]">
                                  {cfg.penthouse_type}
                                </div>
                              )}
                              {cfg.terrace_area ? (
                                <div className="text-[11px] font-mono-tabular text-[#737373] dark:text-[#A3A3A3]">
                                  Terrace: {cfg.terrace_area.toLocaleString('en-IN')} {cfg.terrace_uom || cfg.uom}
                                </div>
                              ) : null}
                            </div>
                          ) : cfg.unit_type ? (
                            <span className="font-medium text-[#16273A] dark:text-white">{cfg.unit_type}</span>
                          ) : (
                            <span className="text-[#737373]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular font-semibold">
                          {cfg.size.toLocaleString('en-IN')} {cfg.uom}
                          {cfg.size_type ? ` · ${cfg.size_type}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {project.apartment_category === 'Apartments with Showrooms' && (
              <div className="border border-[#E2E8F0] rounded-xl overflow-hidden dark:border-[#1E3349]">
                <div className="bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#16273A] dark:bg-[#0C141E] dark:text-white">
                  Showroom Configurations ({project.showroom_configs.length})
                </div>
                {project.showroom_configs.length === 0 ? (
                  <div className="p-4 text-xs text-[#737373]">No showroom configurations added.</div>
                ) : (
                  <table className="min-w-full text-xs">
                    <thead className="border-b border-[#E2E8F0] text-[11px] text-[#737373] dark:border-[#1E3349]">
                      <tr>
                        <th className="px-3 py-2 text-left">Block</th>
                        <th className="px-3 py-2 text-left">Floor</th>
                        <th className="px-3 py-2 text-right">Exact Size</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                      {project.showroom_configs.map((cfg) => (
                        <tr key={cfg.id}>
                          <td className="px-3 py-2 font-medium">{cfg.block}</td>
                          <td className="px-3 py-2">{cfg.floor}</td>
                          <td className="px-3 py-2 text-right font-mono-tabular font-semibold">
                            {cfg.size.toLocaleString('en-IN')} {cfg.uom}
                            {cfg.size_type ? ` · ${cfg.size_type}` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        )}

        {project.project_type === 'Residential' &&
          (project.property_subtype === 'Bungalows' || project.property_subtype === 'Weekend Homes') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#1E3349]">
                <div className="text-[11px] text-[#737373]">Construction Compulsory?</div>
                <div className="mt-1 font-semibold">{project.construction_compulsory ? 'Yes' : 'No'}</div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#1E3349]">
                <div className="text-[11px] text-[#737373]">Plot Area Range</div>
                <div className="mt-1 font-semibold font-mono-tabular">
                  {project.min_plot_area ?? '—'} – {project.max_plot_area ?? '—'} {project.plot_area_uom || ''}
                </div>
              </div>
              {project.construction_compulsory && (
                <>
                  <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#1E3349]">
                    <div className="text-[11px] text-[#737373]">Construction Area Range</div>
                    <div className="mt-1 font-semibold font-mono-tabular">
                      {project.min_construction_area ?? '—'} – {project.max_construction_area ?? '—'}{' '}
                      {project.construction_area_uom || ''}
                      {project.construction_size_type ? ` (${project.construction_size_type})` : ''}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#1E3349]">
                    <div className="text-[11px] text-[#737373]">BHK Range</div>
                    <div className="mt-1 font-semibold">
                      {[project.bhk_range_min, project.bhk_range_max].filter(Boolean).join(' to ') || '—'}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

        {project.project_type === 'Commercial' && (
          <div className="border border-[#E2E8F0] rounded-xl overflow-hidden dark:border-[#1E3349]">
            <div className="bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#16273A] dark:bg-[#0C141E] dark:text-white">
              Commercial Configurations & Sizes ({project.commercial_configs.length})
            </div>
            {project.commercial_configs.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="border-b border-[#E2E8F0] text-[11px] text-[#737373] dark:border-[#1E3349]">
                    <tr>
                      <th className="px-3 py-2 text-left">Sub Type</th>
                      <th className="px-3 py-2 text-left">Floor Range</th>
                      <th className="px-3 py-2 text-left">Size Range</th>
                      <th className="px-3 py-2 text-left">Size Type</th>
                      <th className="px-3 py-2 text-left">UOM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                    {project.commercial_configs.map((cfg) => (
                      <tr key={cfg.id}>
                        <td className="px-3 py-2 font-semibold text-[#16273A] dark:text-white">
                          {cfg.subtype}
                        </td>
                        <td className="px-3 py-2">
                          {cfg.floor_from} – {cfg.floor_to}
                        </td>
                        <td className="px-3 py-2 font-mono-tabular">
                          {cfg.min_size != null || cfg.max_size != null
                            ? `${cfg.min_size ?? '—'} – ${cfg.max_size ?? '—'}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2">{cfg.size_type || 'Super Built-Up'}</td>
                        <td className="px-3 py-2">{cfg.uom || 'Sq. Ft.'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : project.commercial_min_size || project.commercial_max_size || project.commercial_floor_from ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 text-xs">
                <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#1E3349]">
                  <div className="text-[11px] text-[#737373]">Configured Floor Range</div>
                  <div className="mt-1 font-semibold">
                    {project.commercial_floor_from || '—'} to {project.commercial_floor_to || '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#1E3349]">
                  <div className="text-[11px] text-[#737373]">Unit Size Range</div>
                  <div className="mt-1 font-semibold font-mono-tabular">
                    {project.commercial_min_size ?? '—'} – {project.commercial_max_size ?? '—'}{' '}
                    {project.commercial_size_uom || ''}
                    {project.commercial_size_type ? ` (${project.commercial_size_type})` : ''}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 text-xs text-[#737373]">No commercial configurations added.</div>
            )}
          </div>
        )}

          </div>

          {/* Contacts & Google Map Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
              <div className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-[#C99B56]" />
                <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                  Developer Sales Contacts ({project.developer_contacts.length})
                </h2>
              </div>
              {project.developer_contacts.length === 0 ? (
                <p className="text-xs text-[#737373]">No developer sales contacts recorded.</p>
              ) : (
                <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                  {project.developer_contacts.map((c) => (
                    <div key={c.id} className="py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#16273A] dark:text-white">{c.contact_person_name}</div>
                        {c.designation && <div className="text-[11px] text-[#737373]">{c.designation}</div>}
                        {c.email && <div className="text-[11px] text-[#525252] dark:text-[#A3A3A3]">{c.email}</div>}
                      </div>
                      <div className="text-right font-mono-tabular">
                        <div className="font-semibold text-[#16273A] dark:text-[#C99B56]">{c.mobile_number}</div>
                        {c.alternate_number && <div className="text-[11px] text-[#737373]">{c.alternate_number}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#C99B56]" />
                <h2 className="text-sm font-bold text-[#16273A] dark:text-white">Google Map Location</h2>
              </div>
              <ProjectMapPicker value={project.google_map_location} readonly heightClass="h-60" />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRICING & OTHER CHARGES */}
      {activeTab === 'pricing' && (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <IndianRupee className="h-4 w-4 text-[#C99B56]" />
              <div>
                <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                  Project-Level Pricing & Additional Charges
                </h2>
                <p className="text-[11px] text-[#737373]">
                  Indicative project rates and builder charges. Individual unit pricing is maintained in Property Master.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEdit(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
            >
              <Edit3 className="h-3 w-3" /> Update Pricing
            </button>
          </div>

          {project.residential_pricing.length === 0 &&
          project.commercial_pricing.length === 0 &&
          project.other_charges.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E2E8F0] p-8 text-center text-xs text-[#737373] dark:border-[#1E3349]">
              No pricing reference or other charges configured for this project yet.
            </div>
          ) : (
            <div className="space-y-5">
              {(project.residential_pricing.length > 0 || project.commercial_pricing.length > 0) && (
                <div>
                  <div className="text-xs font-semibold text-[#16273A] dark:text-white mb-2">
                    Project-Level Pricing Reference (Indicative)
                  </div>
                  {project.project_type === 'Residential' ? (
                    project.residential_pricing.length > 0 && (
                      <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                        <table className="min-w-full text-xs">
                          <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                            <tr>
                              <th className="px-3 py-2 text-left">BHK / Size</th>
                              <th className="px-3 py-2 text-left">Method</th>
                              <th className="px-3 py-2 text-left">Rates / Price Details</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                            {project.residential_pricing.map((rp) => (
                              <tr key={rp.id}>
                                <td className="px-3 py-2 font-medium">
                                  {rp.bhk || (rp.pricing_method === 'rate_based' ? 'All Units (Rate-Based)' : '—')}
                                  {rp.configured_size
                                    ? ` · ${rp.configured_size.toLocaleString('en-IN')} ${rp.size_uom || ''}${
                                        rp.size_type ? ` (${rp.size_type})` : ''
                                      }`
                                    : ''}
                                </td>
                                <td className="px-3 py-2">
                                  {rp.pricing_method === 'rate_based' ? 'Per-Area Rate' : rp.unit_price_type || 'Unit Price'}
                                </td>
                                <td className="px-3 py-2 font-mono-tabular">
                                  {rp.pricing_method === 'rate_based' ? (
                                    <span>
                                      {rp.regular_rate ? `Regular: ₹${rp.regular_rate.toLocaleString('en-IN')}` : ''}
                                      {rp.dp_rate ? ` · DP: ₹${rp.dp_rate.toLocaleString('en-IN')}` : ''}
                                      {rp.semi_dp_rate ? ` · Semi-DP: ₹${rp.semi_dp_rate.toLocaleString('en-IN')}` : ''}
                                      {rp.rate_uom ? ` (${rp.rate_uom})` : ''}
                                    </span>
                                  ) : (
                                    <span>
                                      {formatINR(rp.total_price)} ({formatAmountInWords(rp.total_price)})
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  ) : (
                    project.commercial_pricing.length > 0 && (
                      <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                        <table className="min-w-full text-xs">
                          <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                            <tr>
                              <th className="px-3 py-2 text-left">Sub Type</th>
                              <th className="px-3 py-2 text-left">Floor Range</th>
                              <th className="px-3 py-2 text-left">Size Range</th>
                              <th className="px-3 py-2 text-right">Reference Rate</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                            {project.commercial_pricing.map((cp) => (
                              <tr key={cp.id}>
                                <td className="px-3 py-2 font-semibold text-[#16273A] dark:text-white">
                                  {cp.subtype || 'Commercial'}
                                </td>
                                <td className="px-3 py-2 font-medium">
                                  {cp.floor_from} – {cp.floor_to}
                                </td>
                                <td className="px-3 py-2 font-mono-tabular">
                                  {cp.min_size ?? '—'} – {cp.max_size ?? '—'} {cp.uom}
                                  {cp.size_type ? ` (${cp.size_type})` : ''}
                                </td>
                                <td className="px-3 py-2 text-right font-mono-tabular font-semibold">
                                  {cp.rate ? `${formatINR(cp.rate)} ${cp.rate_uom}` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  )}
                </div>
              )}

              {project.other_charges.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-[#16273A] dark:text-white mb-2">
                    Other Charges ({project.other_charges.length})
                  </div>
                  <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                    <table className="min-w-full text-xs">
                      <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                        <tr>
                          <th className="px-3 py-2 text-left w-14">Sr No.</th>
                          <th className="px-3 py-2 text-left">Type of Charges</th>
                          <th className="px-3 py-2 text-right">Rate</th>
                          <th className="px-3 py-2 text-left">UOM</th>
                          <th className="px-3 py-2 text-left">Carpet / Super Built-Up</th>
                          <th className="px-3 py-2 text-left">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                        {project.other_charges.map((oc, idx) => (
                          <tr key={oc.id || `${oc.charge_type}-${idx}`}>
                            <td className="px-3 py-2 font-mono-tabular text-[#737373]">{idx + 1}</td>
                            <td className="px-3 py-2 font-medium text-[#16273A] dark:text-white">
                              {oc.charge_type}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-tabular font-semibold">
                              {oc.rate !== null && oc.rate !== undefined ? formatINR(oc.rate) : '—'}
                            </td>
                            <td className="px-3 py-2">{oc.uom}</td>
                            <td className="px-3 py-2">{oc.size_type || '—'}</td>
                            <td className="px-3 py-2 text-[#525252] dark:text-[#A3A3A3]">{oc.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MEDIA & DOCUMENTS */}
      {activeTab === 'media' && (
        <div className="space-y-5">
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#C99B56]" />
            <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
              Project Documents (Brochure & Fact Sheet)
            </h2>
          </div>
          <span className="rounded bg-[#F8FAFC] border border-[#E2E8F0] px-2 py-0.5 text-[10px] font-medium text-[#737373] dark:bg-[#0C141E] dark:border-[#1E3349]">
            PDF Only · Max 50 MB per file
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {([
            {
              docType: 'brochure' as ProjectDocType,
              label: 'Project Brochure',
              meta: project.brochure_doc || null,
            },
            {
              docType: 'fact_sheet' as ProjectDocType,
              label: 'Project Fact Sheet',
              meta: project.fact_sheet_doc || null,
            },
          ]).map(({ docType, label, meta }) => {
            const isBusy = loadingDocType === docType;
            return (
              <div
                key={docType}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-3.5 dark:border-[#1E3349] dark:bg-[#0C141E]/60"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#16273A] text-[#C99B56] dark:bg-[#1E3349]">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#16273A] dark:text-white">{label}</div>
                    {meta ? (
                      <div className="truncate text-[11px] text-[#525252] dark:text-[#A3A3A3]">
                        {meta.file_name} · {formatPdfFileSize(meta.file_size)}
                        {meta.uploaded_at ? ` · ${formatDateOnly(meta.uploaded_at)}` : ''}
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#737373]">Not uploaded yet</div>
                    )}
                  </div>
                </div>

                {meta ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleViewPdf(docType, meta)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] disabled:opacity-50 dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
                    >
                      <Eye className="h-3 w-3" /> {isBusy ? 'Loading...' : 'View'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDownloadPdf(docType, meta)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#C99B56] px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#B88B43] disabled:opacity-50"
                    >
                      <Download className="h-3 w-3" /> Download
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowEdit(true)}
                    className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-[#C99B56]"
                  >
                    Upload PDF
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Project Images (Strictly Project-level only, Categorized) */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[#C99B56]" />
            <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
              Project Images ({images.length})
            </h2>
          </div>
          <span className="rounded bg-[#FBF6EE] px-2 py-0.5 text-[10px] font-semibold text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]">
            Project-Level Photos Only (Separate from Unit Photos)
          </span>
        </div>

        {images.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', ...PROJECT_IMAGE_CATEGORIES] as const).map((tab) => {
              const count =
                tab === 'All'
                  ? images.length
                  : images.filter((img) => img.image_category === tab).length;
              const active = activeImageTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveImageTab(tab)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'border-[#16273A] bg-[#16273A] text-white dark:border-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#525252] hover:border-[#C99B56] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-[#D4D4D4]'
                  }`}
                >
                  {tab} ({count})
                </button>
              );
            })}
          </div>
        )}

        {images.length === 0 ? (
          <p className="text-xs text-[#737373]">No project images uploaded yet.</p>
        ) : (
          (() => {
            const visibleImages =
              activeImageTab === 'All'
                ? images
                : images.filter((img) => img.image_category === activeImageTab);
            if (visibleImages.length === 0) {
              return (
                <p className="text-xs text-[#737373]">
                  No images uploaded under {activeImageTab} yet.
                </p>
              );
            }
            return (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {visibleImages.map((img) => {
                  const fullIdx = images.findIndex((item) => item.id === img.id);
                  return (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setLightboxIndex(fullIdx >= 0 ? fullIdx : 0)}
                      className="group text-left rounded-xl border border-[#E2E8F0] overflow-hidden bg-[#F8FAFC] hover:border-[#C99B56] transition-colors dark:border-[#1E3349] dark:bg-[#0C141E]"
                    >
                      <div className="relative h-36 bg-black/5 overflow-hidden">
                        <img
                          src={img.data_url}
                          alt={img.caption || img.image_category || project.project_name}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                        {images[0]?.id === img.id && (
                          <span className="absolute top-2 left-2 rounded bg-[#C99B56] px-1.5 py-0.5 text-[10px] font-bold text-[#16273A]">
                            Cover
                          </span>
                        )}
                        <span className="absolute bottom-2 right-2 rounded-md bg-black/65 p-1 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                          <Maximize2 className="h-3 w-3" />
                        </span>
                      </div>
                      <div className="px-2.5 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="rounded bg-[#FBF6EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]">
                            {img.image_category || 'General'}
                          </span>
                        </div>
                        {img.caption && (
                          <div className="text-[11px] font-medium truncate text-[#525252] dark:text-[#D4D4D4]">
                            {img.caption}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })()
        )}
      </div>
        </div>
      )}

      {/* TAB 4: LINKED PROPERTY UNITS */}
      {activeTab === 'units' && (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#C99B56]" />
              <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                Linked Property Units ({properties.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onAddPropertyForProject(project)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
            >
              <Plus className="h-3.5 w-3.5" /> Add Unit in {project.project_name}
            </button>
          </div>

          {properties.length === 0 ? (
            <p className="text-xs text-[#737373]">No individual property units recorded under this project yet.</p>
          ) : (
            <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
              <table className="min-w-full text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                  <tr>
                    <th className="px-3 py-2 text-left">Property ID</th>
                    <th className="px-3 py-2 text-left">Unit & Location</th>
                    <th className="px-3 py-2 text-left">Subtype / Config</th>
                    <th className="px-3 py-2 text-left">Transaction</th>
                    <th className="px-3 py-2 text-left">Price</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-left">Ownership</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                  {properties.map((pr) => (
                    <tr
                      key={pr.id}
                      onClick={() => onOpenProperty(pr.id)}
                      className="cursor-pointer hover:bg-[#FBF6EE]/40 dark:hover:bg-[#1A2C40]"
                    >
                      <td className="px-3 py-2.5 font-mono-tabular font-semibold text-[#C99B56]">
                        {pr.property_code}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[#16273A] dark:text-white">
                        {pr.block ? `Block ${pr.block} · ` : ''}Unit {pr.unit_number}
                        {pr.floor ? ` · ${pr.floor}` : ''}
                      </td>
                      <td className="px-3 py-2.5">
                        {pr.property_subtype}
                        {pr.bhk_config ? ` · ${pr.bhk_config}` : ''}
                        {pr.configured_size_value
                          ? ` · ${pr.configured_size_value} ${pr.configured_size_uom || ''}${
                              pr.configured_size_type ? ` (${pr.configured_size_type})` : ''
                            }`
                          : ''}
                      </td>
                      <td className="px-3 py-2.5 font-semibold">{pr.transaction_type}</td>
                      <td className="px-3 py-2.5 font-mono-tabular font-semibold">{formatPropertyPrice(pr)}</td>
                      <td className="px-3 py-2.5">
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
                      <td className="px-3 py-2.5 text-[#525252] dark:text-[#A3A3A3]">{pr.ownership_type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showEdit && (
        <ProjectFormModal
          masters={masters}
          initialProject={project}
          initialImages={images}
          onClose={() => setShowEdit(false)}
          onSaved={() => {
            setShowEdit(false);
            loadDetail();
            onMutated();
          }}
        />
      )}

      {pdfPreview && (
        <ProjectPdfPreviewModal
          title={pdfPreview.title}
          fileName={pdfPreview.fileName}
          blobUrl={pdfPreview.blobUrl}
          onDownload={() => {
            const a = document.createElement('a');
            a.href = pdfPreview.blobUrl;
            a.download = pdfPreview.fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
          }}
          onClose={() => setPdfPreview(null)}
        />
      )}

      {lightboxIndex !== null && images[lightboxIndex] && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/92 p-4 sm:p-6"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="flex items-center justify-between gap-4 text-white pb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="rounded bg-[#C99B56] px-2 py-0.5 text-[11px] font-bold text-[#16273A] shrink-0">
                {images[lightboxIndex].image_category || 'General'}
              </span>
              <span className="text-xs font-semibold truncate">
                {images[lightboxIndex].caption || project.project_name}
              </span>
              <span className="text-[11px] font-mono-tabular text-white/60 shrink-0">
                {lightboxIndex + 1} / {images.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20"
              aria-label="Close lightbox"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {images.length > 1 && (
              <button
                type="button"
                onClick={() => setLightboxIndex((prev) => (prev === null ? 0 : (prev - 1 + images.length) % images.length))}
                className="absolute left-2 sm:left-4 z-10 rounded-full bg-black/60 p-2.5 text-white hover:bg-[#C99B56] hover:text-[#16273A] transition-colors"
                aria-label="Previous image"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            <img
              src={images[lightboxIndex].data_url}
              alt={images[lightboxIndex].caption || images[lightboxIndex].image_category || project.project_name}
              className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
            />

            {images.length > 1 && (
              <button
                type="button"
                onClick={() => setLightboxIndex((prev) => (prev === null ? 0 : (prev + 1) % images.length))}
                className="absolute right-2 sm:right-4 z-10 rounded-full bg-black/60 p-2.5 text-white hover:bg-[#C99B56] hover:text-[#16273A] transition-colors"
                aria-label="Next image"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>

          {images.length > 1 && (
            <div
              className="flex items-center justify-center gap-2 overflow-x-auto pt-3"
              onClick={(e) => e.stopPropagation()}
            >
              {images.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className={`h-12 w-16 shrink-0 rounded-lg overflow-hidden border-2 transition-all ${
                    idx === lightboxIndex
                      ? 'border-[#C99B56] opacity-100 scale-105'
                      : 'border-transparent opacity-55 hover:opacity-90'
                  }`}
                >
                  <img
                    src={img.data_url}
                    alt={img.caption || `Thumbnail ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
