import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  MapPin,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  apiFetch,
  formatAmountInWords,
  getCurrentCrmUser,
  getMobileValidationError,
  handleMobileFieldChange,
  openDatePickerOnClick,
} from '../lib/api.ts';
import { compressImageFile } from '../lib/imageUtils.ts';
import {
  fetchProjectPdfBlob,
  formatPdfFileSize,
  removeProjectPdfDocument,
  uploadProjectPdfDocument,
  validateProjectPdfFile,
} from '../lib/inventoryService.ts';
import {
  APARTMENT_UNIT_TYPES,
  BUILDING_AGE_OPTIONS,
  COMMERCIAL_FLOOR_OPTIONS,
  INVENTORY_AREA_UOMS,
  INVENTORY_RATE_UOMS,
  INVENTORY_SIZE_TYPES,
  MAX_PROJECT_PDF_SIZE_BYTES,
  PENTHOUSE_UNIT_TYPES,
  PROJECT_IMAGE_CATEGORIES,
  PROJECT_OTHER_CHARGE_TYPES,
  PROJECT_OTHER_CHARGE_UOMS,
  PROJECT_STATUS_OPTIONS,
  PROJECT_SUBTYPES_BY_TYPE,
  formatCommercialSubtypes,
  getFloorRangeList,
  parseCommercialSubtypes,
  type ApartmentCategory,
  type ApartmentUnitType,
  type BuildingAgeOption,
  type InventoryAreaUom,
  type InventoryImageRecord,
  type InventoryRateUom,
  type InventorySizeType,
  type MasterItem,
  type PenthouseUnitType,
  type ProjectApartmentConfigRow,
  type ProjectCommercialConfigRow,
  type ProjectCommercialPricingRow,
  type ProjectDeveloperContact,
  type ProjectDocType,
  type ProjectDocumentMeta,
  type ProjectImageCategory,
  type ProjectMapLocation,
  type ProjectOtherChargeRow,
  type ProjectOtherChargeType,
  type ProjectOtherChargeUom,
  type ProjectRecord,
  type ProjectResidentialPricingRow,
  type ProjectShowroomConfigRow,
  type ProjectStatus,
  type ProjectSubType,
  type ProjectType,
} from '../types.ts';
import { ProjectMapPicker } from './ProjectMapPicker.tsx';
import { ProjectPdfPreviewModal } from './ProjectPdfPreviewModal.tsx';

interface LocalImageDraft {
  id: string;
  isExisting: boolean;
  data_url: string;
  image_category: ProjectImageCategory | '';
  caption: string;
  original_category?: ProjectImageCategory | '';
  original_caption?: string;
  original_sort_order?: number;
}

interface LocalPdfDraft {
  existing: ProjectDocumentMeta | null;
  pendingFile: File | null;
  removeExisting: boolean;
}

interface ProjectFormModalProps {
  masters: MasterItem[];
  initialProject?: ProjectRecord | null;
  initialImages?: InventoryImageRecord[];
  onClose: () => void;
  onSaved: (project: ProjectRecord) => void;
}

let draftRowSeq = 0;
const nextDraftId = (prefix: string) => {
  draftRowSeq += 1;
  return `${prefix}_${Date.now()}_${draftRowSeq}`;
};

const parseOptionalNumberInput = (val: string): number | null => {
  if (val.trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
};

const formatProjectSaveError = (err: unknown): string => {
  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (!trimmed) return 'Unable to save project. Please check your details and try again.';

  const jsonStart = trimmed.indexOf('{');
  if (jsonStart !== -1 && (trimmed.startsWith('{') || trimmed.startsWith('Firestore Error:'))) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: string;
        path?: string;
        authInfo?: { userId?: string | null; emailVerified?: boolean };
      };
      const baseErr = parsed.error || '';
      if (baseErr.toLowerCase().includes('missing or insufficient permissions')) {
        if (!parsed.authInfo?.userId) {
          return 'Your sign-in session expired before saving. Please refresh, sign in with Google, and click Save again.';
        }
        if (parsed.authInfo.emailVerified === false) {
          return 'Your Google email must be verified before saving projects.';
        }
        return `Database permission denied while saving${parsed.path ? ` (${parsed.path})` : ''}. Your form entries are still here — please retry or ask Super Admin to verify access.`;
      }
      if (baseErr) return baseErr;
    } catch {
      // fall through to raw message
    }
  }
  return trimmed;
};

const inputCls =
  'w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white';
const labelCls = 'block text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1';

export const ProjectFormModal: React.FC<ProjectFormModalProps> = ({
  masters,
  initialProject = null,
  initialImages = [],
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(initialProject);
  const formScrollRef = useRef<HTMLFormElement | null>(null);
  const [activeSection, setActiveSection] = useState<number>(1);
  const [wizardMode, setWizardMode] = useState<'stepped' | 'all'>('stepped');

  const jumpToSection = (num: number) => {
    setActiveSection(num);
    if (wizardMode === 'stepped') {
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = formScrollRef.current?.querySelector(`[data-form-section="${num}"]`) as HTMLElement | null;
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleFormScroll = () => {
    if (wizardMode === 'stepped') return;
    const container = formScrollRef.current;
    if (!container) return;
    const topOffset = container.getBoundingClientRect().top + 80;
    const sections = container.querySelectorAll<HTMLElement>('[data-form-section]');
    let current = 1;
    sections.forEach((sec) => {
      const idNum = Number(sec.dataset.formSection || 1);
      if (sec.getBoundingClientRect().top <= topOffset) {
        current = idNum;
      }
    });
    setActiveSection(current);
  };

  const localityOptions = useMemo(
    () =>
      masters
        .filter((m) => m.category === 'locality' && m.is_active === 1)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
    [masters]
  );
  const bhkOptions = useMemo(
    () => masters.filter((m) => m.category === 'bhk_config' && m.is_active === 1),
    [masters]
  );

  // 3.1 Basic Project Information
  const [projectName, setProjectName] = useState(initialProject?.project_name || '');
  const [developerName, setDeveloperName] = useState(initialProject?.developer_name || '');
  const [landArea, setLandArea] = useState(
    initialProject?.project_land_area !== null && initialProject?.project_land_area !== undefined
      ? String(initialProject.project_land_area)
      : ''
  );
  const [landAreaUom, setLandAreaUom] = useState<InventoryAreaUom>(
    initialProject?.project_land_area_uom || 'Sq. Yard'
  );
  const [projectType, setProjectType] = useState<ProjectType>(initialProject?.project_type || 'Residential');
  const [propertySubtype, setPropertySubtype] = useState<ProjectSubType>(() => {
    if (
      initialProject?.project_type !== 'Commercial' &&
      initialProject?.property_subtype &&
      PROJECT_SUBTYPES_BY_TYPE.Residential.includes(initialProject.property_subtype as ProjectSubType)
    ) {
      return initialProject.property_subtype as ProjectSubType;
    }
    return 'Apartments';
  });
  const [commercialSubtypes, setCommercialSubtypes] = useState<ProjectSubType[]>(() => {
    if (initialProject?.project_type === 'Commercial') {
      const parsed = parseCommercialSubtypes(initialProject.property_subtype);
      return parsed.length > 0 ? parsed : ['Offices'];
    }
    return ['Offices'];
  });
  const [apartmentCategory, setApartmentCategory] = useState<ApartmentCategory>(
    initialProject?.apartment_category || 'Exclusive Apartments'
  );
  const [projectStatus, setProjectStatus] = useState<ProjectStatus>(
    initialProject?.project_status || 'Under Construction'
  );
  const [possessionDate, setPossessionDate] = useState(initialProject?.possession_date || '');
  const [buildingAge, setBuildingAge] = useState<BuildingAgeOption | ''>(initialProject?.building_age || '');
  const [reraRegistered, setReraRegistered] = useState<boolean>(initialProject?.rera_registered ?? false);
  const [reraNumber, setReraNumber] = useState(initialProject?.rera_number || '');
  const [loadingFactor, setLoadingFactor] = useState(
    initialProject?.loading_factor !== null && initialProject?.loading_factor !== undefined
      ? String(initialProject.loading_factor)
      : ''
  );
  const [totalPhases, setTotalPhases] = useState(
    initialProject?.total_phases !== null && initialProject?.total_phases !== undefined
      ? String(initialProject.total_phases)
      : ''
  );
  const [totalTowers, setTotalTowers] = useState(
    initialProject?.total_towers !== null && initialProject?.total_towers !== undefined
      ? String(initialProject.total_towers)
      : ''
  );
  const [totalBlocks, setTotalBlocks] = useState(
    initialProject?.total_blocks !== null && initialProject?.total_blocks !== undefined
      ? String(initialProject.total_blocks)
      : ''
  );
  const [totalFloors, setTotalFloors] = useState(
    initialProject?.total_floors !== null && initialProject?.total_floors !== undefined
      ? String(initialProject.total_floors)
      : ''
  );
  const [totalUnits, setTotalUnits] = useState(
    initialProject?.total_units !== null && initialProject?.total_units !== undefined
      ? String(initialProject.total_units)
      : ''
  );
  const [basementFloors, setBasementFloors] = useState(
    initialProject?.basement_floors !== null && initialProject?.basement_floors !== undefined
      ? String(initialProject.basement_floors)
      : ''
  );
  const [architectNames, setArchitectNames] = useState<string[]>(
    initialProject?.architect_names && initialProject.architect_names.length > 0
      ? initialProject.architect_names
      : ['']
  );
  const [locality, setLocality] = useState(initialProject?.locality || '');
  const [localityFilter, setLocalityFilter] = useState('');
  const [showLocalitySuggestions, setShowLocalitySuggestions] = useState(false);
  const [mapLocation, setMapLocation] = useState<ProjectMapLocation | null>(
    initialProject?.google_map_location || null
  );
  const [remarks, setRemarks] = useState(initialProject?.remarks || '');

  // 3.5 Developer Sales Contact Details
  const [developerContacts, setDeveloperContacts] = useState<ProjectDeveloperContact[]>(
    initialProject?.developer_contacts || []
  );

  // 4.1 Residential Apartments Configs
  const [apartmentConfigs, setApartmentConfigs] = useState<ProjectApartmentConfigRow[]>(
    initialProject?.apartment_configs || []
  );
  const [showroomConfigs, setShowroomConfigs] = useState<ProjectShowroomConfigRow[]>(
    initialProject?.showroom_configs || []
  );

  // 4.2 Bungalows & Weekend Homes
  const [constructionCompulsory, setConstructionCompulsory] = useState<boolean>(
    initialProject?.construction_compulsory ?? true
  );
  const [minPlotArea, setMinPlotArea] = useState(
    initialProject?.min_plot_area != null ? String(initialProject.min_plot_area) : ''
  );
  const [maxPlotArea, setMaxPlotArea] = useState(
    initialProject?.max_plot_area != null ? String(initialProject.max_plot_area) : ''
  );
  const [plotAreaUom, setPlotAreaUom] = useState<InventoryAreaUom>(
    initialProject?.plot_area_uom || 'Sq. Yard'
  );
  const [minConstructionArea, setMinConstructionArea] = useState(
    initialProject?.min_construction_area != null ? String(initialProject.min_construction_area) : ''
  );
  const [maxConstructionArea, setMaxConstructionArea] = useState(
    initialProject?.max_construction_area != null ? String(initialProject.max_construction_area) : ''
  );
  const [constructionSizeType, setConstructionSizeType] = useState<InventorySizeType>(
    initialProject?.construction_size_type || 'Super Built-Up'
  );
  const [constructionAreaUom, setConstructionAreaUom] = useState<InventoryAreaUom>(
    initialProject?.construction_area_uom || 'Sq. Ft.'
  );
  const [bhkRangeMin, setBhkRangeMin] = useState(initialProject?.bhk_range_min || '');
  const [bhkRangeMax, setBhkRangeMax] = useState(initialProject?.bhk_range_max || '');

  // 4.3 Commercial Projects (Multi-Row Configs Table)
  const [commercialConfigs, setCommercialConfigs] = useState<ProjectCommercialConfigRow[]>(
    initialProject?.commercial_configs || []
  );

  // 5. Project-Level Pricing Reference
  const [residentialPricing, setResidentialPricing] = useState<ProjectResidentialPricingRow[]>(
    initialProject?.residential_pricing || []
  );
  const [commercialPricing, setCommercialPricing] = useState<ProjectCommercialPricingRow[]>(
    initialProject?.commercial_pricing || []
  );
  const [otherCharges, setOtherCharges] = useState<ProjectOtherChargeRow[]>(
    initialProject?.other_charges || []
  );

  // Project Images (kept separate from Property photos)
  const [images, setImages] = useState<LocalImageDraft[]>(() =>
    initialImages.map((img, idx) => ({
      id: img.id,
      isExisting: true,
      data_url: img.data_url,
      image_category: img.image_category || '',
      caption: img.caption || '',
      original_category: img.image_category || '',
      original_caption: img.caption || '',
      original_sort_order: idx,
    }))
  );
  const [activeImageTab, setActiveImageTab] = useState<'All' | ProjectImageCategory>('All');
  const [uploadImageCategory, setUploadImageCategory] = useState<ProjectImageCategory>('Elevation');
  const [removedImageIds, setRemovedImageIds] = useState<string[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);

  // Project PDF Documents (Brochure & Fact Sheet, max 50 MB each)
  const [brochureDraft, setBrochureDraft] = useState<LocalPdfDraft>(() => ({
    existing: initialProject?.brochure_doc || null,
    pendingFile: null,
    removeExisting: false,
  }));
  const [factSheetDraft, setFactSheetDraft] = useState<LocalPdfDraft>(() => ({
    existing: initialProject?.fact_sheet_doc || null,
    pendingFile: null,
    removeExisting: false,
  }));
  const [brochureProgress, setBrochureProgress] = useState<number | null>(null);
  const [factSheetProgress, setFactSheetProgress] = useState<number | null>(null);
  const [loadingDocType, setLoadingDocType] = useState<ProjectDocType | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{
    title: string;
    fileName: string;
    blobUrl: string;
  } | null>(null);
  const savedDraftProjectRef = useRef<ProjectRecord | null>(initialProject);
  const savingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtypeChoices = PROJECT_SUBTYPES_BY_TYPE[projectType];
  const commercialSubtypeChoices = useMemo<ProjectSubType[]>(
    () => (commercialSubtypes.length > 0 ? commercialSubtypes : PROJECT_SUBTYPES_BY_TYPE.Commercial),
    [commercialSubtypes]
  );
  const isBungalowOrWeekend =
    projectType === 'Residential' &&
    (propertySubtype === 'Bungalows' || propertySubtype === 'Weekend Homes');

  const stepCompletion = useMemo<Record<number, boolean>>(
    () => ({
      1: Boolean(
        projectName.trim() &&
          developerName.trim() &&
          locality.trim() &&
          (projectType !== 'Commercial' || commercialSubtypes.length > 0) &&
          (projectStatus === 'Ready to Move' || possessionDate) &&
          (!reraRegistered || reraNumber.trim())
      ),
      2: Boolean(mapLocation),
      3: developerContacts.some((c) => c.contact_person_name.trim() && c.mobile_number.trim()),
      4:
        apartmentConfigs.length > 0 ||
        showroomConfigs.length > 0 ||
        commercialConfigs.length > 0 ||
        Boolean(minPlotArea || maxPlotArea || minConstructionArea || maxConstructionArea),
      5: residentialPricing.length > 0 || commercialPricing.length > 0 || otherCharges.length > 0,
      6: Boolean(
        images.length > 0 ||
          brochureDraft.pendingFile ||
          (!brochureDraft.removeExisting && brochureDraft.existing) ||
          factSheetDraft.pendingFile ||
          (!factSheetDraft.removeExisting && factSheetDraft.existing)
      ),
    }),
    [
      projectName,
      developerName,
      locality,
      projectType,
      commercialSubtypes.length,
      projectStatus,
      possessionDate,
      reraRegistered,
      reraNumber,
      mapLocation,
      developerContacts,
      apartmentConfigs.length,
      showroomConfigs.length,
      commercialConfigs.length,
      minPlotArea,
      maxPlotArea,
      minConstructionArea,
      maxConstructionArea,
      residentialPricing.length,
      commercialPricing.length,
      otherCharges.length,
      images.length,
      brochureDraft,
      factSheetDraft,
    ]
  );

  const handleProjectTypeChange = (nextType: ProjectType) => {
    setProjectType(nextType);
    if (nextType === 'Commercial') {
      setCommercialSubtypes((prev) => (prev.length > 0 ? prev : ['Offices']));
    } else {
      const validSubtypes = PROJECT_SUBTYPES_BY_TYPE[nextType];
      if (!validSubtypes.includes(propertySubtype)) {
        setPropertySubtype(validSubtypes[0]);
      }
    }
  };

  const localitySuggestions = useMemo(() => {
    const q = localityFilter.trim().toLowerCase();
    if (q.length < 2) return [];
    return localityOptions.filter((l) => l.name.toLowerCase().includes(q));
  }, [localityOptions, localityFilter]);

  const filteredLocalities = useMemo(() => {
    const q = localityFilter.trim().toLowerCase();
    const list =
      q.length >= 2
        ? localityOptions.filter((l) => l.name.toLowerCase().includes(q))
        : localityOptions;
    if (locality && !list.some((l) => l.name === locality)) {
      return [{ id: 'current_loc', name: locality } as MasterItem, ...list];
    }
    return list;
  }, [localityOptions, localityFilter, locality]);

  const commercialFloorRange = useMemo(() => {
    const set = new Set<string>();
    for (const cfg of commercialConfigs) {
      for (const fl of getFloorRangeList(cfg.floor_from, cfg.floor_to)) {
        set.add(fl);
      }
    }
    if (set.size === 0) return COMMERCIAL_FLOOR_OPTIONS;
    return COMMERCIAL_FLOOR_OPTIONS.filter((fl) => set.has(fl));
  }, [commercialConfigs]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError(null);
    setUploadingImages(true);
    const chosenCategory: ProjectImageCategory =
      activeImageTab !== 'All' ? activeImageTab : uploadImageCategory;
    try {
      const added: LocalImageDraft[] = [];
      for (const file of files) {
        if (images.length + added.length >= 25) {
          throw new Error('Maximum 25 project images can be attached per project.');
        }
        const dataUrl = await compressImageFile(file);
        added.push({
          id: nextDraftId('pimg'),
          isExisting: false,
          data_url: dataUrl,
          image_category: chosenCategory,
          caption: file.name.replace(/\.[^.]+$/, '').slice(0, 80),
        });
      }
      setImages((prev) => [...prev, ...added]);
    } catch (err) {
      setError((err as Error).message || 'Unable to process image.');
    } finally {
      setUploadingImages(false);
      e.target.value = '';
    }
  };

  const handleRemoveImage = (img: LocalImageDraft) => {
    setImages((prev) => prev.filter((item) => item.id !== img.id));
    if (img.isExisting) {
      setRemovedImageIds((prev) => [...prev, img.id]);
    }
  };

  const handleSetCoverImage = (imgId: string) => {
    setImages((prev) => {
      const idx = prev.findIndex((item) => item.id === imgId);
      if (idx <= 0) return prev;
      const next = prev.slice();
      const [picked] = next.splice(idx, 1);
      next.unshift(picked);
      return next;
    });
  };

  const handleSelectPdf = async (docType: ProjectDocType, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    const label = docType === 'brochure' ? 'Brochure' : 'Fact Sheet';
    try {
      await validateProjectPdfFile(file, label);
      if (docType === 'brochure') {
        setBrochureDraft((prev) => ({ ...prev, pendingFile: file, removeExisting: false }));
      } else {
        setFactSheetDraft((prev) => ({ ...prev, pendingFile: file, removeExisting: false }));
      }
    } catch (err) {
      setError((err as Error).message || `Invalid ${label} PDF file.`);
    }
  };

  const handleRemovePdf = (docType: ProjectDocType) => {
    if (docType === 'brochure') {
      setBrochureDraft((prev) => ({
        ...prev,
        pendingFile: null,
        removeExisting: Boolean(prev.existing),
      }));
    } else {
      setFactSheetDraft((prev) => ({
        ...prev,
        pendingFile: null,
        removeExisting: Boolean(prev.existing),
      }));
    }
  };

  const getPdfBlobForDraft = async (docType: ProjectDocType): Promise<{ blob: Blob; fileName: string } | null> => {
    const draft = docType === 'brochure' ? brochureDraft : factSheetDraft;
    if (draft.pendingFile) {
      return { blob: draft.pendingFile, fileName: draft.pendingFile.name };
    }
    const targetProjectId = savedDraftProjectRef.current?.id || initialProject?.id;
    if (draft.existing && !draft.removeExisting && targetProjectId) {
      const blob = await fetchProjectPdfBlob(targetProjectId, draft.existing);
      return { blob, fileName: draft.existing.file_name };
    }
    return null;
  };

  const handlePreviewPdf = async (docType: ProjectDocType) => {
    setError(null);
    setLoadingDocType(docType);
    try {
      const result = await getPdfBlobForDraft(docType);
      if (!result) return;
      const blobUrl = URL.createObjectURL(result.blob);
      setPdfPreview((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return {
          title: docType === 'brochure' ? 'Project Brochure' : 'Project Fact Sheet',
          fileName: result.fileName,
          blobUrl,
        };
      });
    } catch (err) {
      setError((err as Error).message || 'Unable to load PDF preview.');
    } finally {
      setLoadingDocType(null);
    }
  };

  const handleDownloadPdf = async (docType: ProjectDocType) => {
    setError(null);
    setLoadingDocType(docType);
    try {
      const result = await getPdfBlobForDraft(docType);
      if (!result) return;
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    setError(null);

    const failAtSection = (sectionNum: number, message: string) => {
      setActiveSection(sectionNum);
      setError(message);
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    };

    if (!projectName.trim()) return failAtSection(1, 'Project Name is mandatory.');
    if (!developerName.trim()) return failAtSection(1, 'Developer Name is mandatory.');
    if (projectType === 'Commercial' && commercialSubtypes.length === 0) {
      return failAtSection(1, 'Select at least one Commercial Property Sub Type.');
    }
    if (!locality.trim()) return failAtSection(1, 'Project Location (Locality) is mandatory.');
    if (projectStatus !== 'Ready to Move' && !possessionDate) {
      return failAtSection(1, `Possession Date is mandatory when Project Status is ${projectStatus}.`);
    }
    if (reraRegistered && !reraNumber.trim()) {
      return failAtSection(1, 'RERA Number is mandatory when RERA Registered is Yes.');
    }
    if (landArea !== '') {
      const n = Number(landArea);
      if (!Number.isFinite(n) || n <= 0) {
        return failAtSection(1, 'Project Land Area must be greater than 0.');
      }
    }
    if (loadingFactor !== '') {
      const n = Number(loadingFactor);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return failAtSection(1, 'Loading Factor must be between 0 and 100.');
      }
    }
    const countFields: Array<[string, string]> = [
      ['Total Phases', totalPhases],
      ['Total Units', totalUnits],
      ...(!isBungalowOrWeekend
        ? ([
            ['Total Towers', totalTowers],
            ['Total Blocks', totalBlocks],
            ['Total Floors', totalFloors],
            ['Basement Floors', basementFloors],
          ] as Array<[string, string]>)
        : []),
    ];
    for (const [label, raw] of countFields) {
      if (raw === '') continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        return failAtSection(1, `${label} must be a non-negative whole number.`);
      }
    }

    if (projectType === 'Residential' && propertySubtype === 'Apartments') {
      for (const row of apartmentConfigs) {
        if (!row.block.trim() && !row.bhk.trim() && !row.size) continue;
        if (!row.block.trim() || !row.bhk.trim() || !Number.isFinite(row.size) || row.size <= 0) {
          return failAtSection(
            4,
            `Each Apartment configuration row must include Block, BHK, and a Size greater than 0.`
          );
        }
        if (!row.unit_type) {
          return failAtSection(
            4,
            `Select Unit Type (Simplex, Duplex, Triplex, or Penthouse) for Apartment row Block ${row.block || '?'} · ${row.bhk || ''}.`
          );
        }
        if (row.unit_type === 'Penthouse') {
          if (!row.penthouse_type) {
            return failAtSection(
              4,
              `Select Penthouse Type (Simplex Penthouse, Duplex Penthouse, or Triplex Penthouse) for Block ${row.block || '?'} · ${row.bhk || ''}.`
            );
          }
          if (!row.terrace_area || row.terrace_area <= 0) {
            return failAtSection(
              4,
              `Enter Terrace Area (> 0) for Penthouse row Block ${row.block || '?'} · ${row.bhk || ''}.`
            );
          }
        }
      }
      if (apartmentCategory === 'Apartments with Showrooms') {
        for (const row of showroomConfigs) {
          if (!row.block.trim() && !row.floor.trim() && !row.size) continue;
          if (!row.block.trim() || !row.floor.trim() || !Number.isFinite(row.size) || row.size <= 0) {
            return failAtSection(
              4,
              'Each Showroom configuration row must include Block, Floor, and a Size greater than 0.'
            );
          }
        }
      }
    }

    if (isBungalowOrWeekend) {
      if (minPlotArea !== '' && (!Number.isFinite(Number(minPlotArea)) || Number(minPlotArea) < 0)) {
        return failAtSection(4, 'Minimum Plot Area cannot be negative.');
      }
      if (maxPlotArea !== '' && (!Number.isFinite(Number(maxPlotArea)) || Number(maxPlotArea) < 0)) {
        return failAtSection(4, 'Maximum Plot Area cannot be negative.');
      }
      if (minPlotArea !== '' && maxPlotArea !== '' && Number(minPlotArea) > Number(maxPlotArea)) {
        return failAtSection(4, 'Minimum Plot Area cannot exceed Maximum Plot Area.');
      }
      if (constructionCompulsory) {
        if (minConstructionArea !== '' && (!Number.isFinite(Number(minConstructionArea)) || Number(minConstructionArea) < 0)) {
          return failAtSection(4, 'Minimum Construction Area cannot be negative.');
        }
        if (maxConstructionArea !== '' && (!Number.isFinite(Number(maxConstructionArea)) || Number(maxConstructionArea) < 0)) {
          return failAtSection(4, 'Maximum Construction Area cannot be negative.');
        }
        if (
          minConstructionArea !== '' &&
          maxConstructionArea !== '' &&
          Number(minConstructionArea) > Number(maxConstructionArea)
        ) {
          return failAtSection(4, 'Minimum Construction Area cannot exceed Maximum Construction Area.');
        }
      }
    }

    if (projectType === 'Commercial') {
      for (const cc of commercialConfigs) {
        const hasAnyValue =
          cc.min_size !== null ||
          cc.max_size !== null ||
          Boolean(cc.subtype.trim()) ||
          Boolean(cc.floor_from.trim()) ||
          Boolean(cc.floor_to.trim());
        if (!hasAnyValue) continue;
        if (!cc.subtype.trim()) {
          return failAtSection(4, 'Sub Type is required in Commercial Configuration rows.');
        }
        if (!cc.floor_from.trim() || !cc.floor_to.trim()) {
          return failAtSection(4, `Floor Range From and To are required for ${cc.subtype}.`);
        }
        if (
          (cc.min_size !== null && cc.min_size < 0) ||
          (cc.max_size !== null && cc.max_size < 0)
        ) {
          return failAtSection(4, `Commercial sizes cannot be negative (${cc.subtype}).`);
        }
        if (cc.min_size !== null && cc.max_size !== null && cc.min_size > cc.max_size) {
          return failAtSection(4, `Commercial Minimum Size cannot exceed Maximum Size (${cc.subtype}).`);
        }
      }
    }

    for (const c of developerContacts) {
      if (!c.contact_person_name.trim() && !c.mobile_number.trim()) continue;
      if (!c.contact_person_name.trim()) {
        return failAtSection(3, 'Contact Person Name is mandatory for each Developer Sales Contact.');
      }
      const mErr = getMobileValidationError(c.mobile_number, { required: true, label: `Mobile (${c.contact_person_name})` });
      if (mErr) return failAtSection(3, mErr);
      if (c.alternate_number) {
        const altErr = getMobileValidationError(c.alternate_number, {
          required: false,
          label: `Alternate mobile (${c.contact_person_name})`,
        });
        if (altErr) return failAtSection(3, altErr);
      }
    }

    if (projectType === 'Residential') {
      for (const rp of residentialPricing) {
        if (rp.pricing_method === 'rate_based') {
          if (
            (rp.regular_rate !== null && rp.regular_rate < 0) ||
            (rp.dp_rate !== null && rp.dp_rate < 0) ||
            (rp.semi_dp_rate !== null && rp.semi_dp_rate < 0)
          ) {
            return failAtSection(5, 'Residential pricing rates cannot be negative.');
          }
        } else {
          if (rp.total_price === null && !rp.bhk.trim()) continue;
          if (
            !rp.bhk.trim() ||
            rp.configured_size === null ||
            !Number.isFinite(rp.configured_size) ||
            rp.configured_size <= 0 ||
            rp.total_price === null ||
            !Number.isFinite(rp.total_price) ||
            rp.total_price <= 0
          ) {
            return failAtSection(
              5,
              'Unit-wise Residential Pricing rows require BHK, exact Configured Size (> 0), and Total Price (> 0).'
            );
          }
        }
      }
    }

    if (projectType === 'Commercial') {
      for (const cp of commercialPricing) {
        if (
          !cp.subtype.trim() &&
          !cp.floor_from.trim() &&
          !cp.floor_to.trim() &&
          cp.min_size === null &&
          cp.max_size === null &&
          cp.rate === null
        ) {
          continue;
        }
        if (!cp.subtype.trim()) {
          return failAtSection(5, 'Sub Type is required in Commercial Pricing rows.');
        }
        if (!cp.floor_from.trim() || !cp.floor_to.trim()) {
          return failAtSection(5, `Floor Range From and To are required in Commercial Pricing (${cp.subtype}).`);
        }
        if (
          (cp.min_size !== null && cp.min_size < 0) ||
          (cp.max_size !== null && cp.max_size < 0) ||
          (cp.rate !== null && cp.rate < 0)
        ) {
          return failAtSection(
            5,
            `Size and Rate cannot be negative (${cp.subtype} · ${cp.floor_from} – ${cp.floor_to}).`
          );
        }
        if (cp.min_size !== null && cp.max_size !== null && cp.min_size > cp.max_size) {
          return failAtSection(
            5,
            `Min Size cannot exceed Max Size (${cp.subtype} · ${cp.floor_from} – ${cp.floor_to}).`
          );
        }
      }
    }

    for (const oc of otherCharges) {
      if (oc.rate !== null && oc.rate < 0) {
        return failAtSection(5, `Rate cannot be negative for Other Charge "${oc.charge_type}".`);
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const commercialMinSizes = commercialConfigs
        .map((c) => c.min_size)
        .filter((n): n is number => n !== null && Number.isFinite(n));
      const commercialMaxSizes = commercialConfigs
        .map((c) => c.max_size)
        .filter((n): n is number => n !== null && Number.isFinite(n));

      const payload: Record<string, unknown> = {
        project_name: projectName.trim(),
        developer_name: developerName.trim(),
        project_land_area: landArea ? Number(landArea) : null,
        project_land_area_uom: landArea ? landAreaUom : null,
        project_type: projectType,
        property_subtype:
          projectType === 'Commercial' ? formatCommercialSubtypes(commercialSubtypes) : propertySubtype,
        ...(projectType === 'Commercial' ? { property_subtypes: commercialSubtypes } : {}),
        apartment_category:
          projectType === 'Residential' && propertySubtype === 'Apartments' ? apartmentCategory : null,
        project_status: projectStatus,
        possession_date: projectStatus !== 'Ready to Move' ? possessionDate : null,
        building_age: projectStatus === 'Ready to Move' && buildingAge ? buildingAge : null,
        rera_registered: reraRegistered,
        rera_number: reraRegistered ? reraNumber.trim() : null,
        loading_factor: loadingFactor ? Number(loadingFactor) : null,
        total_phases: isBungalowOrWeekend && totalPhases !== '' ? Number(totalPhases) : null,
        total_towers: isBungalowOrWeekend ? null : totalTowers !== '' ? Number(totalTowers) : null,
        total_blocks: isBungalowOrWeekend ? null : totalBlocks !== '' ? Number(totalBlocks) : null,
        total_floors: isBungalowOrWeekend ? null : totalFloors !== '' ? Number(totalFloors) : null,
        total_units: totalUnits !== '' ? Number(totalUnits) : null,
        basement_floors: isBungalowOrWeekend ? null : basementFloors !== '' ? Number(basementFloors) : null,
        architect_names: architectNames.map((a) => a.trim()).filter(Boolean),
        locality,
        google_map_location: mapLocation,
        developer_contacts: developerContacts.filter((c) => c.contact_person_name.trim() || c.mobile_number.trim()),
        apartment_configs:
          projectType === 'Residential' && propertySubtype === 'Apartments' ? apartmentConfigs : [],
        showroom_configs:
          projectType === 'Residential' &&
          propertySubtype === 'Apartments' &&
          apartmentCategory === 'Apartments with Showrooms'
            ? showroomConfigs
            : [],
        commercial_configs: projectType === 'Commercial' ? commercialConfigs : [],
        construction_compulsory:
          projectType === 'Residential' &&
          (propertySubtype === 'Bungalows' || propertySubtype === 'Weekend Homes')
            ? constructionCompulsory
            : null,
        min_plot_area: minPlotArea ? Number(minPlotArea) : null,
        max_plot_area: maxPlotArea ? Number(maxPlotArea) : null,
        plot_area_uom: minPlotArea || maxPlotArea ? plotAreaUom : null,
        min_construction_area: constructionCompulsory && minConstructionArea ? Number(minConstructionArea) : null,
        max_construction_area: constructionCompulsory && maxConstructionArea ? Number(maxConstructionArea) : null,
        construction_size_type:
          constructionCompulsory && (minConstructionArea || maxConstructionArea) ? constructionSizeType : null,
        construction_area_uom:
          constructionCompulsory && (minConstructionArea || maxConstructionArea) ? constructionAreaUom : null,
        bhk_range_min: constructionCompulsory && bhkRangeMin ? bhkRangeMin : null,
        bhk_range_max: constructionCompulsory && bhkRangeMax ? bhkRangeMax : null,
        commercial_floor_from:
          projectType === 'Commercial' && commercialConfigs[0] ? commercialConfigs[0].floor_from : null,
        commercial_floor_to:
          projectType === 'Commercial' && commercialConfigs[0] ? commercialConfigs[0].floor_to : null,
        commercial_min_size:
          projectType === 'Commercial' && commercialMinSizes.length > 0 ? Math.min(...commercialMinSizes) : null,
        commercial_max_size:
          projectType === 'Commercial' && commercialMaxSizes.length > 0 ? Math.max(...commercialMaxSizes) : null,
        commercial_size_type:
          projectType === 'Commercial' && commercialConfigs[0] ? commercialConfigs[0].size_type : null,
        commercial_size_uom:
          projectType === 'Commercial' && commercialConfigs[0] ? commercialConfigs[0].uom : null,
        residential_pricing: projectType === 'Residential' ? residentialPricing : [],
        commercial_pricing: projectType === 'Commercial' ? commercialPricing : [],
        other_charges: otherCharges.filter((oc) => oc.rate !== null || (oc.notes && oc.notes.trim().length > 0)),
        remarks: remarks.trim() || null,
      };

      let savedProject: ProjectRecord;
      const targetExistingProject = savedDraftProjectRef.current || (isEdit ? initialProject : null);

      if (targetExistingProject) {
        const indexedImages = images.map((img, idx) => ({ img, idx }));
        payload.removed_image_ids = removedImageIds;
        payload.new_images = indexedImages
          .filter(({ img }) => !img.isExisting)
          .map(({ img, idx }) => ({
            data_url: img.data_url,
            image_category: img.image_category || null,
            caption: img.caption || null,
            sort_order: idx,
          }));
        payload.updated_images = indexedImages
          .filter(
            ({ img, idx }) =>
              img.isExisting &&
              (img.image_category !== (img.original_category || '') ||
                img.caption !== (img.original_caption || '') ||
                idx !== img.original_sort_order)
          )
          .map(({ img, idx }) => ({
            id: img.id,
            image_category: img.image_category || null,
            caption: img.caption || null,
            sort_order: idx,
          }));
        const res = await apiFetch<{ project: ProjectRecord }>(`/api/projects/${targetExistingProject.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        savedProject = res.project;
      } else {
        payload.images = images.map((img) => ({
          data_url: img.data_url,
          image_category: img.image_category || null,
          caption: img.caption || null,
        }));
        const res = await apiFetch<{ project: ProjectRecord; images?: InventoryImageRecord[] }>('/api/projects', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        savedProject = res.project;
        savedDraftProjectRef.current = savedProject;
        if (res.images) {
          setImages(
            res.images.map((img, idx) => ({
              id: img.id,
              isExisting: true,
              data_url: img.data_url,
              image_category: img.image_category || '',
              caption: img.caption || '',
              original_category: img.image_category || '',
              original_caption: img.caption || '',
              original_sort_order: idx,
            }))
          );
          setRemovedImageIds([]);
        }
      }

      const currentUser = getCurrentCrmUser();
      if (currentUser) {
        if (brochureDraft.pendingFile) {
          setBrochureProgress(0);
          const meta = await uploadProjectPdfDocument({
            projectId: savedProject.id,
            docType: 'brochure',
            file: brochureDraft.pendingFile,
            user: currentUser,
            previousDocId: brochureDraft.existing?.doc_id || null,
            onProgress: (pct) => setBrochureProgress(pct),
          });
          savedProject = { ...savedProject, brochure_doc: meta };
          savedDraftProjectRef.current = savedProject;
          setBrochureDraft({ existing: meta, pendingFile: null, removeExisting: false });
          setBrochureProgress(null);
        } else if (brochureDraft.removeExisting && brochureDraft.existing) {
          await removeProjectPdfDocument({
            projectId: savedProject.id,
            docType: 'brochure',
            docId: brochureDraft.existing.doc_id,
            user: currentUser,
          });
          savedProject = { ...savedProject, brochure_doc: null };
          savedDraftProjectRef.current = savedProject;
          setBrochureDraft({ existing: null, pendingFile: null, removeExisting: false });
        }

        if (factSheetDraft.pendingFile) {
          setFactSheetProgress(0);
          const meta = await uploadProjectPdfDocument({
            projectId: savedProject.id,
            docType: 'fact_sheet',
            file: factSheetDraft.pendingFile,
            user: currentUser,
            previousDocId: factSheetDraft.existing?.doc_id || null,
            onProgress: (pct) => setFactSheetProgress(pct),
          });
          savedProject = { ...savedProject, fact_sheet_doc: meta };
          savedDraftProjectRef.current = savedProject;
          setFactSheetDraft({ existing: meta, pendingFile: null, removeExisting: false });
          setFactSheetProgress(null);
        } else if (factSheetDraft.removeExisting && factSheetDraft.existing) {
          await removeProjectPdfDocument({
            projectId: savedProject.id,
            docType: 'fact_sheet',
            docId: factSheetDraft.existing.doc_id,
            user: currentUser,
          });
          savedProject = { ...savedProject, fact_sheet_doc: null };
          savedDraftProjectRef.current = savedProject;
          setFactSheetDraft({ existing: null, pendingFile: null, removeExisting: false });
        }
      }

      onSaved(savedProject);
    } catch (err) {
      const errWithPartial = err as {
        savedProject?: ProjectRecord;
        savedImages?: InventoryImageRecord[];
      };
      if (errWithPartial.savedProject) {
        savedDraftProjectRef.current = errWithPartial.savedProject;
        const savedImgs = errWithPartial.savedImages || [];
        setImages((prev) => [
          ...savedImgs.map(
            (img, idx): LocalImageDraft => ({
              id: img.id,
              isExisting: true,
              data_url: img.data_url,
              image_category: (img.image_category || '') as ProjectImageCategory | '',
              caption: img.caption || '',
              original_category: (img.image_category || '') as ProjectImageCategory | '',
              original_caption: img.caption || '',
              original_sort_order: idx,
            })
          ),
          ...prev.slice(savedImgs.length),
        ]);
        setRemovedImageIds([]);
      }
      setError(formatProjectSaveError(err));
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      savingRef.current = false;
      setSaving(false);
      setBrochureProgress(null);
      setFactSheetProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 overflow-y-auto">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl dark:border-[#1E3349] dark:bg-[#121E2C]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E3349] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#16273A] text-[#C99B56] flex items-center justify-center dark:bg-[#C99B56] dark:text-[#16273A]">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                {isEdit ? `Edit Project · ${initialProject?.project_code}` : 'Create New Project Master'}
              </h2>
              <p className="text-[11px] text-[#737373]">
                Standardized project catalogue reused by all individual unit records in Property Master.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#737373] hover:bg-[#F8FAFC] hover:text-[#16273A] dark:hover:bg-[#1A2C40] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section Stepper & View Toggle Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC]/80 shrink-0 dark:border-[#1E3349] dark:bg-[#0C141E]/80">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
            {[
              { num: 1, label: '1. Basic Info' },
              { num: 2, label: '2. Map Location' },
              { num: 3, label: '3. Contacts' },
              { num: 4, label: '4. Config & Sizes' },
              { num: 5, label: '5. Pricing' },
              { num: 6, label: '6. Media & Docs' },
            ].map((tab) => {
              const isActive = activeSection === tab.num;
              const isComplete = stepCompletion[tab.num];
              return (
                <button
                  key={tab.num}
                  type="button"
                  onClick={() => jumpToSection(tab.num)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                      : isComplete
                      ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'text-[#525252] hover:bg-[#FBF6EE] hover:text-[#16273A] dark:text-[#A3A3A3] dark:hover:bg-[#1A2C40] dark:hover:text-white'
                  }`}
                >
                  {isComplete && (
                    <CheckCircle2
                      className={`h-3 w-3 shrink-0 ${
                        isActive ? 'text-emerald-300 dark:text-[#16273A]' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    />
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-white p-0.5 shrink-0 dark:border-[#1E3349] dark:bg-[#121E2C]">
            <button
              type="button"
              onClick={() => {
                setWizardMode('stepped');
                formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`rounded-md px-2 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                wizardMode === 'stepped'
                  ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                  : 'text-[#525252] hover:text-[#16273A] dark:text-[#A3A3A3] dark:hover:text-white'
              }`}
            >
              Step View
            </button>
            <button
              type="button"
              onClick={() => setWizardMode('all')}
              className={`rounded-md px-2 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                wizardMode === 'all'
                  ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                  : 'text-[#525252] hover:text-[#16273A] dark:text-[#A3A3A3] dark:hover:text-white'
              }`}
            >
              All Sections
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form
          id="project-master-form"
          ref={formScrollRef}
          onScroll={handleFormScroll}
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto p-5 space-y-6"
        >
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          {/* SECTION 1: BASIC PROJECT INFORMATION */}
          <section
            data-form-section="1"
            className={`space-y-4 scroll-mt-4 ${
              wizardMode === 'stepped' && activeSection !== 1 ? 'hidden' : ''
            }`}
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
              1. Basic Project Information
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>Project Name *</label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g. Sun Sky Park"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Developer Name *</label>
                <input
                  type="text"
                  value={developerName}
                  onChange={(e) => setDeveloperName(e.target.value)}
                  placeholder="e.g. Sun Builders"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Project Land Area + UOM</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={landArea}
                    onChange={(e) => setLandArea(e.target.value)}
                    placeholder="Area"
                    className={`${inputCls} flex-1 min-w-0`}
                  />
                  <select
                    value={landAreaUom}
                    onChange={(e) => setLandAreaUom(e.target.value as InventoryAreaUom)}
                    className="w-24 shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-2 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                  >
                    {INVENTORY_AREA_UOMS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>Project Type *</label>
                <select
                  value={projectType}
                  onChange={(e) => handleProjectTypeChange(e.target.value as ProjectType)}
                  className={inputCls}
                >
                  <option value="Residential">Residential</option>
                  <option value="Commercial">Commercial</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>
                  Property Sub Type * {projectType === 'Commercial' ? '(Multi-Select)' : ''}
                </label>
                {projectType === 'Commercial' ? (
                  <div className="space-y-1">
                    <div className="flex flex-wrap gap-1.5">
                      {PROJECT_SUBTYPES_BY_TYPE.Commercial.map((sub) => {
                        const checked = commercialSubtypes.includes(sub);
                        return (
                          <button
                            key={sub}
                            type="button"
                            onClick={() =>
                              setCommercialSubtypes((prev) =>
                                prev.includes(sub) ? prev.filter((item) => item !== sub) : [...prev, sub]
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                              checked
                                ? 'border-[#16273A] bg-[#16273A] text-white dark:border-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]'
                                : 'border-[#E2E8F0] bg-white text-[#525252] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-[#A3A3A3]'
                            }`}
                          >
                            <span
                              className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded border text-[10px] ${
                                checked
                                  ? 'border-white/70 bg-white/20 text-white dark:border-[#16273A]/50 dark:bg-[#16273A]/15 dark:text-[#16273A]'
                                  : 'border-[#CBD5E1] dark:border-[#334155]'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                            {sub}
                          </button>
                        );
                      })}
                    </div>
                    {commercialSubtypes.length === 0 && (
                      <p className="text-[10px] font-medium text-red-600 dark:text-red-400">
                        Select at least one commercial sub type.
                      </p>
                    )}
                  </div>
                ) : (
                  <select
                    value={propertySubtype}
                    onChange={(e) => setPropertySubtype(e.target.value as ProjectSubType)}
                    className={inputCls}
                  >
                    {subtypeChoices.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {projectType === 'Residential' && propertySubtype === 'Apartments' && (
                <div>
                  <label className={labelCls}>Apartment Category *</label>
                  <select
                    value={apartmentCategory}
                    onChange={(e) => setApartmentCategory(e.target.value as ApartmentCategory)}
                    className={inputCls}
                  >
                    <option value="Exclusive Apartments">Exclusive Apartments</option>
                    <option value="Apartments with Showrooms">Apartments with Showrooms</option>
                  </select>
                </div>
              )}

              <div>
                <label className={labelCls}>Project Status *</label>
                <select
                  value={projectStatus}
                  onChange={(e) => setProjectStatus(e.target.value as ProjectStatus)}
                  className={inputCls}
                >
                  {PROJECT_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {projectStatus === 'Ready to Move' ? (
                <div>
                  <label className={labelCls}>Building Age</label>
                  <select
                    value={buildingAge}
                    onChange={(e) => setBuildingAge(e.target.value as BuildingAgeOption | '')}
                    className={inputCls}
                  >
                    <option value="">Select Building Age</option>
                    {BUILDING_AGE_OPTIONS.map((age) => (
                      <option key={age} value={age}>
                        {age}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className={labelCls}>Possession Date *</label>
                  <input
                    type="date"
                    value={possessionDate}
                    onChange={(e) => setPossessionDate(e.target.value)}
                    onClick={openDatePickerOnClick}
                    required
                    className={`${inputCls} cursor-pointer`}
                  />
                </div>
              )}

              <div>
                <label className={labelCls}>RERA Registered? *</label>
                <div className="flex gap-2">
                  {(['Yes', 'No'] as const).map((opt) => {
                    const active = (opt === 'Yes') === reraRegistered;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setReraRegistered(opt === 'Yes')}
                        className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#16273A] bg-[#16273A] text-white dark:border-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]'
                            : 'border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {reraRegistered && (
                <div>
                  <label className={labelCls}>RERA Number *</label>
                  <input
                    type="text"
                    value={reraNumber}
                    onChange={(e) => setReraNumber(e.target.value)}
                    placeholder="e.g. PR/GJ/AHMEDABAD/..."
                    required
                    className={inputCls}
                  />
                </div>
              )}

              <div>
                <label className={labelCls}>Loading Factor (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={loadingFactor}
                  onChange={(e) => setLoadingFactor(e.target.value)}
                  placeholder="e.g. 38"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Project Location (CRM Locality Master) *</label>
                <div className="relative mb-1.5">
                  <input
                    type="text"
                    value={localityFilter}
                    onFocus={() => setShowLocalitySuggestions(true)}
                    onBlur={() => {
                      setTimeout(() => setShowLocalitySuggestions(false), 150);
                    }}
                    onChange={(e) => {
                      setLocalityFilter(e.target.value);
                      setShowLocalitySuggestions(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setShowLocalitySuggestions(false);
                      }
                    }}
                    placeholder="Find localities (type 2+ characters)..."
                    autoComplete="off"
                    className={inputCls}
                  />
                  {showLocalitySuggestions && localityFilter.trim().length >= 2 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 max-h-48 overflow-y-auto rounded-lg border border-[#C99B56]/60 bg-white shadow-lg dark:border-[#C99B56]/40 dark:bg-[#0C141E]">
                      {localitySuggestions.length === 0 ? (
                        <div className="px-3 py-2 text-[11px] text-[#737373]">
                          No matching locality found in CRM master.
                        </div>
                      ) : (
                        localitySuggestions.map((loc) => (
                          <button
                            key={loc.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setLocality(loc.name);
                              setLocalityFilter('');
                              setShowLocalitySuggestions(false);
                            }}
                            className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-[#FBF6EE] dark:hover:bg-[#1A2C40] ${
                              locality === loc.name
                                ? 'bg-[#FBF6EE] font-semibold text-[#16273A] dark:bg-[#1A2C40] dark:text-[#C99B56]'
                                : 'text-[#16273A] dark:text-white'
                            }`}
                          >
                            <span>{loc.name}</span>
                            {locality === loc.name && (
                              <span className="text-[10px] font-semibold text-[#C99B56]">Selected</span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
                <select
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  required
                  className={inputCls}
                >
                  <option value="">Select locality from CRM master (A–Z)...</option>
                  {filteredLocalities.map((loc) => (
                    <option key={loc.id} value={loc.name}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              {isBungalowOrWeekend && (
                <div>
                  <label className={labelCls}>Total Phases (If Available)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={totalPhases}
                    onChange={(e) => setTotalPhases(e.target.value)}
                    placeholder="e.g. 2 (Optional)"
                    className={inputCls}
                  />
                </div>
              )}

              {!isBungalowOrWeekend && (
                <>
                  <div>
                    <label className={labelCls}>Total Towers</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={totalTowers}
                      onChange={(e) => setTotalTowers(e.target.value)}
                      placeholder="e.g. 4"
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Total Blocks</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={totalBlocks}
                      onChange={(e) => setTotalBlocks(e.target.value)}
                      placeholder="e.g. 6"
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Total Floors</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={totalFloors}
                      onChange={(e) => setTotalFloors(e.target.value)}
                      placeholder="e.g. 14"
                      className={inputCls}
                    />
                  </div>
                </>
              )}

              <div>
                <label className={labelCls}>Total Units</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={totalUnits}
                  onChange={(e) => setTotalUnits(e.target.value)}
                  placeholder="e.g. 168"
                  className={inputCls}
                />
              </div>

              {!isBungalowOrWeekend && (
                <div>
                  <label className={labelCls}>Basement Floors</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={basementFloors}
                    onChange={(e) => setBasementFloors(e.target.value)}
                    placeholder="e.g. 2"
                    className={inputCls}
                  />
                </div>
              )}
            </div>

            {/* Architect Names */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className={labelCls}>Architect Name(s)</label>
                <button
                  type="button"
                  onClick={() => setArchitectNames((prev) => [...prev, ''])}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
                >
                  <Plus className="h-3 w-3" /> Add Architect
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {architectNames.map((arch, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={arch}
                      onChange={(e) =>
                        setArchitectNames((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                      }
                      placeholder={`Architect ${idx + 1}`}
                      className={inputCls}
                    />
                    {architectNames.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setArchitectNames((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg border border-[#E2E8F0] p-2 text-red-500 hover:bg-red-50 dark:border-[#1E3349]"
                        aria-label="Remove architect"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className={labelCls}>Project Highlights / Notes</label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Amenities, approach road, total towers, scheme highlights..."
                className={inputCls}
              />
            </div>
          </section>

          {/* SECTION 2: GOOGLE MAP LOCATION */}
          <section
            data-form-section="2"
            className={`space-y-3 scroll-mt-4 ${
              wizardMode === 'all' ? 'pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349]' : ''
            } ${wizardMode === 'stepped' && activeSection !== 2 ? 'hidden' : ''}`}
          >
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#C99B56]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                2. Google Map Location
              </h3>
            </div>
            <ProjectMapPicker value={mapLocation} onChange={setMapLocation} />
          </section>

          {/* SECTION 3: DEVELOPER SALES CONTACT DETAILS */}
          <section
            data-form-section="3"
            className={`space-y-3 scroll-mt-4 ${
              wizardMode === 'all' ? 'pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349]' : ''
            } ${wizardMode === 'stepped' && activeSection !== 3 ? 'hidden' : ''}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                3. Developer Sales Contact Details
              </h3>
              <button
                type="button"
                onClick={() =>
                  setDeveloperContacts((prev) => [
                    ...prev,
                    {
                      id: nextDraftId('dc'),
                      contact_person_name: '',
                      designation: '',
                      mobile_number: '',
                      alternate_number: '',
                      email: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
              >
                <Plus className="h-3.5 w-3.5" /> Add Contact
              </button>
            </div>

            {developerContacts.length === 0 ? (
              <p className="text-xs text-[#737373]">No developer sales contacts added yet.</p>
            ) : (
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                <table className="min-w-full text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                    <tr>
                      <th className="px-3 py-2 text-left">Contact Person Name *</th>
                      <th className="px-3 py-2 text-left">Designation</th>
                      <th className="px-3 py-2 text-left">Mobile Number *</th>
                      <th className="px-3 py-2 text-left">Alternate Number</th>
                      <th className="px-3 py-2 text-left">Email</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                    {developerContacts.map((c, idx) => (
                      <tr key={c.id}>
                        <td className="p-2">
                          <input
                            type="text"
                            value={c.contact_person_name}
                            onChange={(e) =>
                              setDeveloperContacts((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, contact_person_name: e.target.value } : row
                                )
                              )
                            }
                            placeholder="Name"
                            className={inputCls}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={c.designation}
                            onChange={(e) =>
                              setDeveloperContacts((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, designation: e.target.value } : row))
                              )
                            }
                            placeholder="Sales Manager"
                            className={inputCls}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="tel"
                            value={c.mobile_number}
                            onChange={(e) => {
                              const clean = handleMobileFieldChange(e.target.value, c.mobile_number);
                              setDeveloperContacts((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, mobile_number: clean } : row))
                              );
                            }}
                            placeholder="10-digit mobile"
                            className={inputCls}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="tel"
                            value={c.alternate_number || ''}
                            onChange={(e) => {
                              const clean = handleMobileFieldChange(e.target.value, c.alternate_number || '');
                              setDeveloperContacts((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, alternate_number: clean || null } : row))
                              );
                            }}
                            placeholder="Optional"
                            className={inputCls}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="email"
                            value={c.email || ''}
                            onChange={(e) =>
                              setDeveloperContacts((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, email: e.target.value || null } : row
                                )
                              )
                            }
                            placeholder="Optional email"
                            className={inputCls}
                          />
                        </td>
                        <td className="p-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDeveloperContacts((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* SECTION 4: PROJECT CONFIGURATION & SIZE TABLES */}
          <section
            data-form-section="4"
            className={`space-y-4 scroll-mt-4 ${
              wizardMode === 'all' ? 'pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349]' : ''
            } ${wizardMode === 'stepped' && activeSection !== 4 ? 'hidden' : ''}`}
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
              4. Project Configuration & Size Setup
            </h3>

            {projectType === 'Residential' && propertySubtype === 'Apartments' && (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <div className="text-xs font-semibold text-[#16273A] dark:text-white">
                        Apartment Configurations (Exact Unit Size per Row)
                      </div>
                      <div className="text-[11px] text-[#737373]">
                        Each row records one exact Block, BHK, Unit Type, and exact size — no min-to-max range.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setApartmentConfigs((prev) => [
                          ...prev,
                          {
                            id: nextDraftId('apt'),
                            block: 'A',
                            bhk: bhkOptions[0]?.name || '3 BHK',
                            unit_type: 'Simplex',
                            penthouse_type: null,
                            terrace_area: null,
                            terrace_uom: null,
                            size: 0,
                            size_type: 'Super Built-Up',
                            uom: 'Sq. Ft.',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Row
                    </button>
                  </div>

                  {apartmentConfigs.length === 0 ? (
                    <p className="text-xs text-[#737373]">No apartment configuration rows added yet.</p>
                  ) : (
                    <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                      <table className="min-w-full text-xs">
                        <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                          <tr>
                            <th className="px-3 py-2 text-left">Block *</th>
                            <th className="px-3 py-2 text-left">BHK *</th>
                            <th className="px-3 py-2 text-left">Unit Type *</th>
                            <th className="px-3 py-2 text-left">Exact Size *</th>
                            <th className="px-3 py-2 text-left">Carpet / Super Built-Up *</th>
                            <th className="px-3 py-2 text-left">UOM *</th>
                            <th className="px-3 py-2 text-left">Height (ft)</th>
                            <th className="px-2 py-2" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                          {apartmentConfigs.map((row, idx) => (
                            <tr key={row.id} className="align-top">
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={row.block}
                                  onChange={(e) =>
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, block: e.target.value } : r))
                                    )
                                  }
                                  placeholder="A"
                                  className={inputCls}
                                />
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.bhk}
                                  onChange={(e) =>
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, bhk: e.target.value } : r))
                                    )
                                  }
                                  className={inputCls}
                                >
                                  {bhkOptions.map((b) => (
                                    <option key={b.id} value={b.name}>
                                      {b.name}
                                    </option>
                                  ))}
                                  {!bhkOptions.some((b) => b.name === row.bhk) && row.bhk && (
                                    <option value={row.bhk}>{row.bhk}</option>
                                  )}
                                </select>
                              </td>
                              <td className="p-2 min-w-[220px]">
                                <select
                                  value={row.unit_type || ''}
                                  onChange={(e) => {
                                    const nextUnit = (e.target.value || null) as ApartmentUnitType | null;
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              unit_type: nextUnit,
                                              penthouse_type:
                                                nextUnit === 'Penthouse'
                                                  ? r.penthouse_type || 'Simplex Penthouse'
                                                  : null,
                                              terrace_area: nextUnit === 'Penthouse' ? r.terrace_area ?? null : null,
                                              terrace_uom:
                                                nextUnit === 'Penthouse'
                                                  ? r.terrace_uom || r.uom || 'Sq. Ft.'
                                                  : null,
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  {!row.unit_type && <option value="">Select Unit Type...</option>}
                                  {APARTMENT_UNIT_TYPES.map((ut) => (
                                    <option key={ut} value={ut}>
                                      {ut}
                                    </option>
                                  ))}
                                </select>
                                {row.unit_type === 'Penthouse' && (
                                  <div className="mt-1.5 space-y-1.5">
                                    <div>
                                      <div className="mb-0.5 text-[10px] font-semibold text-[#C99B56]">
                                        Penthouse Type *
                                      </div>
                                      <select
                                        value={row.penthouse_type || ''}
                                        onChange={(e) =>
                                          setApartmentConfigs((prev) =>
                                            prev.map((r, i) =>
                                              i === idx
                                                ? {
                                                    ...r,
                                                    penthouse_type: (e.target.value || null) as PenthouseUnitType | null,
                                                  }
                                                : r
                                            )
                                          )
                                        }
                                        className={inputCls}
                                      >
                                        {!row.penthouse_type && <option value="">Select Penthouse Type...</option>}
                                        {PENTHOUSE_UNIT_TYPES.map((pt) => (
                                          <option key={pt} value={pt}>
                                            {pt}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <div className="mb-0.5 text-[10px] font-semibold text-[#C99B56]">
                                        Terrace Area *
                                      </div>
                                      <div className="flex gap-1.5">
                                        <input
                                          type="number"
                                          min="1"
                                          step="any"
                                          value={row.terrace_area ?? ''}
                                          onChange={(e) =>
                                            setApartmentConfigs((prev) =>
                                              prev.map((r, i) =>
                                                i === idx
                                                  ? {
                                                      ...r,
                                                      terrace_area: parseOptionalNumberInput(e.target.value),
                                                      terrace_uom: r.terrace_uom || r.uom || 'Sq. Ft.',
                                                    }
                                                  : r
                                              )
                                            )
                                          }
                                          placeholder="e.g. 650"
                                          className={`${inputCls} flex-1 min-w-0`}
                                        />
                                        <select
                                          value={row.terrace_uom || row.uom || 'Sq. Ft.'}
                                          onChange={(e) =>
                                            setApartmentConfigs((prev) =>
                                              prev.map((r, i) =>
                                                i === idx
                                                  ? { ...r, terrace_uom: e.target.value as InventoryAreaUom }
                                                  : r
                                              )
                                            )
                                          }
                                          className="w-24 shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                                        >
                                          {INVENTORY_AREA_UOMS.map((u) => (
                                            <option key={u} value={u}>
                                              {u}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="1"
                                  step="any"
                                  value={row.size || ''}
                                  onChange={(e) =>
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, size: Number(e.target.value) || 0 } : r
                                      )
                                    )
                                  }
                                  placeholder="1850"
                                  className={inputCls}
                                />
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.size_type || 'Super Built-Up'}
                                  onChange={(e) =>
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, size_type: e.target.value as InventorySizeType }
                                          : r
                                      )
                                    )
                                  }
                                  className={inputCls}
                                >
                                  {INVENTORY_SIZE_TYPES.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.uom}
                                  onChange={(e) =>
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, uom: e.target.value as InventoryAreaUom } : r
                                      )
                                    )
                                  }
                                  className={inputCls}
                                >
                                  {INVENTORY_AREA_UOMS.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.height_ft ?? ''}
                                  onChange={(e) =>
                                    setApartmentConfigs((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, height_ft: parseOptionalNumberInput(e.target.value) } : r
                                      )
                                    )
                                  }
                                  placeholder="e.g. 11"
                                  className={inputCls}
                                />
                              </td>
                              <td className="p-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setApartmentConfigs((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {apartmentCategory === 'Apartments with Showrooms' && (
                  <div className="pt-3 border-t border-dashed border-[#E2E8F0] dark:border-[#1E3349]">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <div className="text-xs font-semibold text-[#16273A] dark:text-white">
                          Showroom Configurations (Separate Table)
                        </div>
                        <div className="text-[11px] text-[#737373]">
                          Commercial showroom units attached to this Apartments with Showrooms project.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setShowroomConfigs((prev) => [
                            ...prev,
                            {
                              id: nextDraftId('shr'),
                              block: 'A',
                              floor: 'Ground Floor',
                              size: 0,
                              size_type: 'Super Built-Up',
                              uom: 'Sq. Ft.',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Showroom Row
                      </button>
                    </div>

                    {showroomConfigs.length === 0 ? (
                      <p className="text-xs text-[#737373]">No showroom configuration rows added yet.</p>
                    ) : (
                      <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                        <table className="min-w-full text-xs">
                          <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                            <tr>
                              <th className="px-3 py-2 text-left">Block *</th>
                              <th className="px-3 py-2 text-left">Floor *</th>
                              <th className="px-3 py-2 text-left">Exact Size *</th>
                              <th className="px-3 py-2 text-left">Carpet / Super Built-Up *</th>
                              <th className="px-3 py-2 text-left">UOM *</th>
                              <th className="px-3 py-2 text-left">Height (ft)</th>
                              <th className="px-2 py-2" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                            {showroomConfigs.map((row, idx) => (
                              <tr key={row.id}>
                                <td className="p-2">
                                  <input
                                    type="text"
                                    value={row.block}
                                    onChange={(e) =>
                                      setShowroomConfigs((prev) =>
                                        prev.map((r, i) => (i === idx ? { ...r, block: e.target.value } : r))
                                      )
                                    }
                                    placeholder="A"
                                    className={inputCls}
                                  />
                                </td>
                                <td className="p-2">
                                  <select
                                    value={row.floor}
                                    onChange={(e) =>
                                      setShowroomConfigs((prev) =>
                                        prev.map((r, i) => (i === idx ? { ...r, floor: e.target.value } : r))
                                      )
                                    }
                                    className={inputCls}
                                  >
                                    {COMMERCIAL_FLOOR_OPTIONS.slice(0, 6).map((fl) => (
                                      <option key={fl} value={fl}>
                                        {fl}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    min="1"
                                    step="any"
                                    value={row.size || ''}
                                    onChange={(e) =>
                                      setShowroomConfigs((prev) =>
                                        prev.map((r, i) =>
                                          i === idx ? { ...r, size: Number(e.target.value) || 0 } : r
                                        )
                                      )
                                    }
                                    placeholder="1200"
                                    className={inputCls}
                                  />
                                </td>
                                <td className="p-2">
                                  <select
                                    value={row.size_type || 'Super Built-Up'}
                                    onChange={(e) =>
                                      setShowroomConfigs((prev) =>
                                        prev.map((r, i) =>
                                          i === idx
                                            ? { ...r, size_type: e.target.value as InventorySizeType }
                                            : r
                                        )
                                      )
                                    }
                                    className={inputCls}
                                  >
                                    {INVENTORY_SIZE_TYPES.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="p-2">
                                  <select
                                    value={row.uom}
                                    onChange={(e) =>
                                      setShowroomConfigs((prev) =>
                                        prev.map((r, i) =>
                                          i === idx ? { ...r, uom: e.target.value as InventoryAreaUom } : r
                                        )
                                      )
                                    }
                                    className={inputCls}
                                  >
                                    {INVENTORY_AREA_UOMS.map((u) => (
                                      <option key={u} value={u}>
                                        {u}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={row.height_ft ?? ''}
                                    onChange={(e) =>
                                      setShowroomConfigs((prev) =>
                                        prev.map((r, i) =>
                                          i === idx ? { ...r, height_ft: parseOptionalNumberInput(e.target.value) } : r
                                        )
                                      )
                                    }
                                    placeholder="e.g. 14"
                                    className={inputCls}
                                  />
                                </td>
                                <td className="p-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setShowroomConfigs((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {projectType === 'Residential' &&
              (propertySubtype === 'Bungalows' || propertySubtype === 'Weekend Homes') && (
                <div className="space-y-4">
                  <div>
                    <label className={labelCls}>Is Construction Compulsory?</label>
                    <div className="flex gap-2 max-w-xs">
                      {(['Yes', 'No'] as const).map((opt) => {
                        const active = (opt === 'Yes') === constructionCompulsory;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setConstructionCompulsory(opt === 'Yes')}
                            className={`flex-1 rounded-lg border py-2 text-xs font-semibold ${
                              active
                                ? 'border-[#16273A] bg-[#16273A] text-white dark:border-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]'
                                : 'border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelCls}>Minimum Plot Area</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={minPlotArea}
                        onChange={(e) => setMinPlotArea(e.target.value)}
                        placeholder="e.g. 300"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Maximum Plot Area</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={maxPlotArea}
                        onChange={(e) => setMaxPlotArea(e.target.value)}
                        placeholder="e.g. 850"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Plot Area UOM</label>
                      <select
                        value={plotAreaUom}
                        onChange={(e) => setPlotAreaUom(e.target.value as InventoryAreaUom)}
                        className={inputCls}
                      >
                        {INVENTORY_AREA_UOMS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {constructionCompulsory && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
                      <div>
                        <label className={labelCls}>Min Construction Area</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={minConstructionArea}
                          onChange={(e) => setMinConstructionArea(e.target.value)}
                          placeholder="e.g. 2200"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Max Construction Area</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={maxConstructionArea}
                          onChange={(e) => setMaxConstructionArea(e.target.value)}
                          placeholder="e.g. 5400"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Carpet / Super Built-Up</label>
                        <select
                          value={constructionSizeType}
                          onChange={(e) => setConstructionSizeType(e.target.value as InventorySizeType)}
                          className={inputCls}
                        >
                          {INVENTORY_SIZE_TYPES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Construction Area UOM</label>
                        <select
                          value={constructionAreaUom}
                          onChange={(e) => setConstructionAreaUom(e.target.value as InventoryAreaUom)}
                          className={inputCls}
                        >
                          {INVENTORY_AREA_UOMS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>BHK Range (Min)</label>
                        <select
                          value={bhkRangeMin}
                          onChange={(e) => setBhkRangeMin(e.target.value)}
                          className={inputCls}
                        >
                          <option value="">Any</option>
                          {bhkOptions.map((b) => (
                            <option key={b.id} value={b.name}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>BHK Range (Max)</label>
                        <select
                          value={bhkRangeMax}
                          onChange={(e) => setBhkRangeMax(e.target.value)}
                          className={inputCls}
                        >
                          <option value="">Any</option>
                          {bhkOptions.map((b) => (
                            <option key={b.id} value={b.name}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}

            {projectType === 'Commercial' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#16273A] dark:text-white">
                      Commercial Configurations & Size Table (Optional)
                    </div>
                    <div className="text-[11px] text-[#737373]">
                      Add multiple rows for different subtypes (Offices, Showrooms, Corporate Houses), floor ranges, and sizes.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCommercialConfigs((prev) => [
                        ...prev,
                        {
                          id: nextDraftId('cc'),
                          subtype: commercialSubtypeChoices[0] || 'Offices',
                          floor_from: 'Ground Floor',
                          floor_to: '10th Floor',
                          min_size: null,
                          max_size: null,
                          size_type: 'Super Built-Up',
                          uom: 'Sq. Ft.',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Commercial Row
                  </button>
                </div>

                {commercialConfigs.length === 0 ? (
                  <p className="text-xs text-[#737373]">
                    No commercial configuration rows added yet. Click &quot;Add Commercial Row&quot; to specify sizes by subtype &amp; floor range.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                    <table className="min-w-full text-xs">
                      <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                        <tr>
                          <th className="px-3 py-2 text-left min-w-[135px]">Sub Type *</th>
                          <th className="px-3 py-2 text-left min-w-[125px]">Floor From *</th>
                          <th className="px-3 py-2 text-left min-w-[125px]">Floor To *</th>
                          <th className="px-3 py-2 text-left min-w-[95px]">Min Size</th>
                          <th className="px-3 py-2 text-left min-w-[95px]">Max Size</th>
                          <th className="px-3 py-2 text-left min-w-[130px]">Carpet / Super Built-Up</th>
                          <th className="px-3 py-2 text-left min-w-[95px]">Size UOM</th>
                          <th className="px-3 py-2 text-left min-w-[90px]">Height (ft)</th>
                          <th className="px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                        {commercialConfigs.map((row, idx) => {
                          const rowSubtypeOptions = commercialSubtypeChoices.includes(row.subtype as ProjectSubType)
                            ? commercialSubtypeChoices
                            : [row.subtype as ProjectSubType, ...commercialSubtypeChoices].filter(Boolean);
                          return (
                            <tr key={row.id}>
                              <td className="p-2">
                                <select
                                  value={row.subtype}
                                  onChange={(e) => {
                                    const nextSub = e.target.value;
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, subtype: nextSub } : r))
                                    );
                                    // Auto sync commercial pricing rows referencing this config
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) =>
                                        cp.config_id === row.id ? { ...cp, subtype: nextSub } : cp
                                      )
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  {rowSubtypeOptions.map((sub) => (
                                    <option key={sub} value={sub}>
                                      {sub}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.floor_from}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, floor_from: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, floor_from: val } : cp))
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  {COMMERCIAL_FLOOR_OPTIONS.map((fl) => (
                                    <option key={fl} value={fl}>
                                      {fl}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.floor_to}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, floor_to: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, floor_to: val } : cp))
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  {COMMERCIAL_FLOOR_OPTIONS.map((fl) => (
                                    <option key={fl} value={fl}>
                                      {fl}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.min_size ?? ''}
                                  onChange={(e) => {
                                    const val = parseOptionalNumberInput(e.target.value);
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, min_size: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, min_size: val } : cp))
                                    );
                                  }}
                                  placeholder="e.g. 500"
                                  className={inputCls}
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.max_size ?? ''}
                                  onChange={(e) => {
                                    const val = parseOptionalNumberInput(e.target.value);
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, max_size: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, max_size: val } : cp))
                                    );
                                  }}
                                  placeholder="e.g. 12000"
                                  className={inputCls}
                                />
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.size_type || 'Super Built-Up'}
                                  onChange={(e) => {
                                    const val = e.target.value as InventorySizeType;
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, size_type: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, size_type: val } : cp))
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  {INVENTORY_SIZE_TYPES.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <select
                                  value={row.uom}
                                  onChange={(e) => {
                                    const val = e.target.value as InventoryAreaUom;
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, uom: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, uom: val } : cp))
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  {INVENTORY_AREA_UOMS.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.height_ft ?? ''}
                                  onChange={(e) => {
                                    const val = parseOptionalNumberInput(e.target.value);
                                    setCommercialConfigs((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, height_ft: val } : r))
                                    );
                                    setCommercialPricing((prev) =>
                                      prev.map((cp) => (cp.config_id === row.id ? { ...cp, height_ft: val } : cp))
                                    );
                                  }}
                                  placeholder="e.g. 15"
                                  className={inputCls}
                                />
                              </td>
                              <td className="p-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCommercialConfigs((prev) => prev.filter((_, i) => i !== idx));
                                    setCommercialPricing((prev) => prev.filter((cp) => cp.config_id !== row.id));
                                  }}
                                  className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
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
            )}
          </section>

          {/* SECTION 5: PROJECT-LEVEL PRICING REFERENCE */}
          <section
            data-form-section="5"
            className={`space-y-3 scroll-mt-4 ${
              wizardMode === 'all' ? 'pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349]' : ''
            } ${wizardMode === 'stepped' && activeSection !== 5 ? 'hidden' : ''}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                  5. Project-Level Pricing Reference (Optional)
                </h3>
                <p className="text-[11px] text-[#737373]">
                  Reference structure only — every unit created in Property Master retains its own property-level price.
                </p>
              </div>
              {projectType === 'Residential' ? (
                <button
                  type="button"
                  onClick={() =>
                    setResidentialPricing((prev) => [
                      ...prev,
                      {
                        id: nextDraftId('rp'),
                        config_id: null,
                        bhk: '',
                        configured_size: null,
                        size_type: null,
                        size_uom: null,
                        pricing_method: 'rate_based',
                        regular_rate: null,
                        dp_rate: null,
                        semi_dp_rate: null,
                        rate_uom: 'Per Sq. Ft.',
                        unit_price_type: 'Basic Price',
                        total_price: null,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Residential Pricing Row
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const seed = commercialConfigs[0];
                    setCommercialPricing((prev) => [
                      ...prev,
                      {
                        id: nextDraftId('cp'),
                        subtype: seed?.subtype || commercialSubtypeChoices[0] || 'Offices',
                        floor_from: seed?.floor_from || commercialFloorRange[0] || 'Ground Floor',
                        floor_to:
                          seed?.floor_to ||
                          commercialFloorRange[commercialFloorRange.length - 1] ||
                          '10th Floor',
                        min_size: seed?.min_size ?? null,
                        max_size: seed?.max_size ?? null,
                        size_type: seed?.size_type || 'Super Built-Up',
                        uom: seed?.uom || 'Sq. Ft.',
                        rate: null,
                        rate_uom: 'Per Sq. Ft.',
                      },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Commercial Pricing Row
                </button>
              )}
            </div>

            {projectType === 'Residential' ? (
              residentialPricing.length === 0 ? (
                <p className="text-xs text-[#737373]">No residential pricing reference rows added.</p>
              ) : (
                <div className="space-y-2.5">
                  {residentialPricing.map((row, idx) => (
                    <div
                      key={row.id}
                      className="rounded-xl border border-[#E2E8F0] p-3 space-y-3 bg-[#F8FAFC]/60 dark:border-[#1E3349] dark:bg-[#0C141E]/60"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setResidentialPricing((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        pricing_method: 'rate_based',
                                        config_id: null,
                                        bhk: '',
                                        configured_size: null,
                                        size_type: null,
                                        size_uom: null,
                                      }
                                    : r
                                )
                              )
                            }
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                              row.pricing_method === 'rate_based'
                                ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                                : 'border border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                            }`}
                          >
                            Rate-Based (Regular / DP / Semi-DP)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setResidentialPricing((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        pricing_method: 'unit_wise',
                                        config_id: r.config_id || apartmentConfigs[0]?.id || null,
                                        bhk: r.bhk || apartmentConfigs[0]?.bhk || bhkOptions[0]?.name || '3 BHK',
                                        configured_size: r.configured_size ?? apartmentConfigs[0]?.size ?? null,
                                        size_type: r.size_type || apartmentConfigs[0]?.size_type || 'Super Built-Up',
                                        size_uom: r.size_uom || apartmentConfigs[0]?.uom || 'Sq. Ft.',
                                        unit_price_type: r.unit_price_type || 'Basic Price',
                                      }
                                    : r
                                )
                              )
                            }
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                              row.pricing_method === 'unit_wise'
                                ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                                : 'border border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                            }`}
                          >
                            Unit-Wise Total (Basic / Box Price)
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setResidentialPricing((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {row.pricing_method === 'rate_based' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className={labelCls}>Rate UOM</label>
                            <select
                              value={row.rate_uom || 'Per Sq. Ft.'}
                              onChange={(e) =>
                                setResidentialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          rate_uom: e.target.value as 'Per Sq. Ft.' | 'Per Sq. Yard',
                                        }
                                      : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              <option value="Per Sq. Ft.">Per Sq. Ft.</option>
                              <option value="Per Sq. Yard">Per Sq. Yard</option>
                            </select>
                          </div>
                          <div>
                            <label className={labelCls}>Regular Rate (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.regular_rate ?? ''}
                              onChange={(e) =>
                                setResidentialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, regular_rate: parseOptionalNumberInput(e.target.value) }
                                      : r
                                  )
                                )
                              }
                              placeholder="e.g. 6500"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className={labelCls}>DP Rate (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.dp_rate ?? ''}
                              onChange={(e) =>
                                setResidentialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, dp_rate: parseOptionalNumberInput(e.target.value) } : r
                                  )
                                )
                              }
                              placeholder="e.g. 6100"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className={labelCls}>Semi-DP Rate (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.semi_dp_rate ?? ''}
                              onChange={(e) =>
                                setResidentialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, semi_dp_rate: parseOptionalNumberInput(e.target.value) }
                                      : r
                                  )
                                )
                              }
                              placeholder="e.g. 6300"
                              className={inputCls}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {apartmentConfigs.length > 0 && (
                              <div>
                                <label className={labelCls}>Configured Size Row</label>
                                <select
                                  value={row.config_id || ''}
                                  onChange={(e) => {
                                    const cfg = apartmentConfigs.find((c) => c.id === e.target.value);
                                    setResidentialPricing((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              config_id: cfg ? cfg.id : null,
                                              bhk: cfg ? cfg.bhk : r.bhk,
                                              configured_size: cfg ? cfg.size : r.configured_size,
                                              size_type: cfg ? cfg.size_type || 'Super Built-Up' : r.size_type,
                                              size_uom: cfg ? cfg.uom : r.size_uom,
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  className={inputCls}
                                >
                                  <option value="">Custom / Manual</option>
                                  {apartmentConfigs.map((cfg) => {
                                    const typeLabel =
                                      cfg.unit_type === 'Penthouse'
                                        ? [
                                            cfg.penthouse_type || 'Penthouse',
                                            cfg.terrace_area
                                              ? `Terrace ${cfg.terrace_area} ${cfg.terrace_uom || cfg.uom}`
                                              : '',
                                          ]
                                            .filter(Boolean)
                                            .join(' · ')
                                        : cfg.unit_type || '';
                                    return (
                                      <option key={cfg.id} value={cfg.id}>
                                        Block {cfg.block} · {cfg.bhk}
                                        {typeLabel ? ` (${typeLabel})` : ''} · {cfg.size} {cfg.uom}
                                        {cfg.size_type ? ` (${cfg.size_type})` : ''}
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>
                            )}

                            <div>
                              <label className={labelCls}>BHK</label>
                              <select
                                value={row.bhk}
                                onChange={(e) =>
                                  setResidentialPricing((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, bhk: e.target.value } : r))
                                  )
                                }
                                className={inputCls}
                              >
                                <option value="">Select BHK...</option>
                                {row.bhk && !bhkOptions.some((b) => b.name === row.bhk) && (
                                  <option value={row.bhk}>{row.bhk}</option>
                                )}
                                {bhkOptions.map((b) => (
                                  <option key={b.id} value={b.name}>
                                    {b.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className={labelCls}>Exact Configured Size</label>
                              <div className="flex gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.configured_size ?? ''}
                                  onChange={(e) =>
                                    setResidentialPricing((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              configured_size: parseOptionalNumberInput(e.target.value),
                                            }
                                          : r
                                      )
                                    )
                                  }
                                  placeholder="1850"
                                  className={`${inputCls} flex-1 min-w-0`}
                                />
                                <select
                                  value={row.size_type || 'Super Built-Up'}
                                  onChange={(e) =>
                                    setResidentialPricing((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, size_type: e.target.value as InventorySizeType }
                                          : r
                                      )
                                    )
                                  }
                                  className="w-28 shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-2 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                                >
                                  {INVENTORY_SIZE_TYPES.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={row.size_uom || 'Sq. Ft.'}
                                  onChange={(e) =>
                                    setResidentialPricing((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, size_uom: e.target.value as InventoryAreaUom }
                                          : r
                                      )
                                    )
                                  }
                                  className="w-24 shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-2 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                                >
                                  {INVENTORY_AREA_UOMS.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className={labelCls}>Unit Price Type</label>
                              <select
                                value={row.unit_price_type || 'Basic Price'}
                                onChange={(e) =>
                                  setResidentialPricing((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? {
                                            ...r,
                                            unit_price_type: e.target.value as 'Basic Price' | 'Box Price',
                                          }
                                        : r
                                    )
                                  )
                                }
                                className={inputCls}
                              >
                                <option value="Basic Price">Basic Price</option>
                                <option value="Box Price">Box Price</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className={labelCls}>
                            Total Unit Price (₹) — {row.unit_price_type || 'Basic Price'}
                          </label>
                          <div className="flex flex-wrap items-center gap-3">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.total_price ?? ''}
                              onChange={(e) =>
                                setResidentialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, total_price: parseOptionalNumberInput(e.target.value) }
                                      : r
                                  )
                                )
                              }
                              placeholder="e.g. 12500000"
                              className={`${inputCls} max-w-xs`}
                            />
                            {row.total_price ? (
                              <span className="text-[11px] font-semibold text-[#C99B56]">
                                ₹{formatAmountInWords(row.total_price)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )
            ) : commercialPricing.length === 0 ? (
              <p className="text-xs text-[#737373]">No commercial pricing rows added.</p>
            ) : (
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                <table className="min-w-full text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                    <tr>
                      <th className="px-3 py-2 text-left min-w-[140px]">Sub Type *</th>
                      <th className="px-3 py-2 text-left min-w-[125px]">Floor From *</th>
                      <th className="px-3 py-2 text-left min-w-[125px]">Floor To *</th>
                      <th className="px-3 py-2 text-left min-w-[95px]">Min Size</th>
                      <th className="px-3 py-2 text-left min-w-[95px]">Max Size</th>
                      <th className="px-3 py-2 text-left min-w-[135px]">Carpet / Super Built-Up</th>
                      <th className="px-3 py-2 text-left min-w-[100px]">Size UOM</th>
                      <th className="px-3 py-2 text-left min-w-[105px]">Rate (₹)</th>
                      <th className="px-3 py-2 text-left min-w-[120px]">Rate UOM</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                    {commercialPricing.map((row, idx) => {
                      const rowSubtypeOptions = commercialSubtypeChoices.includes(row.subtype as ProjectSubType)
                        ? commercialSubtypeChoices
                        : [row.subtype as ProjectSubType, ...commercialSubtypeChoices].filter(Boolean);
                      const floorChoices =
                        commercialConfigs.length > 0 ? commercialFloorRange : COMMERCIAL_FLOOR_OPTIONS;
                      const fromChoices =
                        row.floor_from && !floorChoices.includes(row.floor_from)
                          ? [row.floor_from, ...floorChoices]
                          : floorChoices;
                      const toChoices =
                        row.floor_to && !floorChoices.includes(row.floor_to)
                          ? [row.floor_to, ...floorChoices]
                          : floorChoices;
                      return (
                        <tr key={row.id}>
                          <td className="p-2">
                            <select
                              value={row.subtype}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, subtype: e.target.value } : r))
                                )
                              }
                              className={inputCls}
                            >
                              {rowSubtypeOptions.map((sub) => (
                                <option key={sub} value={sub}>
                                  {sub}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={row.floor_from}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, floor_from: e.target.value } : r))
                                )
                              }
                              className={inputCls}
                            >
                              {fromChoices.map((fl) => (
                                <option key={fl} value={fl}>
                                  {fl}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={row.floor_to}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, floor_to: e.target.value } : r))
                                )
                              }
                              className={inputCls}
                            >
                              {toChoices.map((fl) => (
                                <option key={fl} value={fl}>
                                  {fl}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.min_size ?? ''}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, min_size: parseOptionalNumberInput(e.target.value) } : r
                                  )
                                )
                              }
                              className={inputCls}
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.max_size ?? ''}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, max_size: parseOptionalNumberInput(e.target.value) } : r
                                  )
                                )
                              }
                              className={inputCls}
                            />
                          </td>
                          <td className="p-2">
                            <select
                              value={row.size_type || 'Super Built-Up'}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, size_type: e.target.value as InventorySizeType }
                                      : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              {INVENTORY_SIZE_TYPES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={row.uom}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, uom: e.target.value as InventoryAreaUom } : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              {INVENTORY_AREA_UOMS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.rate ?? ''}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, rate: parseOptionalNumberInput(e.target.value) } : r
                                  )
                                )
                              }
                              placeholder="e.g. 9500"
                              className={inputCls}
                            />
                          </td>
                          <td className="p-2">
                            <select
                              value={row.rate_uom}
                              onChange={(e) =>
                                setCommercialPricing((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, rate_uom: e.target.value as InventoryRateUom } : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              {INVENTORY_RATE_UOMS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setCommercialPricing((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Other Charges Table */}
            <div className="pt-3 border-t border-dashed border-[#E2E8F0] dark:border-[#1E3349] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#16273A] dark:text-white">
                    Other Charges (Optional)
                  </h4>
                  <p className="text-[11px] text-[#737373]">
                    Additional charges such as Package, Maintenance Deposit, Running Maintenance, PLC, FRC, Advocate Fee, or Parking.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOtherCharges((prev) => [
                      ...prev,
                      {
                        id: nextDraftId('oc'),
                        charge_type: 'Other Charges',
                        rate: null,
                        uom: 'Per Sq. Ft.',
                        size_type: 'Super Built-Up',
                        notes: null,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Other Charge
                </button>
              </div>

              {otherCharges.length === 0 ? (
                <p className="text-xs text-[#737373]">No other charges added.</p>
              ) : (
                <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                  <table className="min-w-full text-xs">
                    <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                      <tr>
                        <th className="px-3 py-2 text-left w-14">Sr No.</th>
                        <th className="px-3 py-2 text-left min-w-[175px]">Type of Charges</th>
                        <th className="px-3 py-2 text-left min-w-[115px]">Rate (₹)</th>
                        <th className="px-3 py-2 text-left min-w-[130px]">UOM</th>
                        <th className="px-3 py-2 text-left min-w-[140px]">Carpet / Super Built-Up</th>
                        <th className="px-3 py-2 text-left min-w-[180px]">Notes</th>
                        <th className="px-2 py-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                      {otherCharges.map((row, idx) => (
                        <tr key={row.id}>
                          <td className="p-2 font-mono-tabular text-[#737373] pl-3">{idx + 1}</td>
                          <td className="p-2">
                            <select
                              value={row.charge_type}
                              onChange={(e) =>
                                setOtherCharges((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, charge_type: e.target.value as ProjectOtherChargeType }
                                      : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              {PROJECT_OTHER_CHARGE_TYPES.map((ct) => (
                                <option key={ct} value={ct}>
                                  {ct}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.rate ?? ''}
                              onChange={(e) =>
                                setOtherCharges((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, rate: parseOptionalNumberInput(e.target.value) }
                                      : r
                                  )
                                )
                              }
                              placeholder="e.g. 150"
                              className={inputCls}
                            />
                          </td>
                          <td className="p-2">
                            <select
                              value={row.uom}
                              onChange={(e) =>
                                setOtherCharges((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, uom: e.target.value as ProjectOtherChargeUom } : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              {PROJECT_OTHER_CHARGE_UOMS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={row.size_type || ''}
                              onChange={(e) =>
                                setOtherCharges((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          size_type: e.target.value
                                            ? (e.target.value as InventorySizeType)
                                            : null,
                                        }
                                      : r
                                  )
                                )
                              }
                              className={inputCls}
                            >
                              <option value="">N/A</option>
                              {INVENTORY_SIZE_TYPES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              maxLength={300}
                              value={row.notes || ''}
                              onChange={(e) =>
                                setOtherCharges((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, notes: e.target.value || null } : r
                                  )
                                )
                              }
                              placeholder="Optional notes"
                              className={inputCls}
                            />
                          </td>
                          <td className="p-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setOtherCharges((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* SECTION 6: PROJECT DOCUMENTS (PDF) & CATEGORIZED IMAGES */}
          <section
            data-form-section="6"
            className={`space-y-5 scroll-mt-4 ${
              wizardMode === 'all' ? 'pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349]' : ''
            } ${wizardMode === 'stepped' && activeSection !== 6 ? 'hidden' : ''}`}
          >
            {/* 6A. PDF Document Uploads (Brochure & Fact Sheet, max 50 MB) */}
            <div className="space-y-2.5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                  6. Project Documents & Media
                </h3>
                <p className="text-[11px] text-[#737373]">
                  Upload Project Brochure and Fact Sheet in PDF format (maximum {formatPdfFileSize(MAX_PROJECT_PDF_SIZE_BYTES)} per file).
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(['brochure', 'fact_sheet'] as const).map((docType) => {
                  const isBrochure = docType === 'brochure';
                  const title = isBrochure ? 'Brochure (PDF)' : 'Fact Sheet (PDF)';
                  const draft = isBrochure ? brochureDraft : factSheetDraft;
                  const progress = isBrochure ? brochureProgress : factSheetProgress;
                  const activeFileName =
                    draft.pendingFile?.name || (!draft.removeExisting ? draft.existing?.file_name : null);
                  const activeFileSize =
                    draft.pendingFile?.size ?? (!draft.removeExisting ? draft.existing?.file_size ?? null : null);
                  const isBusy = loadingDocType === docType || progress !== null;

                  return (
                    <div
                      key={docType}
                      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3.5 space-y-2.5 dark:border-[#1E3349] dark:bg-[#0C141E]/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#16273A] text-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]">
                            <FileText className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-[#16273A] dark:text-white">{title}</div>
                            <div className="text-[10px] text-[#737373]">PDF only · Max 50 MB</div>
                          </div>
                        </div>

                        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-[#C99B56]">
                          <Upload className="h-3 w-3" />
                          {activeFileName ? 'Replace PDF' : 'Upload PDF'}
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            disabled={saving || isBusy}
                            onChange={(e) => handleSelectPdf(docType, e)}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {activeFileName ? (
                        <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 space-y-2 dark:border-[#1E3349] dark:bg-[#121E2C]">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-[#16273A] dark:text-white">
                                {activeFileName}
                              </div>
                              <div className="text-[10px] text-[#737373]">
                                {activeFileSize ? formatPdfFileSize(activeFileSize) : 'PDF'}
                                {draft.pendingFile ? ' · Ready to upload on save' : ' · Saved'}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handlePreviewPdf(docType)}
                                className="rounded-md border border-[#E2E8F0] px-2 py-1 text-[10px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
                                title="Preview PDF"
                              >
                                <span className="inline-flex items-center gap-1">
                                  <Eye className="h-3 w-3" /> View
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDownloadPdf(docType)}
                                className="rounded-md border border-[#E2E8F0] p-1 text-[#525252] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#D4D4D4]"
                                title="Download PDF"
                              >
                                <Download className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={saving || isBusy}
                                onClick={() => handleRemovePdf(docType)}
                                className="rounded-md p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                                title="Remove PDF"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {progress !== null && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px] font-medium text-[#C99B56]">
                                <span>Uploading {isBrochure ? 'Brochure' : 'Fact Sheet'}...</span>
                                <span>{progress}%</span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-[#1E3349]">
                                <div
                                  className="h-full bg-[#C99B56] transition-all"
                                  style={{ width: `${progress}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-[#E2E8F0] px-3 py-3 text-center text-[11px] text-[#737373] dark:border-[#1E3349]">
                          No {isBrochure ? 'Brochure' : 'Fact Sheet'} uploaded yet.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 6B. Categorized Project Images (Amenities, Interior, Sample House, Elevation) */}
            <div className="space-y-3 pt-3 border-t border-dashed border-[#E2E8F0] dark:border-[#1E3349]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#16273A] dark:text-white">
                    Project Images ({images.length}/25)
                  </div>
                  <p className="text-[11px] text-[#737373]">
                    Organize photos by type: Amenities, Interior, Sample House, or Elevation. Stored separately from unit photos.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeImageTab === 'All' && (
                    <select
                      value={uploadImageCategory}
                      onChange={(e) => setUploadImageCategory(e.target.value as ProjectImageCategory)}
                      className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
                      aria-label="Upload Image Type"
                    >
                      {PROJECT_IMAGE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          Type: {cat}
                        </option>
                      ))}
                    </select>
                  )}

                  <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-[#C99B56]">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingImages
                      ? 'Processing...'
                      : activeImageTab === 'All'
                      ? `Upload ${uploadImageCategory} Images`
                      : `Upload ${activeImageTab} Images`}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingImages}
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Category Filter Tabs */}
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
                      onClick={() => {
                        setActiveImageTab(tab);
                        if (tab !== 'All') setUploadImageCategory(tab);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                          : 'border border-[#E2E8F0] bg-white text-[#525252] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-[#D4D4D4]'
                      }`}
                    >
                      {tab} ({count})
                    </button>
                  );
                })}
              </div>

              {(() => {
                const visibleImages =
                  activeImageTab === 'All'
                    ? images
                    : images.filter((img) => img.image_category === activeImageTab);
                if (visibleImages.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-[#E2E8F0] p-6 text-center text-xs text-[#737373] dark:border-[#1E3349]">
                      <ImageIcon className="h-5 w-5 mx-auto mb-1 opacity-60" />
                      {activeImageTab === 'All'
                        ? 'No project images uploaded yet.'
                        : `No ${activeImageTab} images uploaded yet.`}
                    </div>
                  );
                }
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {visibleImages.map((img) => {
                      const isCover = images[0]?.id === img.id;
                      return (
                        <div
                          key={img.id}
                          className={`rounded-xl border overflow-hidden bg-[#F8FAFC] dark:bg-[#0C141E] ${
                            isCover
                              ? 'border-[#C99B56] ring-1 ring-[#C99B56]/40'
                              : 'border-[#E2E8F0] dark:border-[#1E3349]'
                          }`}
                        >
                          <div className="relative h-28 bg-black/5">
                            <img src={img.data_url} alt={img.caption || 'Project'} className="h-full w-full object-cover" />
                            {img.image_category && (
                              <span className="absolute top-1.5 left-1.5 rounded bg-[#16273A]/85 px-1.5 py-0.5 text-[10px] font-semibold text-[#C99B56]">
                                {img.image_category}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(img)}
                              className="absolute top-1.5 right-1.5 rounded-full bg-black/70 p-1 text-white hover:bg-red-600"
                              title="Remove image"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                            {isCover ? (
                              <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-[#C99B56] px-1.5 py-0.5 text-[10px] font-bold text-[#16273A] shadow-sm">
                                <Star className="h-2.5 w-2.5 fill-current" /> Cover Photo
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSetCoverImage(img.id)}
                                className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-[#C99B56] hover:text-[#16273A] transition-colors"
                                title="Set as project cover photo"
                              >
                                <Star className="h-2.5 w-2.5" /> Set Cover
                              </button>
                            )}
                          </div>
                          <div className="p-2 space-y-1.5">
                            <select
                              value={img.image_category || ''}
                              onChange={(e) =>
                                setImages((prev) =>
                                  prev.map((row) =>
                                    row.id === img.id
                                      ? {
                                          ...row,
                                          image_category: (e.target.value || '') as ProjectImageCategory | '',
                                        }
                                      : row
                                  )
                                )
                              }
                              className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-[#16273A] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
                            >
                              {!img.image_category && <option value="">Select Image Type...</option>}
                              {PROJECT_IMAGE_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={img.caption}
                              onChange={(e) =>
                                setImages((prev) =>
                                  prev.map((row) => (row.id === img.id ? { ...row, caption: e.target.value } : row))
                                )
                              }
                              placeholder="Caption (optional)"
                              className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] dark:border-[#1E3349] dark:bg-[#121E2C]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </section>
        </form>

        {/* Pinned Footer Navigation & Save Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC]/90 rounded-b-2xl shrink-0 dark:border-[#1E3349] dark:bg-[#0C141E]/90">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#525252] hover:bg-[#F8FAFC] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-[#D4D4D4] dark:hover:bg-[#1A2C40]"
            >
              Cancel
            </button>
            {wizardMode === 'stepped' && (
              <span className="text-[11px] font-medium font-mono-tabular text-[#737373]">
                Step {activeSection} of 6
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {wizardMode === 'stepped' && (
              <>
                <button
                  type="button"
                  disabled={activeSection <= 1}
                  onClick={() => jumpToSection(Math.max(1, activeSection - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#16273A] hover:bg-[#FBF6EE] disabled:opacity-40 whitespace-nowrap dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Back
                </button>
                {activeSection < 6 && (
                  <button
                    type="button"
                    onClick={() => jumpToSection(Math.min(6, activeSection + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#C99B56] bg-[#FBF6EE] px-3.5 py-2 text-xs font-semibold text-[#16273A] hover:bg-[#F5E9D3] whitespace-nowrap dark:bg-[#2A2318] dark:text-[#C99B56]"
                  >
                    Next Step <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
            <button
              type="submit"
              form="project-master-form"
              disabled={saving || uploadingImages}
              className="rounded-lg bg-[#16273A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#20364F] disabled:opacity-60 whitespace-nowrap dark:bg-[#C99B56] dark:text-[#16273A]"
            >
              {saving
                ? 'Saving Project...'
                : isEdit || savedDraftProjectRef.current
                ? 'Save Project Changes'
                : 'Save Project Master'}
            </button>
          </div>
        </div>
      </div>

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
    </div>
  );
};
