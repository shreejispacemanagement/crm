import {
  Building2,
  Home,
  Image as ImageIcon,
  Layers,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  apiFetch,
  formatAmountInWords,
  formatCrmError,
  formatINR,
  getMobileValidationError,
  handleMobileFieldChange,
} from '../lib/api.ts';
import { compressImageFile } from '../lib/imageUtils.ts';
import {
  COMMERCIAL_FLOOR_OPTIONS,
  INVENTORY_AREA_UOMS,
  INVENTORY_RATE_UOMS,
  INVENTORY_SIZE_TYPES,
  PROJECT_OTHER_CHARGE_TYPES,
  PROJECT_OTHER_CHARGE_UOMS,
  PROPERTY_AVAILABILITY_STATUSES,
  PROPERTY_FURNISHING_OPTIONS,
  PROPERTY_OWNERSHIP_TYPES,
  buildFloorOptionsUpTo,
  computePropertyPricingBreakdown,
  getFloorRangeList,
  isAreaBasedOtherChargeUom,
  normalizeInventorySizeType,
  parseCommercialSubtypes,
  parseFloorNumber,
  type InventoryAreaUom,
  type InventoryImageRecord,
  type InventoryRateUom,
  type InventorySizeType,
  type MasterItem,
  type ProjectOtherChargeRow,
  type ProjectOtherChargeType,
  type ProjectOtherChargeUom,
  type ProjectRecord,
  type ProjectSubType,
  type ProjectType,
  type PropertyAvailabilityStatus,
  type PropertyContact,
  type PropertyFurnishingStatus,
  type PropertyOwnershipType,
  type PropertyPricingBasis,
  type PropertyRecord,
  type PropertyTransactionType,
} from '../types.ts';

interface LocalImageDraft {
  id: string;
  isExisting: boolean;
  data_url: string;
  caption: string;
}

interface PropertyFormModalProps {
  masters: MasterItem[];
  preselectedProject?: ProjectRecord | null;
  initialProperty?: PropertyRecord | null;
  initialImages?: InventoryImageRecord[];
  duplicateFromProperty?: PropertyRecord | null;
  onClose: () => void;
  onSaved: (property: PropertyRecord) => void;
  onRequestCreateProject?: () => void;
}

let propDraftSeq = 0;
const nextDraftId = (prefix: string) => {
  propDraftSeq += 1;
  return `${prefix}_${Date.now()}_${propDraftSeq}`;
};

const inputCls =
  'w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white';
const labelCls = 'block text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1';

export const PropertyFormModal: React.FC<PropertyFormModalProps> = ({
  masters,
  preselectedProject = null,
  initialProperty = null,
  initialImages = [],
  duplicateFromProperty = null,
  onClose,
  onSaved,
  onRequestCreateProject,
}) => {
  const isEdit = Boolean(initialProperty);
  const seed = initialProperty || duplicateFromProperty;
  const isDuplicateMode = Boolean(duplicateFromProperty && !initialProperty);
  const formScrollRef = useRef<HTMLFormElement | null>(null);
  const savingRef = useRef(false);
  const [activeSection, setActiveSection] = useState<number>(1);

  const jumpToSection = (num: number) => {
    setActiveSection(num);
    const el = formScrollRef.current?.querySelector(`[data-form-section="${num}"]`) as HTMLElement | null;
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleFormScroll = () => {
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

  const [projectTypeFilter, setProjectTypeFilter] = useState<ProjectType>(
    seed?.project_type || preselectedProject?.project_type || 'Residential'
  );
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectSearch, setProjectSearch] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    seed?.project_id || preselectedProject?.id || ''
  );

  // Unit Subtype (needed when project is Apartments with Showrooms or multi-subtype Commercial)
  const [unitSubtype, setUnitSubtype] = useState<ProjectSubType>(() => {
    if (seed?.property_subtype) return seed.property_subtype;
    if (preselectedProject?.project_type === 'Commercial') {
      return parseCommercialSubtypes(preselectedProject.property_subtype)[0] || 'Offices';
    }
    return (preselectedProject?.property_subtype as ProjectSubType) || 'Apartments';
  });

  const [transactionType, setTransactionType] = useState<PropertyTransactionType>(
    isDuplicateMode
      ? duplicateFromProperty?.transaction_type === 'Sale'
        ? 'Rent'
        : 'Sale'
      : seed?.transaction_type || 'Sale'
  );
  const [availabilityStatus, setAvailabilityStatus] = useState<PropertyAvailabilityStatus>(
    isDuplicateMode ? 'Available' : seed?.availability_status || 'Available'
  );
  const [ownershipType, setOwnershipType] = useState<PropertyOwnershipType>(
    seed?.ownership_type || 'Owner'
  );
  const [propertySource, setPropertySource] = useState<string>(seed?.property_source || '');

  // Unit Details (Section 6.4)
  const [block, setBlock] = useState(seed?.block || '');
  const [floor, setFloor] = useState(seed?.floor || '');
  const [unitNumber, setUnitNumber] = useState(seed?.unit_number || '');
  const [bhkConfig, setBhkConfig] = useState(seed?.bhk_config || '');

  // Pricing (Section 6.8)
  const [pricingBasis, setPricingBasis] = useState<PropertyPricingBasis>(
    seed?.pricing_basis || 'total_price'
  );
  const [priceRate, setPriceRate] = useState(
    !isDuplicateMode && seed?.price_rate != null ? String(seed.price_rate) : ''
  );
  const [priceRateUom, setPriceRateUom] = useState<InventoryRateUom>(
    seed?.price_rate_uom || 'Per Sq. Ft.'
  );
  const [priceRateSizeType, setPriceRateSizeType] = useState<InventorySizeType>(
    normalizeInventorySizeType(seed?.price_rate_size_type) || 'Super Built-Up'
  );
  const [totalPrice, setTotalPrice] = useState(
    !isDuplicateMode && seed?.pricing_basis !== 'per_area' && seed?.total_price != null
      ? String(seed.total_price)
      : ''
  );
  const [otherCharges, setOtherCharges] = useState<ProjectOtherChargeRow[]>(() =>
    !isDuplicateMode && initialProperty?.other_charges && initialProperty.other_charges.length > 0
      ? initialProperty.other_charges.map((oc) => ({ ...oc }))
      : []
  );

  // Area Measurements (Section 6.9)
  const [carpetArea, setCarpetArea] = useState(seed?.carpet_area != null ? String(seed.carpet_area) : '');
  const [carpetAreaUom, setCarpetAreaUom] = useState<InventoryAreaUom>(seed?.carpet_area_uom || 'Sq. Ft.');
  const [builtUpArea, setBuiltUpArea] = useState(
    seed?.built_up_area != null ? String(seed.built_up_area) : ''
  );
  const [builtUpAreaUom, setBuiltUpAreaUom] = useState<InventoryAreaUom>(
    seed?.built_up_area_uom || 'Sq. Ft.'
  );
  const [superBuiltUpArea, setSuperBuiltUpArea] = useState(
    seed?.super_built_up_area != null ? String(seed.super_built_up_area) : ''
  );
  const [superBuiltUpAreaUom, setSuperBuiltUpAreaUom] = useState<InventoryAreaUom>(
    seed?.super_built_up_area_uom || 'Sq. Ft.'
  );
  const [plotArea, setPlotArea] = useState(seed?.plot_area != null ? String(seed.plot_area) : '');
  const [plotAreaUom, setPlotAreaUom] = useState<InventoryAreaUom>(seed?.plot_area_uom || 'Sq. Yard');
  const [constructionArea, setConstructionArea] = useState(
    seed?.construction_area != null ? String(seed.construction_area) : ''
  );
  const [constructionAreaUom, setConstructionAreaUom] = useState<InventoryAreaUom>(
    seed?.construction_area_uom || 'Sq. Ft.'
  );

  // Conditional Furnishing (Section 6.10: ONLY Apartments & Offices)
  const [furnishingStatus, setFurnishingStatus] = useState<PropertyFurnishingStatus | ''>(
    seed?.furnishing_status || ''
  );

  // Conditional Parking (Section 6.11: ALL subtypes except Weekend Homes)
  const [parkingAvailable, setParkingAvailable] = useState<'Yes' | 'No' | ''>(
    seed?.parking_available || ''
  );
  const [coveredParkingCount, setCoveredParkingCount] = useState(
    seed?.covered_parking_count != null ? String(seed.covered_parking_count) : ''
  );
  const [openParkingCount, setOpenParkingCount] = useState(
    seed?.open_parking_count != null ? String(seed.open_parking_count) : ''
  );
  const [parkingRemarks, setParkingRemarks] = useState(seed?.parking_remarks || '');

  // Conditional Commercial Office / Corporate House Layout (Section 6.12)
  const [directorCabins, setDirectorCabins] = useState(
    seed?.director_cabins != null ? String(seed.director_cabins) : '0'
  );
  const [smallCabins, setSmallCabins] = useState(
    seed?.small_cabins != null ? String(seed.small_cabins) : '0'
  );
  const [workstations, setWorkstations] = useState(
    seed?.workstations != null ? String(seed.workstations) : '0'
  );
  const [conferenceRooms, setConferenceRooms] = useState(
    seed?.conference_rooms != null ? String(seed.conference_rooms) : '0'
  );
  const [washrooms, setWashrooms] = useState(
    seed?.washrooms != null ? String(seed.washrooms) : '0'
  );
  const [pantries, setPantries] = useState(seed?.pantries != null ? String(seed.pantries) : '0');
  const [receptionAreas, setReceptionAreas] = useState(
    seed?.reception_areas != null ? String(seed.reception_areas) : '0'
  );

  // Contacts (Section 6.7 — at least 1 required)
  const [contacts, setContacts] = useState<PropertyContact[]>(() =>
    seed?.contacts && seed.contacts.length > 0
      ? seed.contacts.map((c) => ({ ...c, id: nextDraftId('pc') }))
      : [
          {
            id: nextDraftId('pc'),
            contact_name: '',
            mobile_number: '',
            alternate_number: null,
            email: null,
            remarks: null,
          },
        ]
  );

  const [description, setDescription] = useState(seed?.description || '');

  // Unit-Specific Images (Section 6.13)
  const [images, setImages] = useState<LocalImageDraft[]>(() =>
    initialImages.map((img) => ({
      id: img.id,
      isExisting: true,
      data_url: img.data_url,
      caption: img.caption || '',
    }))
  );
  const [removedImageIds, setRemovedImageIds] = useState<string[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setProjectsLoading(true);
    apiFetch<{ projects: ProjectRecord[] }>(
      `/api/projects?project_type=${encodeURIComponent(projectTypeFilter)}&lightweight=1`
    )
      .then((res) => {
        if (!active) return;
        setProjects(res.projects);
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Unable to load projects list.');
      })
      .finally(() => {
        if (active) setProjectsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectTypeFilter]);

  const selectedProject = useMemo(() => {
    const found = projects.find((p) => p.id === selectedProjectId);
    if (found) return found;
    if (
      preselectedProject &&
      preselectedProject.id === selectedProjectId &&
      preselectedProject.project_type === projectTypeFilter
    ) {
      return preselectedProject;
    }
    return null;
  }, [projects, selectedProjectId, preselectedProject, projectTypeFilter]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return projects;
    const qNorm = q.replace(/[-_\s]/g, '');
    return projects.filter((p) => {
      const nameLower = p.project_name.toLowerCase();
      const codeLower = p.project_code.toLowerCase();
      const idLower = p.id.toLowerCase();
      const codeNorm = codeLower.replace(/[-_\s]/g, '');
      const idNorm = idLower.replace(/[-_\s]/g, '');
      return (
        nameLower.includes(q) ||
        codeLower.includes(q) ||
        idLower.includes(q) ||
        (qNorm.length > 0 && (codeNorm.includes(qNorm) || idNorm.includes(qNorm)))
      );
    });
  }, [projects, projectSearch]);

  const handleProjectTypeSwitch = (nextType: ProjectType) => {
    if (nextType === projectTypeFilter) return;
    setProjectTypeFilter(nextType);
    setProjectSearch('');
    setSelectedProjectId('');
    setUnitSubtype(nextType === 'Commercial' ? 'Offices' : 'Apartments');
    setBlock('');
    setFloor('');
    setBhkConfig('');
    if (!isEdit) setOtherCharges([]);
  };

  const handleSelectProject = (projectId: string) => {
    if (projectId !== selectedProjectId && !isEdit) {
      setOtherCharges([]);
    }
    setSelectedProjectId(projectId);
    const proj = projects.find((p) => p.id === projectId);
    if (proj) {
      const nextSub =
        proj.project_type === 'Commercial'
          ? parseCommercialSubtypes(proj.property_subtype)[0] || 'Offices'
          : (proj.property_subtype as ProjectSubType);
      setUnitSubtype(nextSub);
      setBlock('');
      setFloor('');
      setBhkConfig('');
    }
  };

  const propertySourceOptions = useMemo(() => {
    const active = masters
      .filter((m) => m.category === 'property_source' && m.is_active === 1)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map((m) => m.name);
    if (seed?.property_source && !active.includes(seed.property_source)) {
      return [seed.property_source, ...active];
    }
    return active;
  }, [masters, seed?.property_source]);

  const isApartmentsWithShowrooms =
    selectedProject?.project_type === 'Residential' &&
    selectedProject?.property_subtype === 'Apartments' &&
    selectedProject?.apartment_category === 'Apartments with Showrooms';

  const commercialSubtypeOptions = useMemo<ProjectSubType[]>(() => {
    if (selectedProject?.project_type !== 'Commercial') return [];
    const parsed = parseCommercialSubtypes(selectedProject.property_subtype);
    return parsed.length > 0 ? parsed : ['Offices'];
  }, [selectedProject]);

  const isMultiCommercialSubtypes =
    selectedProject?.project_type === 'Commercial' && commercialSubtypeOptions.length > 1;

  const blockOptions = useMemo(() => {
    if (!selectedProject) return [];
    const list =
      unitSubtype === 'Showrooms'
        ? selectedProject.showroom_configs.map((c) => c.block)
        : selectedProject.apartment_configs.map((c) => c.block);
    return Array.from(new Set(list.filter(Boolean)));
  }, [selectedProject, unitSubtype]);

  const bhkMasterOptions = useMemo(
    () => masters.filter((m) => m.category === 'bhk_config' && m.is_active === 1).map((m) => m.name),
    [masters]
  );

  const bhkChoices = useMemo(() => {
    if (!selectedProject) return bhkMasterOptions;
    if (unitSubtype === 'Apartments' && selectedProject.apartment_configs.length > 0) {
      const filtered = selectedProject.apartment_configs
        .filter((c) => !block || c.block === block)
        .map((c) => c.bhk);
      return Array.from(new Set(filtered.filter(Boolean)));
    }
    return bhkMasterOptions;
  }, [selectedProject, unitSubtype, block, bhkMasterOptions]);

  const floorChoices = useMemo(() => {
    if (!selectedProject) return [];
    const maxBuildingFloors =
      selectedProject.total_floors !== null && selectedProject.total_floors >= 0
        ? selectedProject.total_floors
        : null;

    const capFloors = (list: string[]): string[] => {
      if (maxBuildingFloors === null) return list;
      return list.filter((fl) => {
        const n = parseFloorNumber(fl);
        return n === null || n <= maxBuildingFloors;
      });
    };

    if (selectedProject.project_type === 'Commercial') {
      const configs = selectedProject.commercial_configs || [];
      const matching = configs.filter((c) => !unitSubtype || c.subtype === unitSubtype);
      const source = matching.length > 0 ? matching : configs;
      if (source.length > 0) {
        const set = new Set<string>();
        for (const c of source) {
          for (const fl of getFloorRangeList(c.floor_from, c.floor_to)) {
            set.add(fl);
          }
        }
        if (set.size > 0) {
          const ordered = COMMERCIAL_FLOOR_OPTIONS.filter((fl) => set.has(fl));
          const capped = capFloors(ordered);
          if (capped.length > 0) return capped;
        }
      }
      const legacyRange = getFloorRangeList(
        selectedProject.commercial_floor_from,
        selectedProject.commercial_floor_to
      );
      if (legacyRange.length > 0) {
        const capped = capFloors(legacyRange);
        if (capped.length > 0) return capped;
      }
      if (maxBuildingFloors !== null) {
        return buildFloorOptionsUpTo(maxBuildingFloors);
      }
      return COMMERCIAL_FLOOR_OPTIONS;
    }

    if (unitSubtype === 'Showrooms' && selectedProject.showroom_configs.length > 0) {
      const floors = Array.from(
        new Set(selectedProject.showroom_configs.map((c) => c.floor).filter(Boolean))
      );
      const capped = capFloors(floors);
      if (capped.length > 0) return capped;
    }

    if (maxBuildingFloors !== null) {
      return buildFloorOptionsUpTo(maxBuildingFloors);
    }

    return COMMERCIAL_FLOOR_OPTIONS;
  }, [selectedProject, unitSubtype]);

  const showFurnishing = unitSubtype === 'Apartments' || unitSubtype === 'Offices';
  const showParking = unitSubtype !== 'Weekend Homes';
  const showCommercialLayout = unitSubtype === 'Offices' || unitSubtype === 'Corporate Houses';
  const showPlotFields = unitSubtype === 'Bungalows' || unitSubtype === 'Weekend Homes';

  const pricingBreakdown = useMemo(() => {
    const parseNum = (s: string) => {
      if (!s) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    };
    return computePropertyPricingBreakdown({
      pricing_basis: pricingBasis,
      price_rate: parseNum(priceRate),
      price_rate_uom: priceRateUom,
      price_rate_size_type: priceRateSizeType,
      total_price: parseNum(totalPrice),
      super_built_up_area: parseNum(superBuiltUpArea),
      super_built_up_area_uom: superBuiltUpAreaUom,
      carpet_area: parseNum(carpetArea),
      carpet_area_uom: carpetAreaUom,
      other_charges: otherCharges,
    });
  }, [
    pricingBasis,
    priceRate,
    priceRateUom,
    priceRateSizeType,
    totalPrice,
    superBuiltUpArea,
    superBuiltUpAreaUom,
    carpetArea,
    carpetAreaUom,
    otherCharges,
  ]);

  const handleAddProjectOtherCharge = (projCharge: ProjectOtherChargeRow) => {
    const areaBased = isAreaBasedOtherChargeUom(projCharge.uom);
    setOtherCharges((prev) => [
      ...prev,
      {
        id: nextDraftId('poc'),
        charge_type: projCharge.charge_type,
        rate: projCharge.rate,
        uom: projCharge.uom,
        size_type: areaBased
          ? normalizeInventorySizeType(projCharge.size_type) || 'Super Built-Up'
          : null,
        notes: projCharge.notes || null,
      },
    ]);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError(null);
    setUploadingImages(true);
    try {
      const added: LocalImageDraft[] = [];
      for (const file of files) {
        if (images.length + added.length >= 25) {
          throw new Error('Maximum 25 unit photos can be attached per property.');
        }
        const dataUrl = await compressImageFile(file);
        added.push({
          id: nextDraftId('uimg'),
          isExisting: false,
          data_url: dataUrl,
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    setError(null);

    if (!selectedProjectId || !selectedProject) {
      return setError('Selecting an existing Project from Project Master is mandatory.');
    }
    if (!unitNumber.trim()) {
      return setError('Unit Number is mandatory (e.g., A-1203, Shop 12).');
    }
    if (pricingBasis === 'per_area') {
      if (!priceRate || Number(priceRate) <= 0) {
        return setError(`Enter a valid ${transactionType} rate (> 0) for Per-area pricing.`);
      }
    } else {
      if (!totalPrice || Number(totalPrice) <= 0) {
        return setError(`Enter a valid Total ${transactionType === 'Rent' ? 'Rent' : 'Asking'} Price (> 0).`);
      }
    }

    const nonEmptyContacts = contacts.filter((c) => c.contact_name.trim() || c.mobile_number.trim());
    if (nonEmptyContacts.length === 0) {
      return setError('At least one Property Contact with a valid 10-digit Mobile Number is mandatory.');
    }
    for (const c of nonEmptyContacts) {
      const mErr = getMobileValidationError(c.mobile_number, {
        required: true,
        label: `Contact Mobile (${c.contact_name || 'Primary'})`,
      });
      if (mErr) return setError(mErr);
      if (c.alternate_number) {
        const altErr = getMobileValidationError(c.alternate_number, {
          required: false,
          label: `Alternate Mobile (${c.contact_name || 'Contact'})`,
        });
        if (altErr) return setError(altErr);
      }
    }

    const numericChecks: Array<[string, string, boolean]> = [
      ['Carpet Area', carpetArea, false],
      ['Built-up Area', builtUpArea, false],
      ['Super Built-Up Area', superBuiltUpArea, false],
      ...(showPlotFields
        ? ([
            ['Plot Area', plotArea, false],
            ['Construction Area', constructionArea, false],
          ] as Array<[string, string, boolean]>)
        : []),
      ...(showParking && parkingAvailable === 'Yes'
        ? ([
            ['Covered Parking Count', coveredParkingCount, true],
            ['Open Parking Count', openParkingCount, true],
          ] as Array<[string, string, boolean]>)
        : []),
      ...(showCommercialLayout
        ? ([
            ['Director Cabins', directorCabins, true],
            ['Small Cabins', smallCabins, true],
            ['Workstations', workstations, true],
            ['Conference Rooms', conferenceRooms, true],
            ['Washrooms', washrooms, true],
            ['Pantries', pantries, true],
            ['Reception Areas', receptionAreas, true],
          ] as Array<[string, string, boolean]>)
        : []),
    ];
    for (const [label, raw, integerOnly] of numericChecks) {
      if (raw === '' || raw === null || raw === undefined) continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        return setError(`${label} must be 0 or greater.`);
      }
      if (integerOnly && !Number.isInteger(num)) {
        return setError(`${label} must be a whole number.`);
      }
    }

    if (floor && selectedProject.total_floors !== null && selectedProject.total_floors >= 0) {
      const floorNum = parseFloorNumber(floor);
      if (floorNum !== null && floorNum > selectedProject.total_floors) {
        return setError(
          `Selected floor (${floor}) exceeds the project's Total Floors (${selectedProject.total_floors}).`
        );
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        project_id: selectedProjectId,
        property_subtype: unitSubtype,
        transaction_type: transactionType,
        availability_status: availabilityStatus,
        ownership_type: ownershipType,
        property_source: propertySource || null,
        block: block.trim() || null,
        floor: floor.trim() || null,
        unit_number: unitNumber.trim(),
        bhk_config: bhkConfig.trim() || null,
        configured_size_id: null,
        configured_size_label: null,
        configured_size_value: null,
        configured_size_type: null,
        configured_size_uom: null,
        pricing_basis: pricingBasis,
        price_rate: pricingBasis === 'per_area' && priceRate ? Number(priceRate) : null,
        price_rate_uom: pricingBasis === 'per_area' ? priceRateUom : null,
        price_rate_size_type: pricingBasis === 'per_area' ? priceRateSizeType : null,
        total_price:
          pricingBasis === 'total_price' && totalPrice
            ? Number(totalPrice)
            : pricingBasis === 'per_area'
            ? pricingBreakdown.grandTotal
            : null,
        other_charges: otherCharges.filter((oc) => oc.rate !== null || (oc.notes && oc.notes.trim().length > 0)),
        carpet_area: carpetArea ? Number(carpetArea) : null,
        carpet_area_uom: carpetArea ? carpetAreaUom : null,
        built_up_area: builtUpArea ? Number(builtUpArea) : null,
        built_up_area_uom: builtUpArea ? builtUpAreaUom : null,
        super_built_up_area: superBuiltUpArea ? Number(superBuiltUpArea) : null,
        super_built_up_area_uom: superBuiltUpArea ? superBuiltUpAreaUom : null,
        plot_area: showPlotFields && plotArea ? Number(plotArea) : null,
        plot_area_uom: showPlotFields && plotArea ? plotAreaUom : null,
        construction_area: showPlotFields && constructionArea ? Number(constructionArea) : null,
        construction_area_uom: showPlotFields && constructionArea ? constructionAreaUom : null,
        furnishing_status: showFurnishing && furnishingStatus ? furnishingStatus : null,
        parking_available: showParking && parkingAvailable ? parkingAvailable : null,
        covered_parking_count:
          showParking && parkingAvailable === 'Yes' && coveredParkingCount !== ''
            ? Number(coveredParkingCount)
            : null,
        open_parking_count:
          showParking && parkingAvailable === 'Yes' && openParkingCount !== ''
            ? Number(openParkingCount)
            : null,
        parking_remarks: showParking && parkingRemarks.trim() ? parkingRemarks.trim() : null,
        director_cabins: showCommercialLayout && directorCabins !== '' ? Number(directorCabins) : null,
        small_cabins: showCommercialLayout && smallCabins !== '' ? Number(smallCabins) : null,
        workstations: showCommercialLayout && workstations !== '' ? Number(workstations) : null,
        conference_rooms: showCommercialLayout && conferenceRooms !== '' ? Number(conferenceRooms) : null,
        washrooms: showCommercialLayout && washrooms !== '' ? Number(washrooms) : null,
        pantries: showCommercialLayout && pantries !== '' ? Number(pantries) : null,
        reception_areas: showCommercialLayout && receptionAreas !== '' ? Number(receptionAreas) : null,
        contacts: nonEmptyContacts,
        description: description.trim() || null,
      };

      if (isEdit && initialProperty) {
        payload.removed_image_ids = removedImageIds;
        payload.new_images = images
          .filter((img) => !img.isExisting)
          .map((img) => ({ data_url: img.data_url, caption: img.caption || null }));
        const res = await apiFetch<{ property: PropertyRecord }>(`/api/properties/${initialProperty.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onSaved(res.property);
      } else {
        payload.images = images.map((img) => ({ data_url: img.data_url, caption: img.caption || null }));
        const res = await apiFetch<{ property: PropertyRecord }>('/api/properties', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved(res.property);
      }
    } catch (err) {
      setError(formatCrmError(err, 'Unable to save property.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 overflow-y-auto">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl dark:border-[#1E3349] dark:bg-[#121E2C]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E3349] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#16273A] text-[#C99B56] flex items-center justify-center dark:bg-[#C99B56] dark:text-[#16273A]">
              <Home className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                {isEdit
                  ? `Edit Property · ${initialProperty?.property_code}`
                  : isDuplicateMode
                  ? `Create Separate ${transactionType} Record (Unit ${duplicateFromProperty?.unit_number})`
                  : 'Create New Property Master Unit'}
              </h2>
              <p className="text-[11px] text-[#737373]">
                Individual physical unit linked to Project Master. Use separate records if offered for both Sale & Rent.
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

        {/* Section Quick-Jump Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto px-5 py-2 border-b border-[#E2E8F0] bg-[#F8FAFC]/80 shrink-0 dark:border-[#1E3349] dark:bg-[#0C141E]/80">
          {[
            { num: 1, label: '1. Project Link' },
            { num: 2, label: '2. Unit, Source & Floor' },
            { num: 3, label: '3. Areas & Specs' },
            { num: 4, label: '4. Pricing' },
            { num: 5, label: '5. Contacts' },
            { num: 6, label: '6. Photos & Notes' },
          ].map((tab) => (
            <button
              key={tab.num}
              type="button"
              onClick={() => jumpToSection(tab.num)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                activeSection === tab.num
                  ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                  : 'text-[#525252] hover:bg-[#FBF6EE] hover:text-[#16273A] dark:text-[#A3A3A3] dark:hover:bg-[#1A2C40] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Form Body */}
        <form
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

          {/* SECTION 1: MANDATORY PROJECT LINK */}
          <section data-form-section="1" className="space-y-3 scroll-mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#C99B56]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                  1. Linked Project Master (Mandatory)
                </h3>
              </div>
              {onRequestCreateProject && (
                <button
                  type="button"
                  onClick={onRequestCreateProject}
                  className="text-[11px] font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
                >
                  + Create New Project First
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Project Type *</label>
                <div className="flex gap-2">
                  {(['Residential', 'Commercial'] as const).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => handleProjectTypeSwitch(pt)}
                      className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${
                        projectTypeFilter === pt
                          ? 'border-[#16273A] bg-[#16273A] text-white dark:border-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]'
                          : 'border-[#E2E8F0] text-[#525252] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#A3A3A3] dark:hover:bg-[#1A2C40]'
                      }`}
                    >
                      {pt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>Search Project (Name or Project ID)</label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]" />
                  <input
                    type="text"
                    value={projectSearch}
                    onChange={(e) => setProjectSearch(e.target.value)}
                    placeholder={`Search ${projectTypeFilter} project name or PRJ ID...`}
                    className={`${inputCls} pl-8 pr-7`}
                  />
                  {projectSearch && (
                    <button
                      type="button"
                      onClick={() => setProjectSearch('')}
                      aria-label="Clear project search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#737373] hover:text-[#16273A] dark:hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Select {projectTypeFilter} Project *{' '}
                  {!projectsLoading && (
                    <span className="font-normal text-[#737373]">
                      ({filteredProjects.length} {projectSearch.trim() ? 'matching' : 'loaded'})
                    </span>
                  )}
                </label>
                <select
                  value={selectedProjectId}
                  onChange={(e) => handleSelectProject(e.target.value)}
                  required
                  disabled={projectsLoading}
                  className={inputCls}
                >
                  <option value="">
                    {projectsLoading
                      ? `Loading ${projectTypeFilter} projects...`
                      : filteredProjects.length === 0
                      ? `No matching ${projectTypeFilter} projects found`
                      : `Select a ${projectTypeFilter} Project...`}
                  </option>
                  {selectedProject &&
                    !filteredProjects.some((p) => p.id === selectedProject.id) && (
                      <option value={selectedProject.id}>
                        {selectedProject.project_code} — {selectedProject.project_name} ({selectedProject.property_subtype} · {selectedProject.locality})
                      </option>
                    )}
                  {filteredProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.project_code} — {p.project_name} ({p.property_subtype} · {p.locality})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {projectSearch.trim() && !projectsLoading && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 dark:border-[#1E3349] dark:bg-[#0C141E]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#737373] mb-1.5">
                  Quick Match ({filteredProjects.length})
                </div>
                {filteredProjects.length === 0 ? (
                  <div className="text-xs text-[#737373] py-1">
                    No {projectTypeFilter} project matches "{projectSearch.trim()}".
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredProjects.slice(0, 20).map((p) => {
                      const active = p.id === selectedProjectId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            handleSelectProject(p.id);
                            setProjectSearch('');
                          }}
                          className={`text-left rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                            active
                              ? 'border-[#C99B56] bg-[#FBF6EE] text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]'
                              : 'border-[#E2E8F0] bg-white hover:border-[#C99B56] dark:border-[#1E3349] dark:bg-[#121E2C]'
                          }`}
                        >
                          <div className="font-semibold text-[#16273A] dark:text-white truncate">
                            <span className="font-mono-tabular text-[#C99B56] mr-1.5">{p.project_code}</span>
                            {p.project_name}
                          </div>
                          <div className="text-[10px] text-[#737373] truncate">
                            {p.property_subtype} · {p.locality}
                            {p.total_floors !== null ? ` · ${p.total_floors} Floors` : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {selectedProject && (
              <div className="rounded-xl border border-[#C99B56]/40 bg-[#FBF6EE]/60 p-3.5 text-xs grid grid-cols-2 sm:grid-cols-4 gap-3 dark:bg-[#2A2318]/40 dark:border-[#C99B56]/30">
                <div>
                  <div className="text-[10px] uppercase text-[#737373]">Project</div>
                  <div className="font-bold text-[#16273A] dark:text-white">
                    {selectedProject.project_code} · {selectedProject.project_name}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#737373]">Developer</div>
                  <div className="font-semibold text-[#16273A] dark:text-white">
                    {selectedProject.developer_name}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#737373]">Locality</div>
                  <div className="font-semibold text-[#16273A] dark:text-white">{selectedProject.locality}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#737373]">Type, Status & Floors</div>
                  <div className="font-semibold text-[#16273A] dark:text-white">
                    {selectedProject.project_type} · {selectedProject.project_status}
                    {selectedProject.total_floors !== null ? ` · ${selectedProject.total_floors} Floors` : ''}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* SECTION 2: UNIT DETAILS, TRANSACTION, STATUS & OWNERSHIP */}
          <section data-form-section="2" className="space-y-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349] scroll-mt-4">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#C99B56]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                2. Individual Unit Classification & Status
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {isApartmentsWithShowrooms || isMultiCommercialSubtypes ? (
                <div>
                  <label className={labelCls}>
                    Unit Sub Type (
                    {isApartmentsWithShowrooms ? 'Apartments with Showrooms' : 'Commercial Project'}) *
                  </label>
                  <select
                    value={unitSubtype}
                    onChange={(e) => {
                      setUnitSubtype(e.target.value as ProjectSubType);
                      setBlock('');
                      setFloor('');
                    }}
                    className={inputCls}
                  >
                    {(isApartmentsWithShowrooms
                      ? (['Apartments', 'Showrooms'] as ProjectSubType[])
                      : commercialSubtypeOptions.includes(unitSubtype)
                      ? commercialSubtypeOptions
                      : [unitSubtype, ...commercialSubtypeOptions]
                    ).map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className={labelCls}>Property Sub Type</label>
                  <input type="text" readOnly value={unitSubtype} className={`${inputCls} opacity-75`} />
                </div>
              )}

              <div>
                <label className={labelCls}>Transaction Type (One per Record) *</label>
                <div className="flex gap-2">
                  {(['Sale', 'Rent'] as const).map((tx) => (
                    <button
                      key={tx}
                      type="button"
                      onClick={() => setTransactionType(tx)}
                      className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${
                        transactionType === tx
                          ? 'border-[#16273A] bg-[#16273A] text-white dark:border-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]'
                          : 'border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                      }`}
                    >
                      {tx}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>Availability Status *</label>
                <select
                  value={availabilityStatus}
                  onChange={(e) => setAvailabilityStatus(e.target.value as PropertyAvailabilityStatus)}
                  className={inputCls}
                >
                  {PROPERTY_AVAILABILITY_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Ownership Type *</label>
                <select
                  value={ownershipType}
                  onChange={(e) => setOwnershipType(e.target.value as PropertyOwnershipType)}
                  className={inputCls}
                >
                  {PROPERTY_OWNERSHIP_TYPES.map((ow) => (
                    <option key={ow} value={ow}>
                      {ow}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Property Source</label>
                <select
                  value={propertySource}
                  onChange={(e) => setPropertySource(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Select Source...</option>
                  {propertySourceOptions.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Block, Floor, Unit Number, BHK */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className={labelCls}>Block</label>
                {blockOptions.length > 0 ? (
                  <select
                    value={block}
                    onChange={(e) => setBlock(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Select Block</option>
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        Block {b}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={block}
                    onChange={(e) => setBlock(e.target.value)}
                    placeholder="e.g. A / Tower 1"
                    className={inputCls}
                  />
                )}
              </div>

              <div>
                <label className={labelCls}>
                  Floor
                  {selectedProject &&
                  selectedProject.total_floors !== null &&
                  selectedProject.total_floors >= 0 ? (
                    <span className="ml-1 font-normal text-[#737373]">
                      (Max {selectedProject.total_floors})
                    </span>
                  ) : null}
                </label>
                <select
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  disabled={!selectedProject}
                  className={inputCls}
                >
                  <option value="">
                    {selectedProject ? 'Select Floor' : 'Select project first...'}
                  </option>
                  {floorChoices.map((fl) => (
                    <option key={fl} value={fl}>
                      {fl}
                    </option>
                  ))}
                </select>
                {selectedProject && floor && !floorChoices.includes(floor) && (
                  <p className="mt-1 text-[10px] text-amber-600 dark:text-amber-400">
                    Previously saved "{floor}" is outside this project&apos;s current floor range. Please choose a valid floor.
                  </p>
                )}
              </div>

              <div>
                <label className={labelCls}>Unit Number *</label>
                <input
                  type="text"
                  value={unitNumber}
                  onChange={(e) => setUnitNumber(e.target.value)}
                  placeholder="e.g. A-1203 / Shop 12"
                  required
                  className={inputCls}
                />
              </div>

              {(unitSubtype === 'Apartments' ||
                unitSubtype === 'Bungalows' ||
                unitSubtype === 'Weekend Homes') && (
                <div>
                  <label className={labelCls}>BHK / Configuration</label>
                  <select
                    value={bhkConfig}
                    onChange={(e) => setBhkConfig(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Select BHK</option>
                    {bhkChoices.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </section>

          {/* SECTION 3: AREA MEASUREMENTS & UNIT SPECIFICATIONS (BEFORE PRICING) */}
          <section data-form-section="3" className="space-y-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349] scroll-mt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
              3. Area Measurements & Unit Specifications
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>Super Built-Up Area (Optional)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={superBuiltUpArea}
                    onChange={(e) => setSuperBuiltUpArea(e.target.value)}
                    placeholder="Area"
                    className={`${inputCls} flex-1 min-w-0`}
                  />
                  <select
                    value={superBuiltUpAreaUom}
                    onChange={(e) => setSuperBuiltUpAreaUom(e.target.value as InventoryAreaUom)}
                    className="w-[84px] shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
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
                <label className={labelCls}>Carpet Area (Optional)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={carpetArea}
                    onChange={(e) => setCarpetArea(e.target.value)}
                    placeholder="Area"
                    className={`${inputCls} flex-1 min-w-0`}
                  />
                  <select
                    value={carpetAreaUom}
                    onChange={(e) => setCarpetAreaUom(e.target.value as InventoryAreaUom)}
                    className="w-[84px] shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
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
                <label className={labelCls}>Built-up Area (Optional)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={builtUpArea}
                    onChange={(e) => setBuiltUpArea(e.target.value)}
                    placeholder="Area"
                    className={`${inputCls} flex-1 min-w-0`}
                  />
                  <select
                    value={builtUpAreaUom}
                    onChange={(e) => setBuiltUpAreaUom(e.target.value as InventoryAreaUom)}
                    className="w-[84px] shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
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

            {showPlotFields && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Plot Area (Optional)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={plotArea}
                      onChange={(e) => setPlotArea(e.target.value)}
                      placeholder="Plot Area"
                      className={`${inputCls} flex-1 min-w-0`}
                    />
                    <select
                      value={plotAreaUom}
                      onChange={(e) => setPlotAreaUom(e.target.value as InventoryAreaUom)}
                      className="w-[84px] shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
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
                  <label className={labelCls}>Construction Area (Optional)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={constructionArea}
                      onChange={(e) => setConstructionArea(e.target.value)}
                      placeholder="Construction Area"
                      className={`${inputCls} flex-1 min-w-0`}
                    />
                    <select
                      value={constructionAreaUom}
                      onChange={(e) => setConstructionAreaUom(e.target.value as InventoryAreaUom)}
                      className="w-[84px] shrink-0 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-2 text-xs text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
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

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {showFurnishing && (
                <div>
                  <label className={labelCls}>Furnishing Status</label>
                  <select
                    value={furnishingStatus}
                    onChange={(e) => setFurnishingStatus(e.target.value as PropertyFurnishingStatus | '')}
                    className={inputCls}
                  >
                    <option value="">Select Furnishing</option>
                    {PROPERTY_FURNISHING_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {showParking && (
                <>
                  <div>
                    <label className={labelCls}>Parking Available</label>
                    <select
                      value={parkingAvailable}
                      onChange={(e) => setParkingAvailable(e.target.value as 'Yes' | 'No' | '')}
                      className={inputCls}
                    >
                      <option value="">Select</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  </div>

                  {parkingAvailable === 'Yes' && (
                    <>
                      <div>
                        <label className={labelCls}>Covered Parking Slots</label>
                        <input
                          type="number"
                          min="0"
                          value={coveredParkingCount}
                          onChange={(e) => setCoveredParkingCount(e.target.value)}
                          placeholder="e.g. 2"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Open Parking Slots</label>
                        <input
                          type="number"
                          min="0"
                          value={openParkingCount}
                          onChange={(e) => setOpenParkingCount(e.target.value)}
                          placeholder="e.g. 1"
                          className={inputCls}
                        />
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {showParking && (
              <div>
                <label className={labelCls}>Parking Details / Remarks</label>
                <input
                  type="text"
                  value={parkingRemarks}
                  onChange={(e) => setParkingRemarks(e.target.value)}
                  placeholder="e.g. 2 allotted basement covered slots near lift"
                  className={inputCls}
                />
              </div>
            )}

            {/* Commercial Office / Corporate House Layout (PRD Section 6.12) */}
            {showCommercialLayout && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3 dark:border-[#1E3349] dark:bg-[#0C141E]">
                <div className="text-xs font-bold text-[#16273A] dark:text-white">
                  Commercial Office / Corporate House Layout & Facilities (Allow 0 if absent)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                  <div>
                    <label className={labelCls}>Director Cabins</label>
                    <input
                      type="number"
                      min="0"
                      value={directorCabins}
                      onChange={(e) => setDirectorCabins(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Small Cabins</label>
                    <input
                      type="number"
                      min="0"
                      value={smallCabins}
                      onChange={(e) => setSmallCabins(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Workstations</label>
                    <input
                      type="number"
                      min="0"
                      value={workstations}
                      onChange={(e) => setWorkstations(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Conference Rooms</label>
                    <input
                      type="number"
                      min="0"
                      value={conferenceRooms}
                      onChange={(e) => setConferenceRooms(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Washrooms</label>
                    <input
                      type="number"
                      min="0"
                      value={washrooms}
                      onChange={(e) => setWashrooms(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Pantries</label>
                    <input
                      type="number"
                      min="0"
                      value={pantries}
                      onChange={(e) => setPantries(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Reception Areas</label>
                    <input
                      type="number"
                      min="0"
                      value={receptionAreas}
                      onChange={(e) => setReceptionAreas(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* SECTION 4: MANDATORY PROPERTY-SPECIFIC PRICING (AFTER AREA MEASUREMENTS) */}
          <section data-form-section="4" className="space-y-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349] scroll-mt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
              4. Property-Specific {transactionType === 'Rent' ? 'Rent Pricing' : 'Asking Sale Pricing'} (Mandatory)
            </h3>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPricingBasis('total_price')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  pricingBasis === 'total_price'
                    ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                    : 'border border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                }`}
              >
                {transactionType === 'Rent' ? 'Total Monthly Rent' : 'Total Unit Price'}
              </button>
              <button
                type="button"
                onClick={() => setPricingBasis('per_area')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  pricingBasis === 'per_area'
                    ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                    : 'border border-[#E2E8F0] text-[#525252] dark:border-[#1E3349] dark:text-[#A3A3A3]'
                }`}
              >
                Per-Area Rate ({transactionType === 'Rent' ? 'Rent / Area' : 'Rate / Area'})
              </button>
            </div>

            {pricingBasis === 'total_price' ? (
              <div className="max-w-md space-y-1">
                <label className={labelCls}>
                  {transactionType === 'Rent' ? 'Base Monthly Rent Amount (₹) *' : 'Base Asking Sale Price (₹) *'}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={totalPrice}
                    onChange={(e) => setTotalPrice(e.target.value)}
                    placeholder={transactionType === 'Rent' ? 'e.g. 65000' : 'e.g. 14500000'}
                    required
                    className={inputCls}
                  />
                  {totalPrice && Number(totalPrice) > 0 && (
                    <span className="shrink-0 text-xs font-semibold text-[#C99B56]">
                      ₹{formatAmountInWords(totalPrice)}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
                  <div>
                    <label className={labelCls}>
                      {transactionType === 'Rent' ? 'Rent Rate (₹) *' : 'Sale Rate (₹) *'}
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={priceRate}
                      onChange={(e) => setPriceRate(e.target.value)}
                      placeholder={transactionType === 'Rent' ? 'e.g. 75' : 'e.g. 7800'}
                      required
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Rate UOM *</label>
                    <select
                      value={priceRateUom}
                      onChange={(e) => setPriceRateUom(e.target.value as InventoryRateUom)}
                      className={inputCls}
                    >
                      {INVENTORY_RATE_UOMS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Calculate On (Area Basis) *</label>
                    <select
                      value={priceRateSizeType}
                      onChange={(e) => setPriceRateSizeType(e.target.value as InventorySizeType)}
                      className={inputCls}
                    >
                      {INVENTORY_SIZE_TYPES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {pricingBreakdown.missingBaseAreaType && (
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    Enter {pricingBreakdown.missingBaseAreaType} Area in Section 3 above to automatically calculate the total price.
                  </p>
                )}
              </div>
            )}

            {/* Other Charges (Fetched from Project or Added via +) */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3.5 space-y-3 dark:border-[#1E3349] dark:bg-[#0C141E]/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#16273A] dark:text-white">
                    Other Charges (Optional)
                  </h4>
                  <p className="text-[11px] text-[#737373]">
                    Not added by default. Click + to add charges from the linked project or enter a custom charge.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOtherCharges((prev) => [
                      ...prev,
                      {
                        id: nextDraftId('poc'),
                        charge_type: 'Other Charges',
                        rate: null,
                        uom: 'Per Sq. Ft.',
                        size_type: 'Super Built-Up',
                        notes: null,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-[#C99B56]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Other Charge
                </button>
              </div>

              {selectedProject && selectedProject.other_charges.length > 0 && (
                <div className="rounded-lg border border-dashed border-[#C99B56]/50 bg-[#FBF6EE]/70 p-2.5 space-y-2 dark:border-[#C99B56]/30 dark:bg-[#2A2318]/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#16273A] dark:text-[#C99B56]">
                      Available from Project ({selectedProject.project_code}) — click + to add:
                    </span>
                    {selectedProject.other_charges.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          for (const oc of selectedProject.other_charges) {
                            const already = otherCharges.some(
                              (cur) =>
                                cur.charge_type === oc.charge_type &&
                                cur.rate === oc.rate &&
                                cur.uom === oc.uom
                            );
                            if (!already) handleAddProjectOtherCharge(oc);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[#C99B56]/60 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#16273A] hover:bg-[#F5E9D3] dark:bg-[#121E2C] dark:text-[#C99B56]"
                      >
                        <Plus className="h-3 w-3" /> Add All ({selectedProject.other_charges.length})
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedProject.other_charges.map((oc, idx) => {
                      const normSizeType = isAreaBasedOtherChargeUom(oc.uom)
                        ? normalizeInventorySizeType(oc.size_type) || 'Super Built-Up'
                        : null;
                      return (
                        <button
                          key={oc.id || `${oc.charge_type}-${idx}`}
                          type="button"
                          onClick={() => handleAddProjectOtherCharge(oc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#16273A] hover:border-[#C99B56] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
                          title="Click + to add this charge to the property"
                        >
                          <Plus className="h-3.5 w-3.5 text-[#C99B56] shrink-0" />
                          <span>{oc.charge_type}</span>
                          {oc.rate !== null && oc.rate !== undefined && (
                            <span className="font-mono-tabular text-[10px] text-[#737373]">
                              · {formatINR(oc.rate)} {oc.uom}
                              {normSizeType ? ` (${normSizeType})` : ''}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {otherCharges.length > 0 && (
                <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl bg-white dark:border-[#1E3349] dark:bg-[#121E2C]">
                  <table className="min-w-full text-xs">
                    <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                      <tr>
                        <th className="px-3 py-2 text-left min-w-[165px]">Type of Charges</th>
                        <th className="px-3 py-2 text-left min-w-[110px]">Rate (₹)</th>
                        <th className="px-3 py-2 text-left min-w-[125px]">UOM</th>
                        <th className="px-3 py-2 text-left min-w-[140px]">Super Built-Up / Carpet</th>
                        <th className="px-3 py-2 text-right min-w-[115px]">Calculated (₹)</th>
                        <th className="px-3 py-2 text-left min-w-[140px]">Notes</th>
                        <th className="px-2 py-2 w-9" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                      {otherCharges.map((row, idx) => {
                        const areaBased = isAreaBasedOtherChargeUom(row.uom);
                        const calcItem = pricingBreakdown.chargeItems[idx];
                        return (
                          <tr key={row.id}>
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
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const parsed = raw === '' ? null : Number(raw);
                                  setOtherCharges((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? {
                                            ...r,
                                            rate: parsed !== null && Number.isFinite(parsed) ? parsed : null,
                                          }
                                        : r
                                    )
                                  );
                                }}
                                placeholder="e.g. 150"
                                className={inputCls}
                              />
                            </td>
                            <td className="p-2">
                              <select
                                value={row.uom}
                                onChange={(e) => {
                                  const nextUom = e.target.value as ProjectOtherChargeUom;
                                  const nextAreaBased = isAreaBasedOtherChargeUom(nextUom);
                                  setOtherCharges((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? {
                                            ...r,
                                            uom: nextUom,
                                            size_type: nextAreaBased
                                              ? normalizeInventorySizeType(r.size_type) || 'Super Built-Up'
                                              : null,
                                          }
                                        : r
                                    )
                                  );
                                }}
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
                              {areaBased ? (
                                <select
                                  value={normalizeInventorySizeType(row.size_type) || 'Super Built-Up'}
                                  onChange={(e) =>
                                    setOtherCharges((prev) =>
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
                              ) : (
                                <span className="text-[11px] text-[#737373] px-2">Fixed / N/A</span>
                              )}
                            </td>
                            <td className="p-2 text-right font-mono-tabular whitespace-nowrap">
                              {calcItem?.amount != null ? (
                                <span className="font-semibold text-[#16273A] dark:text-white">
                                  {formatINR(calcItem.amount)}
                                </span>
                              ) : calcItem?.missingAreaType ? (
                                <span className="text-[10px] text-amber-600 dark:text-amber-300">
                                  Needs {calcItem.missingAreaType}
                                </span>
                              ) : (
                                <span className="text-[#737373]">—</span>
                              )}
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
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {(pricingBreakdown.basePrice !== null || pricingBreakdown.otherChargesTotal > 0) && (
              <div className="rounded-xl border border-[#C99B56]/40 bg-[#FBF6EE] px-4 py-3 flex flex-wrap items-center justify-between gap-3 dark:bg-[#2A2318]/60 dark:border-[#C99B56]/30">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  {pricingBreakdown.basePrice !== null && (
                    <div>
                      <span className="text-[#737373]">
                        {pricingBasis === 'per_area'
                          ? `Base (${priceRateSizeType})`
                          : transactionType === 'Rent'
                          ? 'Base Monthly Rent'
                          : 'Base Price'}
                        :{' '}
                      </span>
                      <span className="font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                        {formatINR(pricingBreakdown.basePrice)}
                      </span>
                    </div>
                  )}
                  {pricingBreakdown.otherChargesTotal > 0 && (
                    <div>
                      <span className="text-[#737373]">+ Other Charges: </span>
                      <span className="font-semibold font-mono-tabular text-[#16273A] dark:text-white">
                        {formatINR(pricingBreakdown.otherChargesTotal)}
                      </span>
                    </div>
                  )}
                </div>
                {pricingBreakdown.grandTotal !== null && (
                  <div className="text-right">
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-[#737373] mr-2">
                      Total {transactionType === 'Rent' ? 'Monthly Rent' : 'Price'}:
                    </span>
                    <span className="text-sm font-bold font-mono-tabular text-[#16273A] dark:text-white">
                      {formatINR(pricingBreakdown.grandTotal)}
                    </span>
                    <span className="ml-2 text-xs font-semibold text-[#C99B56]">
                      (₹{formatAmountInWords(pricingBreakdown.grandTotal)})
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SECTION 5: REPEATABLE PROPERTY CONTACT DETAILS (MANDATORY >= 1) */}
          <section data-form-section="5" className="space-y-3 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349] scroll-mt-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                  5. Property Contact Details (At least 1 Required)
                </h3>
                <p className="text-[11px] text-[#737373]">
                  Owner, seller, landlord, broker, developer, or estate-manager contact(s) for this unit.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setContacts((prev) => [
                    ...prev,
                    {
                      id: nextDraftId('pc'),
                      contact_name: '',
                      mobile_number: '',
                      alternate_number: null,
                      email: null,
                      remarks: null,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-[#C99B56]"
              >
                <Plus className="h-3.5 w-3.5" /> Add Contact
              </button>
            </div>

            <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
              <table className="min-w-full text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                  <tr>
                    <th className="px-3 py-2 text-left">Contact Name</th>
                    <th className="px-3 py-2 text-left">Mobile Number *</th>
                    <th className="px-3 py-2 text-left">Alternate Number</th>
                    <th className="px-3 py-2 text-left">Email</th>
                    <th className="px-3 py-2 text-left">Remarks</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                  {contacts.map((c, idx) => (
                    <tr key={c.id}>
                      <td className="p-2">
                        <input
                          type="text"
                          value={c.contact_name}
                          onChange={(e) =>
                            setContacts((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, contact_name: e.target.value } : row))
                            )
                          }
                          placeholder="Contact Name"
                          className={inputCls}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="tel"
                          value={c.mobile_number}
                          onChange={(e) => {
                            const clean = handleMobileFieldChange(e.target.value, c.mobile_number);
                            setContacts((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, mobile_number: clean } : row))
                            );
                          }}
                          placeholder="10-digit mobile"
                          required
                          className={inputCls}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="tel"
                          value={c.alternate_number || ''}
                          onChange={(e) => {
                            const clean = handleMobileFieldChange(e.target.value, c.alternate_number || '');
                            setContacts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, alternate_number: clean || null } : row
                              )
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
                            setContacts((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, email: e.target.value || null } : row))
                            )
                          }
                          placeholder="Optional email"
                          className={inputCls}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={c.remarks || ''}
                          onChange={(e) =>
                            setContacts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, remarks: e.target.value || null } : row
                              )
                            )
                          }
                          placeholder="Key holder / Visit timings"
                          className={inputCls}
                        />
                      </td>
                      <td className="p-2 text-right">
                        {contacts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setContacts((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* SECTION 6: UNIT-SPECIFIC PROPERTY IMAGES & DESCRIPTION */}
          <section data-form-section="6" className="space-y-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349] scroll-mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                  6. Unit-Specific Property Images & Description
                </h3>
                <p className="text-[11px] text-[#737373]">
                  Actual photos of this specific unit only — kept strictly separate from Project Master photos.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-[#C99B56]">
                <Upload className="h-3.5 w-3.5" />
                {uploadingImages ? 'Processing...' : 'Upload Unit Photos'}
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

            {images.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E2E8F0] p-5 text-center text-xs text-[#737373] dark:border-[#1E3349]">
                <ImageIcon className="h-5 w-5 mx-auto mb-1 opacity-60" />
                No unit-specific photos uploaded yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {images.map((img) => (
                  <div
                    key={img.id}
                    className="rounded-xl border border-[#E2E8F0] overflow-hidden bg-[#F8FAFC] dark:border-[#1E3349] dark:bg-[#0C141E]"
                  >
                    <div className="relative h-28 bg-black/5">
                      <img src={img.data_url} alt={img.caption || 'Unit'} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(img)}
                        className="absolute top-1.5 right-1.5 rounded-full bg-black/70 p-1 text-white hover:bg-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="p-2">
                      <input
                        type="text"
                        value={img.caption}
                        disabled={img.isExisting}
                        onChange={(e) =>
                          setImages((prev) =>
                            prev.map((row) => (row.id === img.id ? { ...row, caption: e.target.value } : row))
                          )
                        }
                        placeholder="Room / View"
                        className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] dark:border-[#1E3349] dark:bg-[#121E2C]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className={labelCls}>Property Description / Remarks</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Facing, balcony view, condition, special features, owner instructions..."
                className={inputCls}
              />
            </div>
          </section>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E3349]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-semibold text-[#525252] hover:bg-[#F8FAFC] dark:border-[#1E3349] dark:text-[#D4D4D4] dark:hover:bg-[#1A2C40]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingImages}
              className="rounded-lg bg-[#16273A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#20364F] disabled:opacity-60 dark:bg-[#C99B56] dark:text-[#16273A]"
            >
              {saving
                ? 'Saving Property...'
                : isEdit
                ? 'Save Property Changes'
                : isDuplicateMode
                ? `Create Separate ${transactionType} Record`
                : 'Save Property Unit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
