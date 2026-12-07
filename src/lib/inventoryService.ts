import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore/lite';
import { sanitizeSafeHttpUrl } from './googleMapsLink.ts';
import {
  APARTMENT_UNIT_TYPES,
  BUILDING_AGE_OPTIONS,
  INVENTORY_AREA_UOMS,
  INVENTORY_RATE_UOMS,
  INVENTORY_SIZE_TYPES,
  MAX_PROJECT_PDF_SIZE_BYTES,
  PENTHOUSE_UNIT_TYPES,
  PROJECT_DOC_TYPES,
  PROJECT_IMAGE_CATEGORIES,
  PROJECT_OTHER_CHARGE_TYPES,
  PROJECT_OTHER_CHARGE_UOMS,
  PROJECT_STATUS_OPTIONS,
  PROJECT_SUBTYPES_BY_TYPE,
  PROPERTY_AVAILABILITY_STATUSES,
  PROPERTY_FURNISHING_OPTIONS,
  PROPERTY_OWNERSHIP_TYPES,
  computePropertyPricingBreakdown,
  formatCommercialSubtypes,
  getFloorRangeList,
  isAreaBasedOtherChargeUom,
  normalizeInventorySizeType,
  parseCommercialSubtypes,
  parseFloorNumber,
  type ApartmentCategory,
  type ApartmentUnitType,
  type BuildingAgeOption,
  type InventoryAreaUom,
  type InventoryImageRecord,
  type InventoryRateUom,
  type InventorySizeType,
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
  type PropertyAvailabilityStatus,
  type PropertyContact,
  type PropertyFurnishingStatus,
  type PropertyOwnershipType,
  type PropertyPricingBasis,
  type PropertyRecord,
  type PropertyTransactionType,
  type UserProfile,
} from '../types.ts';
import { tsToIso } from './crmAuth.ts';
import {
  OperationType,
  auth,
  db,
  ensureFirestoreOnline,
  handleFirestoreError,
  withFirestoreRetry,
} from './firebase.ts';
import { createThumbnailDataUrl } from './imageUtils.ts';

let invUidCounter = 0;
function uidGen(prefix: string): string {
  invUidCounter = (invUidCounter + 1) % 100000;
  return `${prefix}_${Date.now()}_${invUidCounter}_${Math.random().toString(36).slice(2, 7)}`;
}

function isValidIndianMobile(val: string): boolean {
  return /^[6-9][0-9]{9}$/.test(val.trim());
}

function toFiniteNumberOrNull(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toNonNegIntOrNull(val: unknown): number | null {
  const n = toFiniteNumberOrNull(val);
  if (n === null) return null;
  if (n < 0) throw new Error('Numeric layout/parking counts cannot be negative.');
  return Math.floor(n);
}

function asAreaUomOrNull(val: unknown): InventoryAreaUom | null {
  if (!val) return null;
  const s = String(val).trim();
  return INVENTORY_AREA_UOMS.includes(s as InventoryAreaUom) ? (s as InventoryAreaUom) : null;
}

function asSizeTypeOrNull(val: unknown): InventorySizeType | null {
  if (!val) return null;
  return normalizeInventorySizeType(String(val));
}

function asRateUomOrNull(val: unknown): InventoryRateUom | null {
  if (!val) return null;
  const s = String(val).trim();
  return INVENTORY_RATE_UOMS.includes(s as InventoryRateUom) ? (s as InventoryRateUom) : null;
}

function asApartmentUnitTypeOrNull(val: unknown): ApartmentUnitType | null {
  if (!val) return null;
  const s = String(val).trim();
  return APARTMENT_UNIT_TYPES.includes(s as ApartmentUnitType) ? (s as ApartmentUnitType) : null;
}

function asPenthouseUnitTypeOrNull(val: unknown): PenthouseUnitType | null {
  if (!val) return null;
  const s = String(val).trim();
  return PENTHOUSE_UNIT_TYPES.includes(s as PenthouseUnitType) ? (s as PenthouseUnitType) : null;
}

function asProjectImageCategoryOrNull(val: unknown): ProjectImageCategory | null {
  if (!val) return null;
  const s = String(val).trim();
  return PROJECT_IMAGE_CATEGORIES.includes(s as ProjectImageCategory) ? (s as ProjectImageCategory) : null;
}

function asOtherChargeTypeOrNull(val: unknown): ProjectOtherChargeType | null {
  if (!val) return null;
  const s = String(val).trim();
  return PROJECT_OTHER_CHARGE_TYPES.includes(s as ProjectOtherChargeType)
    ? (s as ProjectOtherChargeType)
    : null;
}

function asOtherChargeUomOrNull(val: unknown): ProjectOtherChargeUom | null {
  if (!val) return null;
  const s = String(val).trim();
  return PROJECT_OTHER_CHARGE_UOMS.includes(s as ProjectOtherChargeUom)
    ? (s as ProjectOtherChargeUom)
    : null;
}

function mapProjectDocMeta(raw: unknown): ProjectDocumentMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const docId = String(r.doc_id || '').trim();
  const docType = String(r.doc_type || '').trim() as ProjectDocType;
  const fileName = String(r.file_name || '').trim();
  const fileSize = Number(r.file_size || 0);
  const chunkCount = Number(r.chunk_count || 0);
  if (
    !docId ||
    !PROJECT_DOC_TYPES.includes(docType) ||
    !fileName ||
    !Number.isFinite(fileSize) ||
    fileSize <= 0 ||
    !Number.isFinite(chunkCount) ||
    chunkCount <= 0
  ) {
    return null;
  }
  return {
    doc_id: docId,
    doc_type: docType,
    file_name: fileName,
    file_size: fileSize,
    mime_type: 'application/pdf',
    chunk_count: chunkCount,
    uploaded_by: String(r.uploaded_by || ''),
    uploaded_at: String(r.uploaded_at || ''),
  };
}

function extractCodeSeq(val: string, prefix: 'PRJ' | 'PRP'): number {
  const re = new RegExp(`^${prefix}[_-](\\d+)$`, 'i');
  const m = re.exec(val.trim());
  return m ? Number(m[1]) || 0 : 0;
}

export function mapInventoryImageDoc(id: string, data: Record<string, unknown>): InventoryImageRecord {
  return {
    id,
    parent_id: String(data.parent_id || ''),
    data_url: String(data.data_url || ''),
    image_category: asProjectImageCategoryOrNull(data.image_category),
    caption: data.caption ? String(data.caption) : null,
    sort_order: Number(data.sort_order || 0),
    uploaded_by: String(data.uploaded_by || ''),
    created_at: tsToIso(data.createdAt),
  };
}

export function mapProjectDoc(id: string, data: Record<string, unknown>): ProjectRecord {
  const rawLoc = data.google_map_location;
  let googleMapLocation: ProjectMapLocation | null = null;
  if (rawLoc && typeof rawLoc === 'object' && 'lat' in rawLoc && 'lng' in rawLoc) {
    const locObj = rawLoc as Record<string, unknown>;
    const lat = Number(locObj.lat);
    const lng = Number(locObj.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const safeMapsUrl = locObj.maps_url ? sanitizeSafeHttpUrl(String(locObj.maps_url)) : undefined;
      googleMapLocation = {
        lat,
        lng,
        formatted_address: locObj.formatted_address ? String(locObj.formatted_address) : undefined,
        place_id: locObj.place_id ? String(locObj.place_id) : undefined,
        ...(safeMapsUrl ? { maps_url: safeMapsUrl } : {}),
      };
    }
  }

  const mappedProjectType = (data.project_type === 'Commercial' ? 'Commercial' : 'Residential') as ProjectType;
  const parsedCommercialSubs =
    mappedProjectType === 'Commercial'
      ? parseCommercialSubtypes(String(data.property_subtype || 'Offices'))
      : [];
  const mappedSubtype =
    mappedProjectType === 'Commercial'
      ? formatCommercialSubtypes(parsedCommercialSubs.length > 0 ? parsedCommercialSubs : ['Offices'])
      : String(data.property_subtype || 'Apartments');
  const defaultCommercialSub = parsedCommercialSubs[0] || 'Offices';

  const legacyCommercialFloorFrom = data.commercial_floor_from ? String(data.commercial_floor_from) : null;
  const legacyCommercialFloorTo = data.commercial_floor_to ? String(data.commercial_floor_to) : null;
  const legacyCommercialMinSize = toFiniteNumberOrNull(data.commercial_min_size);
  const legacyCommercialMaxSize = toFiniteNumberOrNull(data.commercial_max_size);
  const legacyCommercialSizeType = asSizeTypeOrNull(data.commercial_size_type);
  const legacyCommercialSizeUom = asAreaUomOrNull(data.commercial_size_uom);

  const rawCommercialConfigs = Array.isArray(data.commercial_configs)
    ? (data.commercial_configs as Record<string, unknown>[]).map((row) => ({
        id: String(row.id || uidGen('ccfg')),
        subtype: String(row.subtype || defaultCommercialSub),
        floor_from: String(row.floor_from || 'Ground Floor'),
        floor_to: String(row.floor_to || row.floor_from || '10th Floor'),
        min_size: toFiniteNumberOrNull(row.min_size),
        max_size: toFiniteNumberOrNull(row.max_size),
        size_type: asSizeTypeOrNull(row.size_type) || 'Super Built-Up',
        uom: asAreaUomOrNull(row.uom) || 'Sq. Ft.',
      }))
    : [];

  const commercialConfigs: ProjectCommercialConfigRow[] =
    rawCommercialConfigs.length > 0
      ? rawCommercialConfigs
      : mappedProjectType === 'Commercial' &&
          (legacyCommercialFloorFrom ||
            legacyCommercialFloorTo ||
            legacyCommercialMinSize !== null ||
            legacyCommercialMaxSize !== null)
        ? [
            {
              id: 'ccfg_legacy_1',
              subtype: defaultCommercialSub,
              floor_from: legacyCommercialFloorFrom || 'Ground Floor',
              floor_to: legacyCommercialFloorTo || legacyCommercialFloorFrom || '10th Floor',
              min_size: legacyCommercialMinSize,
              max_size: legacyCommercialMaxSize,
              size_type: legacyCommercialSizeType || 'Super Built-Up',
              uom: legacyCommercialSizeUom || 'Sq. Ft.',
            },
          ]
        : [];

  return {
    id,
    project_code: String(data.project_code || ''),
    project_name: String(data.project_name || ''),
    developer_name: String(data.developer_name || ''),
    project_land_area: toFiniteNumberOrNull(data.project_land_area),
    project_land_area_uom: asAreaUomOrNull(data.project_land_area_uom),
    project_type: mappedProjectType,
    property_subtype: mappedSubtype,
    apartment_category:
      data.apartment_category === 'Exclusive Apartments' || data.apartment_category === 'Apartments with Showrooms'
        ? (data.apartment_category as ApartmentCategory)
        : null,
    project_status: String(data.project_status || 'Ready to Move') as ProjectStatus,
    possession_date: data.possession_date ? String(data.possession_date) : null,
    building_age: data.building_age ? (String(data.building_age) as BuildingAgeOption) : null,
    rera_registered: Boolean(data.rera_registered),
    rera_number: data.rera_number ? String(data.rera_number) : null,
    loading_factor: toFiniteNumberOrNull(data.loading_factor),
    total_phases: toFiniteNumberOrNull(data.total_phases),
    total_towers: toFiniteNumberOrNull(data.total_towers),
    total_blocks: toFiniteNumberOrNull(data.total_blocks),
    total_floors: toFiniteNumberOrNull(data.total_floors),
    total_units: toFiniteNumberOrNull(data.total_units),
    basement_floors: toFiniteNumberOrNull(data.basement_floors),
    architect_names: Array.isArray(data.architect_names) ? (data.architect_names as string[]) : [],
    locality: String(data.locality || ''),
    google_map_location: googleMapLocation,
    developer_contacts: Array.isArray(data.developer_contacts)
      ? (data.developer_contacts as ProjectDeveloperContact[])
      : [],
    apartment_configs: Array.isArray(data.apartment_configs)
      ? (data.apartment_configs as Record<string, unknown>[]).map((row) => {
          const unitType = asApartmentUnitTypeOrNull(row.unit_type);
          const penthouseType = unitType === 'Penthouse' ? asPenthouseUnitTypeOrNull(row.penthouse_type) : null;
          const terraceArea = unitType === 'Penthouse' ? toFiniteNumberOrNull(row.terrace_area) : null;
          const terraceUom = unitType === 'Penthouse' ? asAreaUomOrNull(row.terrace_uom) : null;
          return {
            id: String(row.id || ''),
            block: String(row.block || ''),
            bhk: String(row.bhk || ''),
            unit_type: unitType,
            penthouse_type: penthouseType,
            terrace_area: terraceArea,
            terrace_uom: terraceUom,
            size: Number(row.size || 0),
            size_type: asSizeTypeOrNull(row.size_type) || 'Super Built-Up',
            uom: asAreaUomOrNull(row.uom) || 'Sq. Ft.',
          };
        })
      : [],
    showroom_configs: Array.isArray(data.showroom_configs)
      ? (data.showroom_configs as Record<string, unknown>[]).map((row) => ({
          id: String(row.id || ''),
          block: String(row.block || ''),
          floor: String(row.floor || ''),
          size: Number(row.size || 0),
          size_type: asSizeTypeOrNull(row.size_type) || 'Super Built-Up',
          uom: asAreaUomOrNull(row.uom) || 'Sq. Ft.',
        }))
      : [],
    commercial_configs: commercialConfigs,
    construction_compulsory:
      typeof data.construction_compulsory === 'boolean' ? data.construction_compulsory : null,
    min_plot_area: toFiniteNumberOrNull(data.min_plot_area),
    max_plot_area: toFiniteNumberOrNull(data.max_plot_area),
    plot_area_uom: asAreaUomOrNull(data.plot_area_uom),
    min_construction_area: toFiniteNumberOrNull(data.min_construction_area),
    max_construction_area: toFiniteNumberOrNull(data.max_construction_area),
    construction_size_type: asSizeTypeOrNull(data.construction_size_type),
    construction_area_uom: asAreaUomOrNull(data.construction_area_uom),
    bhk_range_min: data.bhk_range_min ? String(data.bhk_range_min) : null,
    bhk_range_max: data.bhk_range_max ? String(data.bhk_range_max) : null,
    commercial_floor_from: legacyCommercialFloorFrom,
    commercial_floor_to: legacyCommercialFloorTo,
    commercial_min_size: legacyCommercialMinSize,
    commercial_max_size: legacyCommercialMaxSize,
    commercial_size_type: legacyCommercialSizeType,
    commercial_size_uom: legacyCommercialSizeUom,
    residential_pricing: Array.isArray(data.residential_pricing)
      ? (data.residential_pricing as ProjectResidentialPricingRow[])
      : [],
    commercial_pricing: Array.isArray(data.commercial_pricing)
      ? (data.commercial_pricing as Record<string, unknown>[]).map((row) => {
          const legacyFloor = row.floor ? String(row.floor) : 'Ground Floor';
          return {
            id: String(row.id || uidGen('cp')),
            subtype: String(row.subtype || defaultCommercialSub),
            floor_from: String(row.floor_from || legacyFloor),
            floor_to: String(row.floor_to || row.floor_from || legacyFloor),
            min_size: toFiniteNumberOrNull(row.min_size),
            max_size: toFiniteNumberOrNull(row.max_size),
            size_type: asSizeTypeOrNull(row.size_type) || 'Super Built-Up',
            uom: asAreaUomOrNull(row.uom) || 'Sq. Ft.',
            rate: toFiniteNumberOrNull(row.rate),
            rate_uom: asRateUomOrNull(row.rate_uom) || 'Per Sq. Ft.',
          };
        })
      : [],
    other_charges: Array.isArray(data.other_charges)
      ? (data.other_charges as Record<string, unknown>[]).map((row) => ({
          id: String(row.id || ''),
          charge_type: asOtherChargeTypeOrNull(row.charge_type) || 'Other Charges',
          rate: toFiniteNumberOrNull(row.rate),
          uom: asOtherChargeUomOrNull(row.uom) || 'Per Sq. Ft.',
          size_type: asSizeTypeOrNull(row.size_type),
          notes: row.notes ? String(row.notes) : null,
        }))
      : [],
    image_count: Number(data.image_count || 0),
    cover_image_url: data.cover_image_url ? String(data.cover_image_url) : null,
    brochure_doc: mapProjectDocMeta(data.brochure_doc),
    fact_sheet_doc: mapProjectDocMeta(data.fact_sheet_doc),
    remarks: data.remarks ? String(data.remarks) : null,
    created_by: String(data.created_by || ''),
    created_by_name: data.created_by_name ? String(data.created_by_name) : undefined,
    is_deleted: data.is_deleted === true ? 1 : 0,
    deleted_at: data.deleted_at ? String(data.deleted_at) : null,
    deleted_by: data.deleted_by ? String(data.deleted_by) : null,
    created_at: tsToIso(data.createdAt),
    updated_at: tsToIso(data.updatedAt),
  };
}

export function mapPropertyDoc(id: string, data: Record<string, unknown>): PropertyRecord {
  return {
    id,
    property_code: String(data.property_code || ''),
    project_id: String(data.project_id || ''),
    project_code: String(data.project_code || ''),
    project_name: String(data.project_name || ''),
    project_type: (data.project_type === 'Commercial' ? 'Commercial' : 'Residential') as ProjectType,
    property_subtype: String(data.property_subtype || 'Apartments') as ProjectSubType,
    locality: String(data.locality || ''),
    transaction_type: (data.transaction_type === 'Rent' ? 'Rent' : 'Sale') as PropertyTransactionType,
    availability_status: (PROPERTY_AVAILABILITY_STATUSES.includes(
      String(data.availability_status) as PropertyAvailabilityStatus
    )
      ? String(data.availability_status)
      : 'Available') as PropertyAvailabilityStatus,
    ownership_type: (PROPERTY_OWNERSHIP_TYPES.includes(
      String(data.ownership_type) as PropertyOwnershipType
    )
      ? String(data.ownership_type)
      : 'Owner') as PropertyOwnershipType,
    property_source: data.property_source ? String(data.property_source) : null,
    block: data.block ? String(data.block) : null,
    floor: data.floor ? String(data.floor) : null,
    unit_number: String(data.unit_number || ''),
    bhk_config: data.bhk_config ? String(data.bhk_config) : null,
    configured_size_id: data.configured_size_id ? String(data.configured_size_id) : null,
    configured_size_label: data.configured_size_label ? String(data.configured_size_label) : null,
    configured_size_value: toFiniteNumberOrNull(data.configured_size_value),
    configured_size_type: asSizeTypeOrNull(data.configured_size_type),
    configured_size_uom: asAreaUomOrNull(data.configured_size_uom),
    pricing_basis: (data.pricing_basis === 'per_area' ? 'per_area' : 'total_price') as PropertyPricingBasis,
    price_rate: toFiniteNumberOrNull(data.price_rate),
    price_rate_uom: asRateUomOrNull(data.price_rate_uom),
    price_rate_size_type: asSizeTypeOrNull(data.price_rate_size_type) || (data.pricing_basis === 'per_area' ? 'Super Built-Up' : null),
    total_price: toFiniteNumberOrNull(data.total_price),
    other_charges: Array.isArray(data.other_charges)
      ? (data.other_charges as Record<string, unknown>[]).map((row) => {
          const uom = asOtherChargeUomOrNull(row.uom) || 'Per Sq. Ft.';
          return {
            id: String(row.id || uidGen('poc')),
            charge_type: asOtherChargeTypeOrNull(row.charge_type) || 'Other Charges',
            rate: toFiniteNumberOrNull(row.rate),
            uom,
            size_type: isAreaBasedOtherChargeUom(uom)
              ? asSizeTypeOrNull(row.size_type) || 'Super Built-Up'
              : null,
            notes: row.notes ? String(row.notes) : null,
          };
        })
      : [],
    carpet_area: toFiniteNumberOrNull(data.carpet_area),
    carpet_area_uom: asAreaUomOrNull(data.carpet_area_uom),
    built_up_area: toFiniteNumberOrNull(data.built_up_area),
    built_up_area_uom: asAreaUomOrNull(data.built_up_area_uom),
    super_built_up_area: toFiniteNumberOrNull(data.super_built_up_area),
    super_built_up_area_uom: asAreaUomOrNull(data.super_built_up_area_uom),
    plot_area: toFiniteNumberOrNull(data.plot_area),
    plot_area_uom: asAreaUomOrNull(data.plot_area_uom),
    construction_area: toFiniteNumberOrNull(data.construction_area),
    construction_area_uom: asAreaUomOrNull(data.construction_area_uom),
    furnishing_status: PROPERTY_FURNISHING_OPTIONS.includes(
      String(data.furnishing_status) as PropertyFurnishingStatus
    )
      ? (String(data.furnishing_status) as PropertyFurnishingStatus)
      : null,
    parking_available:
      data.parking_available === 'Yes' || data.parking_available === 'No' ? data.parking_available : null,
    covered_parking_count: toFiniteNumberOrNull(data.covered_parking_count),
    open_parking_count: toFiniteNumberOrNull(data.open_parking_count),
    parking_remarks: data.parking_remarks ? String(data.parking_remarks) : null,
    director_cabins: toFiniteNumberOrNull(data.director_cabins),
    small_cabins: toFiniteNumberOrNull(data.small_cabins),
    workstations: toFiniteNumberOrNull(data.workstations),
    conference_rooms: toFiniteNumberOrNull(data.conference_rooms),
    washrooms: toFiniteNumberOrNull(data.washrooms),
    pantries: toFiniteNumberOrNull(data.pantries),
    reception_areas: toFiniteNumberOrNull(data.reception_areas),
    contacts: Array.isArray(data.contacts) ? (data.contacts as PropertyContact[]) : [],
    description: data.description ? String(data.description) : null,
    image_count: Number(data.image_count || 0),
    cover_image_url: data.cover_image_url ? String(data.cover_image_url) : null,
    created_by: String(data.created_by || ''),
    created_by_name: data.created_by_name ? String(data.created_by_name) : undefined,
    is_deleted: data.is_deleted === true ? 1 : 0,
    deleted_at: data.deleted_at ? String(data.deleted_at) : null,
    deleted_by: data.deleted_by ? String(data.deleted_by) : null,
    created_at: tsToIso(data.createdAt),
    updated_at: tsToIso(data.updatedAt),
  };
}

export async function fetchActiveProjects(): Promise<ProjectRecord[]> {
  try {
    const q = query(collection(db, 'projects'), where('is_deleted', '==', false));
    const snap = await withFirestoreRetry(() => getDocs(q));
    return snap.docs
      .map((d) => mapProjectDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'projects');
  }
}

export async function fetchActiveProperties(): Promise<PropertyRecord[]> {
  try {
    const q = query(collection(db, 'properties'), where('is_deleted', '==', false));
    const snap = await withFirestoreRetry(() => getDocs(q));
    return snap.docs
      .map((d) => mapPropertyDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'properties');
  }
}

async function requireAuthenticatedUid(user?: UserProfile): Promise<string> {
  const authMaybeReady = auth as typeof auth & { authStateReady?: () => Promise<void> };
  if (typeof authMaybeReady.authStateReady === 'function') {
    await authMaybeReady.authStateReady();
  }
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.uid) {
    throw new Error('Your Google sign-in session has expired. Please sign in again and retry.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('A verified Google email address is required to save records.');
  }
  if (user?.uid && user.uid !== currentUser.uid) {
    throw new Error('Active session changed. Please refresh and sign in again before saving.');
  }
  return currentUser.uid;
}

async function allocateSequenceCode(prefix: 'PRJ' | 'PRP'): Promise<string> {
  const seqField = prefix === 'PRJ' ? 'project_seq' : 'property_seq';
  const collName = prefix === 'PRJ' ? 'projects' : 'properties';
  const codeField = prefix === 'PRJ' ? 'project_code' : 'property_code';

  let maxSeq = 0;
  // Scan all docs if permitted (Super Admin sees soft-deleted docs too), otherwise fall back to active docs.
  try {
    const allSnap = await withFirestoreRetry(() => getDocs(collection(db, collName)));
    for (const d of allSnap.docs) {
      const s1 = extractCodeSeq(d.id, prefix);
      const s2 = extractCodeSeq(String(d.data()[codeField] || ''), prefix);
      if (s1 > maxSeq) maxSeq = s1;
      if (s2 > maxSeq) maxSeq = s2;
    }
  } catch {
    try {
      const q = query(collection(db, collName), where('is_deleted', '==', false));
      const snap = await withFirestoreRetry(() => getDocs(q));
      for (const d of snap.docs) {
        const s1 = extractCodeSeq(d.id, prefix);
        const s2 = extractCodeSeq(String(d.data()[codeField] || ''), prefix);
        if (s1 > maxSeq) maxSeq = s1;
        if (s2 > maxSeq) maxSeq = s2;
      }
    } catch {
      // non-fatal floor scan
    }
  }

  let minNextFloor = maxSeq;
  for (let attempt = 0; attempt < 15; attempt++) {
    let candidateSeq = 0;
    try {
      candidateSeq = await withFirestoreRetry(() =>
        runTransaction(db, async (tx) => {
          const ref = doc(db, 'settings', 'workspace');
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            throw new Error('Workspace settings not initialized yet. Please refresh and sign in as Super Admin.');
          }
          const current = Number(snap.data()[seqField] || 0);
          const base = Math.max(Number.isFinite(current) ? current : 0, minNextFloor);
          const nextSeq = base + 1;
          tx.update(ref, {
            [seqField]: nextSeq,
            updatedAt: serverTimestamp(),
          });
          return nextSeq;
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/workspace');
    }

    const code = `${prefix}-${String(candidateSeq).padStart(6, '0')}`;
    const candidateId = code.replace('-', '_');
    try {
      const existingSnap = await withFirestoreRetry(() => getDoc(doc(db, collName, candidateId)));
      if (!existingSnap.exists()) {
        return code;
      }
      minNextFloor = candidateSeq;
    } catch {
      // Non-Super-Admin users cannot `get` soft-deleted docs; if get fails with permission-denied it means
      // either the doc is soft-deleted (exists -> advance) or another check failed. Probe safely:
      minNextFloor = candidateSeq;
    }
  }

  throw new Error(`Unable to allocate a unique ${prefix} sequence code. Please retry.`);
}

async function writeInventoryAudit(params: {
  entityType: 'project' | 'property';
  entityId: string;
  actionType: string;
  fieldName?: string | null;
  previousValue?: string | null;
  newValue?: string | null;
  remarks?: string | null;
  user: UserProfile;
}): Promise<void> {
  const id = uidGen('audit');
  const actorUid = auth.currentUser?.uid || params.user.uid || params.user.id;
  const actorName = (params.user.full_name || params.user.email || 'User').trim().slice(0, 120);
  try {
    await withFirestoreRetry(() =>
      setDoc(doc(db, 'auditLogs', id), {
        id,
        entity_type: params.entityType,
        entity_id: params.entityId.slice(0, 128),
        lead_id: null,
        lead_code: null,
        lead_assigned_to_email: null,
        action_type: params.actionType.slice(0, 80),
        field_name: params.fieldName ? params.fieldName.slice(0, 80) : null,
        previous_value:
          params.previousValue !== undefined && params.previousValue !== null
            ? String(params.previousValue).slice(0, 2000)
            : null,
        new_value:
          params.newValue !== undefined && params.newValue !== null
            ? String(params.newValue).slice(0, 2000)
            : null,
        remarks: params.remarks ? params.remarks.slice(0, 2000) : null,
        employee_id: actorUid,
        employee_name: actorName,
        createdAt: serverTimestamp(),
      })
    );
  } catch {
    // Non-blocking audit
  }
}

function sanitizeProjectPayload(body: Record<string, unknown>) {
  const projectName = String(body.project_name || '').trim().slice(0, 160);
  const developerName = String(body.developer_name || '').trim().slice(0, 160);
  if (!projectName) throw new Error('Project Name is mandatory.');
  if (!developerName) throw new Error('Developer Name is mandatory.');

  const projectType = String(body.project_type || '') as ProjectType;
  if (projectType !== 'Residential' && projectType !== 'Commercial') {
    throw new Error('Project Type must be Residential or Commercial.');
  }

  let propertySubtype: string;
  let selectedCommercialSubtypes: ProjectSubType[] = [];
  if (projectType === 'Commercial') {
    const rawSubs = body.property_subtypes ?? body.property_subtype;
    selectedCommercialSubtypes = parseCommercialSubtypes(
      Array.isArray(rawSubs) ? (rawSubs as string[]) : String(rawSubs || '')
    );
    if (selectedCommercialSubtypes.length === 0) {
      throw new Error('Select at least one Commercial Property Sub Type (Offices, Showrooms, or Corporate Houses).');
    }
    propertySubtype = formatCommercialSubtypes(selectedCommercialSubtypes);
  } else {
    const singleSub = String(body.property_subtype || '') as ProjectSubType;
    if (!PROJECT_SUBTYPES_BY_TYPE.Residential.includes(singleSub)) {
      throw new Error(`Invalid Property Sub Type "${singleSub}" for Residential.`);
    }
    propertySubtype = singleSub;
  }

  let apartmentCategory: ApartmentCategory | null = null;
  if (projectType === 'Residential' && propertySubtype === 'Apartments') {
    const cat = String(body.apartment_category || '');
    if (cat !== 'Exclusive Apartments' && cat !== 'Apartments with Showrooms') {
      throw new Error('Select Apartment Category: Exclusive Apartments or Apartments with Showrooms.');
    }
    apartmentCategory = cat;
  }

  const projectStatus = String(body.project_status || '') as ProjectStatus;
  if (!PROJECT_STATUS_OPTIONS.includes(projectStatus)) {
    throw new Error('Invalid Project Status.');
  }

  let possessionDate: string | null = null;
  let buildingAge: BuildingAgeOption | null = null;
  if (projectStatus === 'Ready to Move') {
    if (body.building_age) {
      const ageStr = String(body.building_age).trim() as BuildingAgeOption;
      if (!BUILDING_AGE_OPTIONS.includes(ageStr)) {
        throw new Error('Invalid Building Age option.');
      }
      buildingAge = ageStr;
    }
  } else {
    possessionDate = body.possession_date ? String(body.possession_date).trim().slice(0, 30) : null;
    if (!possessionDate) {
      throw new Error(`Possession Date is mandatory when Project Status is ${projectStatus}.`);
    }
  }

  const reraRegistered = Boolean(body.rera_registered);
  const reraNumber = reraRegistered ? String(body.rera_number || '').trim().slice(0, 120) : null;
  if (reraRegistered && !reraNumber) {
    throw new Error('RERA Number is mandatory when RERA Registered is Yes.');
  }

  const locality = String(body.locality || '').trim().slice(0, 120);
  if (!locality) {
    throw new Error('Project Location (Locality) is mandatory.');
  }

  const projectLandArea = toFiniteNumberOrNull(body.project_land_area);
  if (projectLandArea !== null && projectLandArea <= 0) {
    throw new Error('Project Land Area must be greater than zero.');
  }
  const projectLandAreaUom = projectLandArea !== null ? asAreaUomOrNull(body.project_land_area_uom) || 'Sq. Yard' : null;

  const loadingFactor = toFiniteNumberOrNull(body.loading_factor);
  if (loadingFactor !== null && (loadingFactor < 0 || loadingFactor > 100)) {
    throw new Error('Loading Factor (%) must be between 0 and 100.');
  }

  const parseProjectCount = (raw: unknown, label: string): number | null => {
    const n = toFiniteNumberOrNull(raw);
    if (n === null) return null;
    if (n < 0 || !Number.isInteger(n)) {
      throw new Error(`${label} must be a whole number (0 or greater).`);
    }
    return n;
  };

  const isBungalowOrWeekend =
    projectType === 'Residential' &&
    (propertySubtype === 'Bungalows' || propertySubtype === 'Weekend Homes');

  const totalPhases = isBungalowOrWeekend ? parseProjectCount(body.total_phases, 'Total Phases') : null;
  const totalTowers = isBungalowOrWeekend ? null : parseProjectCount(body.total_towers, 'Total Towers');
  const totalBlocks = isBungalowOrWeekend ? null : parseProjectCount(body.total_blocks, 'Total Blocks');
  const totalFloors = isBungalowOrWeekend ? null : parseProjectCount(body.total_floors, 'Total Floors');
  const totalUnits = parseProjectCount(body.total_units, 'Total Units');
  const basementFloors = isBungalowOrWeekend ? null : parseProjectCount(body.basement_floors, 'Basement Floors');

  const architectNames = Array.isArray(body.architect_names)
    ? body.architect_names
        .map((x) => String(x || '').trim().slice(0, 120))
        .filter((x) => x.length > 0)
        .slice(0, 20)
    : [];

  let googleMapLocation: ProjectMapLocation | null = null;
  if (body.google_map_location && typeof body.google_map_location === 'object') {
    const loc = body.google_map_location as Record<string, unknown>;
    const lat = Number(loc.lat);
    const lng = Number(loc.lng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180 &&
      !(lat === 0 && lng === 0)
    ) {
      const safeMapsUrl = loc.maps_url ? sanitizeSafeHttpUrl(String(loc.maps_url)) : undefined;
      const addr = loc.formatted_address ? String(loc.formatted_address).trim().slice(0, 300) : '';
      const placeId = loc.place_id ? String(loc.place_id).trim().slice(0, 160) : '';
      googleMapLocation = {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        ...(addr ? { formatted_address: addr } : {}),
        ...(placeId ? { place_id: placeId } : {}),
        ...(safeMapsUrl ? { maps_url: safeMapsUrl } : {}),
      };
    }
  }

  const developerContacts: ProjectDeveloperContact[] = [];
  if (Array.isArray(body.developer_contacts)) {
    for (const raw of body.developer_contacts.slice(0, 20)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const name = String(r.contact_person_name || '').trim().slice(0, 120);
      const designation = String(r.designation || '').trim().slice(0, 100);
      const mobile = String(r.mobile_number || '').trim();
      const alt = r.alternate_number ? String(r.alternate_number).trim() : null;
      const email = r.email ? String(r.email).trim().slice(0, 200) : null;
      if (!name && !mobile) continue;
      if (!name) throw new Error('Developer Contact Person Name is mandatory.');
      if (!isValidIndianMobile(mobile)) {
        throw new Error(`Developer contact "${name}" requires a valid 10-digit Indian mobile number.`);
      }
      if (alt && !isValidIndianMobile(alt)) {
        throw new Error(`Alternate number for "${name}" must be a valid 10-digit Indian mobile.`);
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error(`Invalid email format for developer contact "${name}".`);
      }
      developerContacts.push({
        id: r.id ? String(r.id).slice(0, 64) : uidGen('dc'),
        contact_person_name: name,
        designation,
        mobile_number: mobile,
        alternate_number: alt,
        email,
      });
    }
  }

  // Subtype-specific configs
  const apartmentConfigs: ProjectApartmentConfigRow[] = [];
  const showroomConfigs: ProjectShowroomConfigRow[] = [];
  const commercialConfigs: ProjectCommercialConfigRow[] = [];
  let constructionCompulsory: boolean | null = null;
  let minPlotArea: number | null = null;
  let maxPlotArea: number | null = null;
  let plotAreaUom: InventoryAreaUom | null = null;
  let minConstructionArea: number | null = null;
  let maxConstructionArea: number | null = null;
  let constructionSizeType: InventorySizeType | null = null;
  let constructionAreaUom: InventoryAreaUom | null = null;
  let bhkRangeMin: string | null = null;
  let bhkRangeMax: string | null = null;
  let commercialFloorFrom: string | null = null;
  let commercialFloorTo: string | null = null;
  let commercialMinSize: number | null = null;
  let commercialMaxSize: number | null = null;
  let commercialSizeType: InventorySizeType | null = null;
  let commercialSizeUom: InventoryAreaUom | null = null;
  const residentialPricing: ProjectResidentialPricingRow[] = [];
  const commercialPricing: ProjectCommercialPricingRow[] = [];
  const otherCharges: ProjectOtherChargeRow[] = [];

  if (projectType === 'Residential' && propertySubtype === 'Apartments') {
    if (Array.isArray(body.apartment_configs)) {
      for (const raw of body.apartment_configs.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const block = String(r.block || '').trim().slice(0, 40);
        const bhk = String(r.bhk || '').trim().slice(0, 40);
        const rawUnitType = r.unit_type ? String(r.unit_type).trim() : '';
        let unitType: ApartmentUnitType | null = null;
        if (rawUnitType) {
          unitType = asApartmentUnitTypeOrNull(rawUnitType);
          if (!unitType) {
            throw new Error(`Invalid Unit Type "${rawUnitType}" in Apartment configuration row.`);
          }
        }
        let penthouseType: PenthouseUnitType | null = null;
        let terraceArea: number | null = null;
        let terraceUom: InventoryAreaUom | null = null;
        const size = toFiniteNumberOrNull(r.size);
        const sizeType = asSizeTypeOrNull(r.size_type) || 'Super Built-Up';
        const uom = asAreaUomOrNull(r.uom) || 'Sq. Ft.';
        if (!block && !bhk && size === null) continue;
        if (!block || !bhk || size === null || size <= 0) {
          throw new Error('Each Apartment configuration row requires Block, BHK, exact Size (> 0), and UOM.');
        }
        if (unitType === 'Penthouse') {
          const rawPenthouse = r.penthouse_type ? String(r.penthouse_type).trim() : '';
          penthouseType = asPenthouseUnitTypeOrNull(rawPenthouse);
          if (!penthouseType) {
            throw new Error(
              `Penthouse Type (Simplex Penthouse, Duplex Penthouse, or Triplex Penthouse) is required when Unit Type is Penthouse.`
            );
          }
          terraceArea = toFiniteNumberOrNull(r.terrace_area);
          if (terraceArea === null || terraceArea <= 0) {
            throw new Error('Terrace Area (> 0) is required when Unit Type is Penthouse.');
          }
          terraceUom = asAreaUomOrNull(r.terrace_uom) || uom;
        }
        apartmentConfigs.push({
          id: r.id ? String(r.id).slice(0, 64) : uidGen('apt'),
          block,
          bhk,
          unit_type: unitType,
          penthouse_type: penthouseType,
          terrace_area: terraceArea,
          terrace_uom: terraceUom,
          size,
          size_type: sizeType,
          uom,
        });
      }
    }

    if (apartmentCategory === 'Apartments with Showrooms' && Array.isArray(body.showroom_configs)) {
      for (const raw of body.showroom_configs.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const block = String(r.block || '').trim().slice(0, 40);
        const floor = String(r.floor || '').trim().slice(0, 40);
        const size = toFiniteNumberOrNull(r.size);
        const sizeType = asSizeTypeOrNull(r.size_type) || 'Super Built-Up';
        const uom = asAreaUomOrNull(r.uom) || 'Sq. Ft.';
        if (!block && !floor && size === null) continue;
        if (!block || !floor || size === null || size <= 0) {
          throw new Error('Each Showroom configuration row requires Block, Floor, exact Size (> 0), and UOM.');
        }
        showroomConfigs.push({
          id: r.id ? String(r.id).slice(0, 64) : uidGen('shr'),
          block,
          floor,
          size,
          size_type: sizeType,
          uom,
        });
      }
    }
  } else if (projectType === 'Residential' && (propertySubtype === 'Bungalows' || propertySubtype === 'Weekend Homes')) {
    constructionCompulsory = Boolean(body.construction_compulsory);
    minPlotArea = toFiniteNumberOrNull(body.min_plot_area);
    maxPlotArea = toFiniteNumberOrNull(body.max_plot_area);
    if ((minPlotArea !== null && minPlotArea < 0) || (maxPlotArea !== null && maxPlotArea < 0)) {
      throw new Error('Plot Area cannot be negative.');
    }
    plotAreaUom =
      minPlotArea !== null || maxPlotArea !== null ? asAreaUomOrNull(body.plot_area_uom) || 'Sq. Yard' : null;
    if (minPlotArea !== null && maxPlotArea !== null && minPlotArea > maxPlotArea) {
      throw new Error('Minimum Plot Area cannot exceed Maximum Plot Area.');
    }
    if (constructionCompulsory) {
      minConstructionArea = toFiniteNumberOrNull(body.min_construction_area);
      maxConstructionArea = toFiniteNumberOrNull(body.max_construction_area);
      if ((minConstructionArea !== null && minConstructionArea < 0) || (maxConstructionArea !== null && maxConstructionArea < 0)) {
        throw new Error('Construction Area cannot be negative.');
      }
      constructionSizeType =
        minConstructionArea !== null || maxConstructionArea !== null
          ? asSizeTypeOrNull(body.construction_size_type) || 'Super Built-Up'
          : asSizeTypeOrNull(body.construction_size_type);
      constructionAreaUom =
        minConstructionArea !== null || maxConstructionArea !== null
          ? asAreaUomOrNull(body.construction_area_uom) || 'Sq. Ft.'
          : null;
      if (minConstructionArea !== null && maxConstructionArea !== null && minConstructionArea > maxConstructionArea) {
        throw new Error('Minimum Construction Area cannot exceed Maximum Construction Area.');
      }
      bhkRangeMin = body.bhk_range_min ? String(body.bhk_range_min).trim().slice(0, 40) : null;
      bhkRangeMax = body.bhk_range_max ? String(body.bhk_range_max).trim().slice(0, 40) : null;
    }
  } else if (projectType === 'Commercial') {
    if (Array.isArray(body.commercial_configs)) {
      for (const raw of body.commercial_configs.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const rawSub = String(r.subtype || '').trim();
        const floorFrom = String(r.floor_from || '').trim().slice(0, 40);
        const floorTo = String(r.floor_to || '').trim().slice(0, 40);
        const minS = toFiniteNumberOrNull(r.min_size);
        const maxS = toFiniteNumberOrNull(r.max_size);
        if (!rawSub && !floorFrom && !floorTo && minS === null && maxS === null) continue;
        const rowSub = (selectedCommercialSubtypes.includes(rawSub as ProjectSubType)
          ? rawSub
          : PROJECT_SUBTYPES_BY_TYPE.Commercial.includes(rawSub as ProjectSubType)
            ? rawSub
            : '') as ProjectSubType | '';
        if (!rowSub) {
          throw new Error('Select a valid Commercial Sub Type in every Commercial Configuration row.');
        }
        if (!floorFrom || !floorTo) {
          throw new Error(`Select Floor Range From & To for ${rowSub} in Commercial Configuration.`);
        }
        if ((minS !== null && minS < 0) || (maxS !== null && maxS < 0)) {
          throw new Error(`Commercial Size cannot be negative (${rowSub}).`);
        }
        if (minS !== null && maxS !== null && minS > maxS) {
          throw new Error(`Commercial Minimum Size cannot exceed Maximum Size (${rowSub}).`);
        }
        commercialConfigs.push({
          id: r.id ? String(r.id).slice(0, 64) : uidGen('ccfg'),
          subtype: rowSub,
          floor_from: floorFrom,
          floor_to: floorTo,
          min_size: minS,
          max_size: maxS,
          size_type: asSizeTypeOrNull(r.size_type) || 'Super Built-Up',
          uom: asAreaUomOrNull(r.uom) || 'Sq. Ft.',
        });
      }
    }

    if (commercialConfigs.length > 0) {
      commercialFloorFrom = commercialConfigs[0].floor_from;
      commercialFloorTo = commercialConfigs[0].floor_to;
      const mins = commercialConfigs.map((c) => c.min_size).filter((v): v is number => v !== null);
      const maxs = commercialConfigs.map((c) => c.max_size).filter((v): v is number => v !== null);
      commercialMinSize = mins.length > 0 ? Math.min(...mins) : null;
      commercialMaxSize = maxs.length > 0 ? Math.max(...maxs) : null;
      commercialSizeType = commercialConfigs[0].size_type || 'Super Built-Up';
      commercialSizeUom = commercialConfigs[0].uom || 'Sq. Ft.';
    } else {
      commercialFloorFrom = body.commercial_floor_from ? String(body.commercial_floor_from).trim().slice(0, 40) : null;
      commercialFloorTo = body.commercial_floor_to ? String(body.commercial_floor_to).trim().slice(0, 40) : null;
      commercialMinSize = toFiniteNumberOrNull(body.commercial_min_size);
      commercialMaxSize = toFiniteNumberOrNull(body.commercial_max_size);
      if ((commercialMinSize !== null && commercialMinSize < 0) || (commercialMaxSize !== null && commercialMaxSize < 0)) {
        throw new Error('Commercial Size cannot be negative.');
      }
      commercialSizeType =
        commercialMinSize !== null || commercialMaxSize !== null
          ? asSizeTypeOrNull(body.commercial_size_type) || 'Super Built-Up'
          : null;
      commercialSizeUom =
        commercialMinSize !== null || commercialMaxSize !== null
          ? asAreaUomOrNull(body.commercial_size_uom) || 'Sq. Ft.'
          : null;
      if (commercialMinSize !== null && commercialMaxSize !== null && commercialMinSize > commercialMaxSize) {
        throw new Error('Commercial Minimum Size cannot exceed Maximum Size.');
      }
    }
  }

  // Optional Reference Pricing Tables
  if (projectType === 'Residential' && Array.isArray(body.residential_pricing)) {
    for (const raw of body.residential_pricing.slice(0, 100)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const method = r.pricing_method === 'unit_wise' ? 'unit_wise' : 'rate_based';
      const bhk = String(r.bhk || '').trim().slice(0, 40);
      const configuredSize = toFiniteNumberOrNull(r.configured_size);
      const sizeType = asSizeTypeOrNull(r.size_type);
      const sizeUom = asAreaUomOrNull(r.size_uom);
      if (method === 'rate_based') {
        const reg = toFiniteNumberOrNull(r.regular_rate);
        const dp = toFiniteNumberOrNull(r.dp_rate);
        const semi = toFiniteNumberOrNull(r.semi_dp_rate);
        if (reg === null && dp === null && semi === null) continue;
        if ((reg !== null && reg < 0) || (dp !== null && dp < 0) || (semi !== null && semi < 0)) {
          throw new Error('Residential pricing rates cannot be negative.');
        }
        residentialPricing.push({
          id: r.id ? String(r.id).slice(0, 64) : uidGen('rp'),
          config_id: r.config_id ? String(r.config_id).slice(0, 64) : null,
          bhk,
          configured_size: configuredSize,
          size_type: configuredSize !== null ? sizeType || 'Super Built-Up' : null,
          size_uom: sizeUom,
          pricing_method: 'rate_based',
          regular_rate: reg,
          dp_rate: dp,
          semi_dp_rate: semi,
          rate_uom: r.rate_uom === 'Per Sq. Yard' ? 'Per Sq. Yard' : 'Per Sq. Ft.',
          unit_price_type: null,
          total_price: null,
        });
      } else {
        const total = toFiniteNumberOrNull(r.total_price);
        if (total === null && !bhk) continue;
        if (!bhk || configuredSize === null || configuredSize <= 0 || total === null || total <= 0) {
          throw new Error('Unit-wise Residential Pricing rows require BHK, exact Configured Size, and Total Price (> 0).');
        }
        residentialPricing.push({
          id: r.id ? String(r.id).slice(0, 64) : uidGen('rp'),
          config_id: r.config_id ? String(r.config_id).slice(0, 64) : null,
          bhk,
          configured_size: configuredSize,
          size_type: sizeType || 'Super Built-Up',
          size_uom: sizeUom || 'Sq. Ft.',
          pricing_method: 'unit_wise',
          regular_rate: null,
          dp_rate: null,
          semi_dp_rate: null,
          rate_uom: null,
          unit_price_type: r.unit_price_type === 'Box Price' ? 'Box Price' : 'Basic Price',
          total_price: total,
        });
      }
    }
  }

  if (projectType === 'Commercial' && Array.isArray(body.commercial_pricing)) {
    for (const raw of body.commercial_pricing.slice(0, 100)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const rawSub = String(r.subtype || selectedCommercialSubtypes[0] || '').trim();
      const legacyFloor = r.floor ? String(r.floor).trim().slice(0, 40) : '';
      const floorFrom = String(r.floor_from || legacyFloor || '').trim().slice(0, 40);
      const floorTo = String(r.floor_to || legacyFloor || floorFrom || '').trim().slice(0, 40);
      const minS = toFiniteNumberOrNull(r.min_size);
      const maxS = toFiniteNumberOrNull(r.max_size);
      const rate = toFiniteNumberOrNull(r.rate);
      if (!floorFrom && !floorTo && minS === null && maxS === null && rate === null) continue;
      const rowSub = (selectedCommercialSubtypes.includes(rawSub as ProjectSubType)
        ? rawSub
        : PROJECT_SUBTYPES_BY_TYPE.Commercial.includes(rawSub as ProjectSubType)
          ? rawSub
          : selectedCommercialSubtypes[0] || '') as string;
      if (!rowSub) throw new Error('Sub Type is required in Commercial Pricing rows.');
      if (!floorFrom || !floorTo) throw new Error(`Floor Range (From & To) is required in Commercial Pricing (${rowSub}).`);
      if ((minS !== null && minS < 0) || (maxS !== null && maxS < 0) || (rate !== null && rate < 0)) {
        throw new Error(`Size and Rate cannot be negative (${rowSub}: ${floorFrom} – ${floorTo}).`);
      }
      if (minS !== null && maxS !== null && minS > maxS) {
        throw new Error(`Min Size cannot exceed Max Size (${rowSub}: ${floorFrom} – ${floorTo}).`);
      }
      commercialPricing.push({
        id: r.id ? String(r.id).slice(0, 64) : uidGen('cp'),
        subtype: rowSub,
        floor_from: floorFrom,
        floor_to: floorTo,
        min_size: minS,
        max_size: maxS,
        size_type: asSizeTypeOrNull(r.size_type) || 'Super Built-Up',
        uom: asAreaUomOrNull(r.uom) || 'Sq. Ft.',
        rate,
        rate_uom: asRateUomOrNull(r.rate_uom) || 'Per Sq. Ft.',
      });
    }
  }

  if (Array.isArray(body.other_charges)) {
    for (const raw of body.other_charges.slice(0, 50)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const rawChargeType = r.charge_type ? String(r.charge_type).trim() : '';
      const chargeType = asOtherChargeTypeOrNull(rawChargeType);
      const rate = toFiniteNumberOrNull(r.rate);
      const uom = asOtherChargeUomOrNull(r.uom) || 'Per Sq. Ft.';
      const sizeType = asSizeTypeOrNull(r.size_type);
      const notes = r.notes ? String(r.notes).trim().slice(0, 300) : null;
      if (rate === null && !notes && !rawChargeType) continue;
      if (!chargeType) {
        throw new Error(`Invalid Type of Charges "${rawChargeType}" in Other Charges table.`);
      }
      if (rate !== null && rate < 0) {
        throw new Error(`Rate cannot be negative for Other Charge "${chargeType}".`);
      }
      if (rate === null && !notes) continue;
      otherCharges.push({
        id: r.id ? String(r.id).slice(0, 64) : uidGen('oc'),
        charge_type: chargeType,
        rate,
        uom,
        size_type: sizeType,
        notes,
      });
    }
  }

  const remarks = body.remarks ? String(body.remarks).trim().slice(0, 2000) : null;

  return {
    project_name: projectName,
    developer_name: developerName,
    project_land_area: projectLandArea,
    project_land_area_uom: projectLandAreaUom,
    project_type: projectType,
    property_subtype: propertySubtype,
    apartment_category: apartmentCategory,
    project_status: projectStatus,
    possession_date: possessionDate,
    building_age: buildingAge,
    rera_registered: reraRegistered,
    rera_number: reraNumber,
    loading_factor: loadingFactor,
    total_phases: totalPhases,
    total_towers: totalTowers,
    total_blocks: totalBlocks,
    total_floors: totalFloors,
    total_units: totalUnits,
    basement_floors: basementFloors,
    architect_names: architectNames,
    locality,
    google_map_location: googleMapLocation,
    developer_contacts: developerContacts,
    apartment_configs: apartmentConfigs,
    showroom_configs: showroomConfigs,
    commercial_configs: commercialConfigs,
    construction_compulsory: constructionCompulsory,
    min_plot_area: minPlotArea,
    max_plot_area: maxPlotArea,
    plot_area_uom: plotAreaUom,
    min_construction_area: minConstructionArea,
    max_construction_area: maxConstructionArea,
    construction_size_type: constructionSizeType,
    construction_area_uom: constructionAreaUom,
    bhk_range_min: bhkRangeMin,
    bhk_range_max: bhkRangeMax,
    commercial_floor_from: commercialFloorFrom,
    commercial_floor_to: commercialFloorTo,
    commercial_min_size: commercialMinSize,
    commercial_max_size: commercialMaxSize,
    commercial_size_type: commercialSizeType,
    commercial_size_uom: commercialSizeUom,
    residential_pricing: residentialPricing,
    commercial_pricing: commercialPricing,
    other_charges: otherCharges,
    remarks,
  };
}

function sanitizePropertyPayload(body: Record<string, unknown>, project: ProjectRecord) {
  let propertySubtype: ProjectSubType = (project.property_subtype || 'Apartments') as ProjectSubType;
  if (project.project_type === 'Commercial') {
    const allowedCommercial = parseCommercialSubtypes(project.property_subtype);
    const validChoices = allowedCommercial.length > 0 ? allowedCommercial : PROJECT_SUBTYPES_BY_TYPE.Commercial;
    const requestedSub = String(body.property_subtype || validChoices[0]) as ProjectSubType;
    if (validChoices.includes(requestedSub)) {
      propertySubtype = requestedSub;
    } else {
      throw new Error(`Unit Sub Type must be one of the project's commercial subtypes (${validChoices.join(', ')}).`);
    }
  } else if (
    project.project_type === 'Residential' &&
    project.property_subtype === 'Apartments' &&
    project.apartment_category === 'Apartments with Showrooms'
  ) {
    const requestedSub = String(body.property_subtype || 'Apartments');
    if (requestedSub === 'Apartments' || requestedSub === 'Showrooms') {
      propertySubtype = requestedSub;
    } else {
      throw new Error('For Apartments with Showrooms projects, Unit Sub Type must be Apartments or Showrooms.');
    }
  }

  const transactionType = String(body.transaction_type || '') as PropertyTransactionType;
  if (transactionType !== 'Sale' && transactionType !== 'Rent') {
    throw new Error('Transaction Type must be either Sale or Rent.');
  }

  const availabilityStatus = String(body.availability_status || '') as PropertyAvailabilityStatus;
  if (!PROPERTY_AVAILABILITY_STATUSES.includes(availabilityStatus)) {
    throw new Error('Availability Status must be Available, On Hold, Sold, or Rented.');
  }

  const ownershipType = String(body.ownership_type || '') as PropertyOwnershipType;
  if (!PROPERTY_OWNERSHIP_TYPES.includes(ownershipType)) {
    throw new Error('Ownership Type must be Owner, Broker, Developer, or Estate Manager.');
  }

  const propertySource = body.property_source ? String(body.property_source).trim().slice(0, 120) : null;

  const unitNumber = String(body.unit_number || '').trim().slice(0, 60);
  if (!unitNumber) {
    throw new Error('Unit Number is mandatory (e.g., A-1203, Shop 12).');
  }

  const block = body.block ? String(body.block).trim().slice(0, 60) : null;
  const floor = body.floor ? String(body.floor).trim().slice(0, 60) : null;
  if (floor && project.total_floors !== null && project.total_floors >= 0) {
    const floorNum = parseFloorNumber(floor);
    if (floorNum !== null && floorNum > project.total_floors) {
      throw new Error(`Selected floor (${floor}) exceeds the linked project's Total Floors (${project.total_floors}).`);
    }
  }
  const bhkConfig = body.bhk_config ? String(body.bhk_config).trim().slice(0, 60) : null;
  const configuredSizeId = body.configured_size_id ? String(body.configured_size_id).trim().slice(0, 128) : null;
  const configuredSizeLabel = body.configured_size_label
    ? String(body.configured_size_label).trim().slice(0, 160)
    : null;
  const configuredSizeValue = toFiniteNumberOrNull(body.configured_size_value);
  const configuredSizeType =
    configuredSizeValue !== null ? asSizeTypeOrNull(body.configured_size_type) || 'Super Built-Up' : null;
  const configuredSizeUom = configuredSizeValue !== null ? asAreaUomOrNull(body.configured_size_uom) || 'Sq. Ft.' : null;

  // Mandatory Pricing Basis (PRD Section 6.8)
  const pricingBasis = String(body.pricing_basis || '') as PropertyPricingBasis;
  if (pricingBasis !== 'per_area' && pricingBasis !== 'total_price') {
    throw new Error('Select a Property Pricing Basis: Per-area price or Total Price.');
  }

  let priceRate: number | null = null;
  let priceRateUom: InventoryRateUom | null = null;
  let priceRateSizeType: InventorySizeType | null = null;
  let totalPrice: number | null = null;
  if (pricingBasis === 'per_area') {
    priceRate = toFiniteNumberOrNull(body.price_rate);
    priceRateUom = asRateUomOrNull(body.price_rate_uom) || 'Per Sq. Ft.';
    priceRateSizeType = asSizeTypeOrNull(body.price_rate_size_type) || 'Super Built-Up';
    if (priceRate === null || priceRate <= 0) {
      throw new Error(`Enter a valid ${transactionType === 'Rent' ? 'Rent' : 'Sale'} rate (> 0) for Per-area pricing.`);
    }
  } else {
    totalPrice = toFiniteNumberOrNull(body.total_price);
    if (totalPrice === null || totalPrice <= 0) {
      throw new Error(`Enter a valid Total ${transactionType === 'Rent' ? 'Rent' : 'Asking'} Price (> 0).`);
    }
  }

  // Optional Other Charges (fetched from Project or custom)
  const propertyOtherCharges: ProjectOtherChargeRow[] = [];
  if (Array.isArray(body.other_charges)) {
    for (const raw of body.other_charges.slice(0, 50)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const rawChargeType = r.charge_type ? String(r.charge_type).trim() : '';
      const chargeType = asOtherChargeTypeOrNull(rawChargeType);
      const rate = toFiniteNumberOrNull(r.rate);
      const uom = asOtherChargeUomOrNull(r.uom) || 'Per Sq. Ft.';
      const sizeType = isAreaBasedOtherChargeUom(uom)
        ? asSizeTypeOrNull(r.size_type) || 'Super Built-Up'
        : null;
      const notes = r.notes ? String(r.notes).trim().slice(0, 300) : null;
      if (rate === null && !notes && !rawChargeType) continue;
      if (!chargeType) {
        throw new Error(`Invalid Type of Charges "${rawChargeType}" in Other Charges.`);
      }
      if (rate !== null && rate < 0) {
        throw new Error(`Rate cannot be negative for Other Charge "${chargeType}".`);
      }
      if (rate === null && !notes) continue;
      propertyOtherCharges.push({
        id: r.id ? String(r.id).slice(0, 64) : uidGen('poc'),
        charge_type: chargeType,
        rate,
        uom,
        size_type: sizeType,
        notes,
      });
    }
  }

  // Optional Area Measurements (PRD Section 6.9)
  const checkNonNegArea = (val: number | null, label: string) => {
    if (val !== null && val < 0) throw new Error(`${label} cannot be negative.`);
    return val;
  };
  const carpetArea = checkNonNegArea(toFiniteNumberOrNull(body.carpet_area), 'Carpet Area');
  const carpetAreaUom = carpetArea !== null ? asAreaUomOrNull(body.carpet_area_uom) || 'Sq. Ft.' : null;
  const builtUpArea = checkNonNegArea(toFiniteNumberOrNull(body.built_up_area), 'Built-up Area');
  const builtUpAreaUom = builtUpArea !== null ? asAreaUomOrNull(body.built_up_area_uom) || 'Sq. Ft.' : null;
  const superBuiltUpArea = checkNonNegArea(toFiniteNumberOrNull(body.super_built_up_area), 'Super Built-Up Area');
  const superBuiltUpAreaUom =
    superBuiltUpArea !== null ? asAreaUomOrNull(body.super_built_up_area_uom) || 'Sq. Ft.' : null;

  if (pricingBasis === 'per_area') {
    const breakdown = computePropertyPricingBreakdown({
      pricing_basis: pricingBasis,
      price_rate: priceRate,
      price_rate_uom: priceRateUom,
      price_rate_size_type: priceRateSizeType,
      total_price: null,
      super_built_up_area: superBuiltUpArea,
      super_built_up_area_uom: superBuiltUpAreaUom,
      carpet_area: carpetArea,
      carpet_area_uom: carpetAreaUom,
      other_charges: propertyOtherCharges,
    });
    totalPrice = breakdown.grandTotal;
  }
  const plotArea = checkNonNegArea(toFiniteNumberOrNull(body.plot_area), 'Plot Area');
  const plotAreaUom = plotArea !== null ? asAreaUomOrNull(body.plot_area_uom) || 'Sq. Yard' : null;
  const constructionArea = checkNonNegArea(toFiniteNumberOrNull(body.construction_area), 'Construction Area');
  const constructionAreaUom =
    constructionArea !== null ? asAreaUomOrNull(body.construction_area_uom) || 'Sq. Ft.' : null;

  // Conditional Furnishing (PRD Section 6.10: ONLY Residential Apartments & Commercial Offices)
  let furnishingStatus: PropertyFurnishingStatus | null = null;
  if (propertySubtype === 'Apartments' || propertySubtype === 'Offices') {
    if (body.furnishing_status) {
      const fs = String(body.furnishing_status).trim() as PropertyFurnishingStatus;
      if (!PROPERTY_FURNISHING_OPTIONS.includes(fs)) {
        throw new Error('Invalid Furnishing Status.');
      }
      furnishingStatus = fs;
    }
  }

  // Conditional Parking (PRD Section 6.11: ALL subtypes except Weekend Homes)
  let parkingAvailable: 'Yes' | 'No' | null = null;
  let coveredParkingCount: number | null = null;
  let openParkingCount: number | null = null;
  let parkingRemarks: string | null = null;
  if (propertySubtype !== 'Weekend Homes') {
    if (body.parking_available === 'Yes' || body.parking_available === 'No') {
      parkingAvailable = body.parking_available;
    }
    if (parkingAvailable === 'Yes') {
      coveredParkingCount = toNonNegIntOrNull(body.covered_parking_count);
      openParkingCount = toNonNegIntOrNull(body.open_parking_count);
    }
    parkingRemarks = body.parking_remarks ? String(body.parking_remarks).trim().slice(0, 300) : null;
  }

  // Conditional Commercial Layout (PRD Section 6.12: Offices & Corporate Houses ONLY)
  const showCommercialLayout = propertySubtype === 'Offices' || propertySubtype === 'Corporate Houses';
  const directorCabins = showCommercialLayout ? toNonNegIntOrNull(body.director_cabins) : null;
  const smallCabins = showCommercialLayout ? toNonNegIntOrNull(body.small_cabins) : null;
  const workstations = showCommercialLayout ? toNonNegIntOrNull(body.workstations) : null;
  const conferenceRooms = showCommercialLayout ? toNonNegIntOrNull(body.conference_rooms) : null;
  const washrooms = showCommercialLayout ? toNonNegIntOrNull(body.washrooms) : null;
  const pantries = showCommercialLayout ? toNonNegIntOrNull(body.pantries) : null;
  const receptionAreas = showCommercialLayout ? toNonNegIntOrNull(body.reception_areas) : null;

  // Repeatable Contacts (PRD Section 6.7 — at least 1 contact required per rules)
  const contacts: PropertyContact[] = [];
  if (Array.isArray(body.contacts)) {
    for (const raw of body.contacts.slice(0, 20)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const contactName = String(r.contact_name || '').trim().slice(0, 120);
      const mobile = String(r.mobile_number || '').trim();
      const alt = r.alternate_number ? String(r.alternate_number).trim() : null;
      const email = r.email ? String(r.email).trim().slice(0, 200) : null;
      const remarks = r.remarks ? String(r.remarks).trim().slice(0, 300) : null;
      if (!contactName && !mobile) continue;
      if (!mobile || !isValidIndianMobile(mobile)) {
        throw new Error(
          `Contact "${contactName || 'Unnamed'}" must have a valid 10-digit Indian mobile starting with 6-9.`
        );
      }
      if (alt && !isValidIndianMobile(alt)) {
        throw new Error(`Alternate mobile for "${contactName || mobile}" must be a valid 10-digit Indian mobile.`);
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error(`Invalid email format for contact "${contactName || mobile}".`);
      }
      contacts.push({
        id: r.id ? String(r.id).slice(0, 64) : uidGen('pc'),
        contact_name: contactName || ownershipType,
        mobile_number: mobile,
        alternate_number: alt,
        email,
        remarks,
      });
    }
  }
  if (contacts.length === 0) {
    throw new Error('At least one Property Contact with a valid 10-digit Mobile Number is mandatory.');
  }

  const description = body.description ? String(body.description).trim().slice(0, 2000) : null;

  return {
    project_id: project.id,
    project_code: project.project_code,
    project_name: project.project_name,
    project_type: project.project_type,
    property_subtype: propertySubtype,
    locality: project.locality,
    transaction_type: transactionType,
    availability_status: availabilityStatus,
    ownership_type: ownershipType,
    property_source: propertySource,
    block,
    floor,
    unit_number: unitNumber,
    bhk_config: bhkConfig,
    configured_size_id: configuredSizeId,
    configured_size_label: configuredSizeLabel,
    configured_size_value: configuredSizeValue,
    configured_size_type: configuredSizeType,
    configured_size_uom: configuredSizeUom,
    pricing_basis: pricingBasis,
    price_rate: priceRate,
    price_rate_uom: priceRateUom,
    price_rate_size_type: priceRateSizeType,
    total_price: totalPrice,
    other_charges: propertyOtherCharges,
    carpet_area: carpetArea,
    carpet_area_uom: carpetAreaUom,
    built_up_area: builtUpArea,
    built_up_area_uom: builtUpAreaUom,
    super_built_up_area: superBuiltUpArea,
    super_built_up_area_uom: superBuiltUpAreaUom,
    plot_area: plotArea,
    plot_area_uom: plotAreaUom,
    construction_area: constructionArea,
    construction_area_uom: constructionAreaUom,
    furnishing_status: furnishingStatus,
    parking_available: parkingAvailable,
    covered_parking_count: coveredParkingCount,
    open_parking_count: openParkingCount,
    parking_remarks: parkingRemarks,
    director_cabins: directorCabins,
    small_cabins: smallCabins,
    workstations,
    conference_rooms: conferenceRooms,
    washrooms,
    pantries,
    reception_areas: receptionAreas,
    contacts,
    description,
  };
}

interface IncomingImageInput {
  id?: string;
  data_url: string;
  image_category?: ProjectImageCategory | null;
  caption?: string | null;
  sort_order?: number;
}

function parseIncomingImages(raw: unknown): IncomingImageInput[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: item.id ? String(item.id).slice(0, 64) : undefined,
      data_url: String(item.data_url || ''),
      image_category: asProjectImageCategoryOrNull(item.image_category),
      caption: item.caption ? String(item.caption).trim().slice(0, 200) : null,
      sort_order:
        typeof item.sort_order === 'number' && Number.isFinite(item.sort_order) && item.sort_order >= 0
          ? Math.floor(item.sort_order)
          : undefined,
    }))
    .filter((img) => img.data_url.length >= 10 && img.data_url.length <= 350000)
    .slice(0, 50);
}

const PDF_CHUNK_RAW_BYTES = 512 * 1024; // 512 KB raw binary -> ~699 KB base64 chars (< 1 MiB Firestore doc cap)

export function formatPdfFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const sliceLen = 0x4000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += sliceLen) {
    const sub = bytes.subarray(i, Math.min(i + sliceLen, bytes.length));
    let chunkStr = '';
    for (let j = 0; j < sub.length; j += 1) {
      chunkStr += String.fromCharCode(sub[j]);
    }
    binary += chunkStr;
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function validateProjectPdfFile(file: File, label = 'Document'): Promise<void> {
  if (!file) throw new Error(`Please select a ${label} PDF file.`);
  const lowerName = file.name.toLowerCase();
  const isPdfType = file.type === 'application/pdf' || (!file.type && lowerName.endsWith('.pdf')) || lowerName.endsWith('.pdf');
  if (!isPdfType) {
    throw new Error(`${label} "${file.name}" must be a PDF (.pdf) file.`);
  }
  if (file.size <= 0) {
    throw new Error(`${label} "${file.name}" is empty.`);
  }
  if (file.size > MAX_PROJECT_PDF_SIZE_BYTES) {
    throw new Error(
      `${label} "${file.name}" is ${formatPdfFileSize(file.size)}. Maximum allowed file size is 50 MB so storage does not overflow.`
    );
  }
  const headerBytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const headerText = String.fromCharCode(...headerBytes);
  if (!headerText.startsWith('%PDF-')) {
    throw new Error(`${label} "${file.name}" does not appear to be a valid PDF document.`);
  }
}

async function deleteProjectDocumentRecords(projectId: string, docId: string): Promise<void> {
  try {
    const chunkSnap = await withFirestoreRetry(() =>
      getDocs(collection(db, 'projects', projectId, 'documents', docId, 'chunks'))
    );
    const docsToDelete = chunkSnap.docs;
    for (let i = 0; i < docsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of docsToDelete.slice(i, i + 400)) {
        batch.delete(d.ref);
      }
      await withFirestoreRetry(() => batch.commit());
    }
    await withFirestoreRetry(() =>
      deleteDoc(doc(db, 'projects', projectId, 'documents', docId))
    );
  } catch {
    // non-fatal cleanup
  }
}

export async function uploadProjectPdfDocument(params: {
  projectId: string;
  docType: ProjectDocType;
  file: File;
  user: UserProfile;
  previousDocId?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<ProjectDocumentMeta> {
  const { projectId, docType, file, user, previousDocId, onProgress } = params;
  const label = docType === 'brochure' ? 'Brochure' : 'Fact Sheet';
  await ensureFirestoreOnline();
  const userUid = await requireAuthenticatedUid(user);
  await validateProjectPdfFile(file, label);

  const docId = uidGen(docType === 'brochure' ? 'pdoc_br' : 'pdoc_fs');
  const totalChunks = Math.max(1, Math.ceil(file.size / PDF_CHUNK_RAW_BYTES));
  const safeFileName = file.name.trim().slice(0, 240) || `${docType}.pdf`;
  const uploadedAtIso = new Date().toISOString();

  onProgress?.(2);

  try {
    await withFirestoreRetry(() =>
      setDoc(doc(db, 'projects', projectId, 'documents', docId), {
        id: docId,
        parent_id: projectId,
        doc_type: docType,
        file_name: safeFileName,
        file_size: file.size,
        mime_type: 'application/pdf',
        chunk_count: totalChunks,
        uploaded_by: userUid,
        createdAt: serverTimestamp(),
      })
    );

    const BATCH_CHUNKS = 8; // ~5.6 MB per batch commit (safely below 10 MiB limit)
    for (let startIdx = 0; startIdx < totalChunks; startIdx += BATCH_CHUNKS) {
      const endIdx = Math.min(startIdx + BATCH_CHUNKS, totalChunks);
      const batch = writeBatch(db);

      for (let idx = startIdx; idx < endIdx; idx += 1) {
        const byteStart = idx * PDF_CHUNK_RAW_BYTES;
        const byteEnd = Math.min(byteStart + PDF_CHUNK_RAW_BYTES, file.size);
        const buf = await file.slice(byteStart, byteEnd).arrayBuffer();
        const b64 = uint8ToBase64(new Uint8Array(buf));
        const chunkId = `chk_${String(idx).padStart(4, '0')}`;
        batch.set(doc(db, 'projects', projectId, 'documents', docId, 'chunks', chunkId), {
          id: chunkId,
          parent_id: projectId,
          doc_id: docId,
          chunk_index: idx,
          data_b64: b64,
          uploaded_by: userUid,
          createdAt: serverTimestamp(),
        });
      }

      await withFirestoreRetry(() => batch.commit());
      onProgress?.(Math.min(95, Math.round((endIdx / totalChunks) * 95)));
    }

    const meta: ProjectDocumentMeta = {
      doc_id: docId,
      doc_type: docType,
      file_name: safeFileName,
      file_size: file.size,
      mime_type: 'application/pdf',
      chunk_count: totalChunks,
      uploaded_by: userUid,
      uploaded_at: uploadedAtIso,
    };

    const fieldKey = docType === 'brochure' ? 'brochure_doc' : 'fact_sheet_doc';
    await withFirestoreRetry(() =>
      updateDoc(doc(db, 'projects', projectId), {
        [fieldKey]: meta,
        updatedAt: serverTimestamp(),
      })
    );

    if (previousDocId && previousDocId !== docId) {
      await deleteProjectDocumentRecords(projectId, previousDocId);
    }

    await writeInventoryAudit({
      entityType: 'project',
      entityId: projectId,
      actionType: `${label} Uploaded`,
      fieldName: fieldKey,
      newValue: `${safeFileName} (${formatPdfFileSize(file.size)})`,
      user,
    });

    onProgress?.(100);
    return meta;
  } catch (error) {
    await deleteProjectDocumentRecords(projectId, docId);
    handleFirestoreError(error, OperationType.WRITE, `projects/${projectId}/documents/${docId}`);
  }
}

export async function removeProjectPdfDocument(params: {
  projectId: string;
  docType: ProjectDocType;
  docId?: string | null;
  user: UserProfile;
}): Promise<void> {
  const { projectId, docType, docId, user } = params;
  const label = docType === 'brochure' ? 'Brochure' : 'Fact Sheet';
  const fieldKey = docType === 'brochure' ? 'brochure_doc' : 'fact_sheet_doc';
  await ensureFirestoreOnline();
  await requireAuthenticatedUid(user);
  try {
    await withFirestoreRetry(() =>
      updateDoc(doc(db, 'projects', projectId), {
        [fieldKey]: null,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
  if (docId) {
    await deleteProjectDocumentRecords(projectId, docId);
  }
  await writeInventoryAudit({
    entityType: 'project',
    entityId: projectId,
    actionType: `${label} Removed`,
    fieldName: fieldKey,
    user,
  });
}

export async function fetchProjectPdfBlob(
  projectId: string,
  meta: ProjectDocumentMeta,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  onProgress?.(10);
  let docs;
  try {
    const snap = await withFirestoreRetry(() =>
      getDocs(collection(db, 'projects', projectId, 'documents', meta.doc_id, 'chunks'))
    );
    docs = snap.docs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `projects/${projectId}/documents/${meta.doc_id}/chunks`);
  }

  const ordered = docs
    .map((d) => d.data() as { chunk_index?: number; data_b64?: string })
    .sort((a, b) => Number(a.chunk_index || 0) - Number(b.chunk_index || 0));

  if (ordered.length === 0) {
    throw new Error(`No file data found for "${meta.file_name}".`);
  }

  onProgress?.(60);
  const parts: BlobPart[] = ordered.map((row) => {
    const bytes = base64ToUint8(String(row.data_b64 || ''));
    const buf = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buf).set(bytes);
    return buf;
  });
  onProgress?.(100);
  return new Blob(parts, { type: 'application/pdf' });
}

async function fetchEntityImages(collectionName: 'projects' | 'properties', parentId: string): Promise<InventoryImageRecord[]> {
  try {
    const snap = await withFirestoreRetry(() =>
      getDocs(collection(db, collectionName, parentId, 'images'))
    );
    return snap.docs
      .map((d) => mapInventoryImageDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${collectionName}/${parentId}/images`);
  }
}

function parseBhkNumber(bhk: string | null | undefined): number | null {
  if (!bhk) return null;
  const match = String(bhk).trim().match(/^(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

function areaToSqFt(value: number, uom: InventoryAreaUom | string | null | undefined): number {
  if (uom === 'Sq. Yard') return value * 9;
  if (uom === 'Sq. Meter') return value * 10.7639104;
  return value;
}

function rateToPerSqFt(rate: number, rateUom: InventoryRateUom | string | null | undefined): number {
  if (rateUom === 'Per Sq. Yard') return rate / 9;
  if (rateUom === 'Per Sq. Meter') return rate / 10.7639104;
  return rate;
}

function rangeOverlaps(
  itemMin: number,
  itemMax: number,
  filterMin: number | null,
  filterMax: number | null
): boolean {
  const lo = Math.min(itemMin, itemMax);
  const hi = Math.max(itemMin, itemMax);
  if (filterMax !== null && lo > filterMax) return false;
  if (filterMin !== null && hi < filterMin) return false;
  return true;
}

function getPropertySizeEntries(p: PropertyRecord): Array<{ value: number; uom: InventoryAreaUom }> {
  const entries: Array<{ value: number; uom: InventoryAreaUom }> = [];
  if (p.configured_size_value && p.configured_size_value > 0) {
    entries.push({ value: p.configured_size_value, uom: p.configured_size_uom || 'Sq. Ft.' });
  }
  if (p.super_built_up_area && p.super_built_up_area > 0) {
    entries.push({ value: p.super_built_up_area, uom: p.super_built_up_area_uom || 'Sq. Ft.' });
  }
  if (p.built_up_area && p.built_up_area > 0) {
    entries.push({ value: p.built_up_area, uom: p.built_up_area_uom || 'Sq. Ft.' });
  }
  if (p.carpet_area && p.carpet_area > 0) {
    entries.push({ value: p.carpet_area, uom: p.carpet_area_uom || 'Sq. Ft.' });
  }
  if (p.plot_area && p.plot_area > 0) {
    entries.push({ value: p.plot_area, uom: p.plot_area_uom || 'Sq. Yard' });
  }
  if (p.construction_area && p.construction_area > 0) {
    entries.push({ value: p.construction_area, uom: p.construction_area_uom || 'Sq. Ft.' });
  }
  return entries;
}

function getPropertyEffectivePrice(p: PropertyRecord): number | null {
  return computePropertyPricingBreakdown(p).grandTotal;
}

function projectMatchesBhk(p: ProjectRecord, linkedProps: PropertyRecord[], bhk: string): boolean {
  if (p.project_type !== 'Residential') return false;
  const targetLower = bhk.trim().toLowerCase();
  if (p.apartment_configs.some((c) => c.bhk.trim().toLowerCase() === targetLower)) return true;
  if (p.residential_pricing.some((rp) => rp.bhk && rp.bhk.trim().toLowerCase() === targetLower)) return true;

  if (p.bhk_range_min || p.bhk_range_max) {
    if (p.bhk_range_min?.trim().toLowerCase() === targetLower) return true;
    if (p.bhk_range_max?.trim().toLowerCase() === targetLower) return true;
    const targetNum = parseBhkNumber(bhk);
    const minNum = parseBhkNumber(p.bhk_range_min);
    const maxNum = parseBhkNumber(p.bhk_range_max);
    if (targetNum !== null && (minNum !== null || maxNum !== null)) {
      const lo = minNum ?? targetNum;
      const hi = maxNum ?? targetNum;
      if (targetNum >= Math.min(lo, hi) && targetNum <= Math.max(lo, hi)) return true;
    }
  }

  if (linkedProps.some((pr) => pr.bhk_config && pr.bhk_config.trim().toLowerCase() === targetLower)) {
    return true;
  }
  return false;
}

function projectMatchesSizeRange(
  p: ProjectRecord,
  linkedProps: PropertyRecord[],
  minSize: number | null,
  maxSize: number | null,
  sizeUom: InventoryAreaUom | ''
): boolean {
  const fMin = minSize !== null ? (sizeUom ? areaToSqFt(minSize, sizeUom) : minSize) : null;
  const fMax = maxSize !== null ? (sizeUom ? areaToSqFt(maxSize, sizeUom) : maxSize) : null;
  const norm = (val: number, uom: InventoryAreaUom | string | null | undefined) =>
    sizeUom ? areaToSqFt(val, uom) : val;

  const ranges: Array<[number, number]> = [];
  for (const c of p.apartment_configs) {
    if (c.size > 0) {
      const v = norm(c.size, c.uom);
      ranges.push([v, v]);
    }
  }
  for (const sc of p.showroom_configs) {
    if (sc.size > 0) {
      const v = norm(sc.size, sc.uom);
      ranges.push([v, v]);
    }
  }
  for (const rp of p.residential_pricing) {
    if (rp.configured_size && rp.configured_size > 0) {
      const v = norm(rp.configured_size, rp.size_uom || 'Sq. Ft.');
      ranges.push([v, v]);
    }
  }
  if ((p.min_plot_area && p.min_plot_area > 0) || (p.max_plot_area && p.max_plot_area > 0)) {
    const lo = p.min_plot_area && p.min_plot_area > 0 ? p.min_plot_area : (p.max_plot_area as number);
    const hi = p.max_plot_area && p.max_plot_area > 0 ? p.max_plot_area : lo;
    ranges.push([norm(lo, p.plot_area_uom || 'Sq. Yard'), norm(hi, p.plot_area_uom || 'Sq. Yard')]);
  }
  if ((p.min_construction_area && p.min_construction_area > 0) || (p.max_construction_area && p.max_construction_area > 0)) {
    const lo =
      p.min_construction_area && p.min_construction_area > 0
        ? p.min_construction_area
        : (p.max_construction_area as number);
    const hi = p.max_construction_area && p.max_construction_area > 0 ? p.max_construction_area : lo;
    ranges.push([
      norm(lo, p.construction_area_uom || 'Sq. Ft.'),
      norm(hi, p.construction_area_uom || 'Sq. Ft.'),
    ]);
  }
  for (const cc of p.commercial_configs) {
    if ((cc.min_size && cc.min_size > 0) || (cc.max_size && cc.max_size > 0)) {
      const lo = cc.min_size && cc.min_size > 0 ? cc.min_size : (cc.max_size as number);
      const hi = cc.max_size && cc.max_size > 0 ? cc.max_size : lo;
      ranges.push([norm(lo, cc.uom || 'Sq. Ft.'), norm(hi, cc.uom || 'Sq. Ft.')]);
    }
  }
  if ((p.commercial_min_size && p.commercial_min_size > 0) || (p.commercial_max_size && p.commercial_max_size > 0)) {
    const lo =
      p.commercial_min_size && p.commercial_min_size > 0
        ? p.commercial_min_size
        : (p.commercial_max_size as number);
    const hi = p.commercial_max_size && p.commercial_max_size > 0 ? p.commercial_max_size : lo;
    ranges.push([
      norm(lo, p.commercial_size_uom || 'Sq. Ft.'),
      norm(hi, p.commercial_size_uom || 'Sq. Ft.'),
    ]);
  }
  for (const cp of p.commercial_pricing) {
    if ((cp.min_size && cp.min_size > 0) || (cp.max_size && cp.max_size > 0)) {
      const lo = cp.min_size && cp.min_size > 0 ? cp.min_size : (cp.max_size as number);
      const hi = cp.max_size && cp.max_size > 0 ? cp.max_size : lo;
      ranges.push([norm(lo, cp.uom || 'Sq. Ft.'), norm(hi, cp.uom || 'Sq. Ft.')]);
    }
  }
  for (const pr of linkedProps) {
    for (const s of getPropertySizeEntries(pr)) {
      const v = norm(s.value, s.uom);
      ranges.push([v, v]);
    }
  }

  return ranges.some(([lo, hi]) => rangeOverlaps(lo, hi, fMin, fMax));
}

function projectMatchesBudgetRange(
  p: ProjectRecord,
  linkedProps: PropertyRecord[],
  minBudget: number | null,
  maxBudget: number | null
): boolean {
  const priceRanges: Array<[number, number]> = [];

  // Collect project area ranges in Sq. Ft. for rate-based multiplication
  const sqftRanges: Array<[number, number]> = [];
  for (const c of p.apartment_configs) {
    if (c.size > 0) {
      const sq = areaToSqFt(c.size, c.uom);
      sqftRanges.push([sq, sq]);
    }
  }
  for (const sc of p.showroom_configs) {
    if (sc.size > 0) {
      const sq = areaToSqFt(sc.size, sc.uom);
      sqftRanges.push([sq, sq]);
    }
  }
  if ((p.min_construction_area && p.min_construction_area > 0) || (p.max_construction_area && p.max_construction_area > 0)) {
    const lo =
      p.min_construction_area && p.min_construction_area > 0
        ? p.min_construction_area
        : (p.max_construction_area as number);
    const hi = p.max_construction_area && p.max_construction_area > 0 ? p.max_construction_area : lo;
    sqftRanges.push([
      areaToSqFt(lo, p.construction_area_uom || 'Sq. Ft.'),
      areaToSqFt(hi, p.construction_area_uom || 'Sq. Ft.'),
    ]);
  }
  if ((p.min_plot_area && p.min_plot_area > 0) || (p.max_plot_area && p.max_plot_area > 0)) {
    const lo = p.min_plot_area && p.min_plot_area > 0 ? p.min_plot_area : (p.max_plot_area as number);
    const hi = p.max_plot_area && p.max_plot_area > 0 ? p.max_plot_area : lo;
    sqftRanges.push([
      areaToSqFt(lo, p.plot_area_uom || 'Sq. Yard'),
      areaToSqFt(hi, p.plot_area_uom || 'Sq. Yard'),
    ]);
  }

  for (const rp of p.residential_pricing) {
    if (rp.pricing_method === 'unit_wise' && rp.total_price && rp.total_price > 0) {
      priceRanges.push([rp.total_price, rp.total_price]);
    } else if (rp.pricing_method === 'rate_based') {
      const rates = [rp.regular_rate, rp.dp_rate, rp.semi_dp_rate].filter(
        (v): v is number => typeof v === 'number' && v > 0
      );
      if (rates.length > 0) {
        const minRateSqFt = Math.min(...rates.map((r) => rateToPerSqFt(r, rp.rate_uom)));
        const maxRateSqFt = Math.max(...rates.map((r) => rateToPerSqFt(r, rp.rate_uom)));
        if (rp.configured_size && rp.configured_size > 0) {
          const sq = areaToSqFt(rp.configured_size, rp.size_uom || 'Sq. Ft.');
          priceRanges.push([minRateSqFt * sq, maxRateSqFt * sq]);
        } else if (sqftRanges.length > 0) {
          for (const [loSq, hiSq] of sqftRanges) {
            priceRanges.push([minRateSqFt * loSq, maxRateSqFt * hiSq]);
          }
        }
      }
    }
  }

  for (const cp of p.commercial_pricing) {
    if (cp.rate && cp.rate > 0) {
      const rateSqFt = rateToPerSqFt(cp.rate, cp.rate_uom);
      const matchingCfg =
        p.commercial_configs.find((cc) => cc.subtype === cp.subtype && ((cc.min_size && cc.min_size > 0) || (cc.max_size && cc.max_size > 0))) ||
        p.commercial_configs.find((cc) => (cc.min_size && cc.min_size > 0) || (cc.max_size && cc.max_size > 0));
      const loRaw = cp.min_size && cp.min_size > 0 ? cp.min_size : matchingCfg?.min_size || p.commercial_min_size;
      const hiRaw =
        cp.max_size && cp.max_size > 0
          ? cp.max_size
          : matchingCfg?.max_size || p.commercial_max_size || loRaw;
      const uom = cp.uom || matchingCfg?.uom || p.commercial_size_uom || 'Sq. Ft.';
      if (loRaw && loRaw > 0) {
        const loSq = areaToSqFt(loRaw, uom);
        const hiSq = areaToSqFt(hiRaw && hiRaw > 0 ? hiRaw : loRaw, uom);
        priceRanges.push([rateSqFt * loSq, rateSqFt * hiSq]);
      }
    }
  }

  for (const pr of linkedProps) {
    const effPrice = getPropertyEffectivePrice(pr);
    if (effPrice !== null) {
      priceRanges.push([effPrice, effPrice]);
    }
  }

  return priceRanges.some(([lo, hi]) => rangeOverlaps(lo, hi, minBudget, maxBudget));
}

export async function handleInventoryRequest<T = unknown>(
  path: string,
  params: URLSearchParams,
  method: string,
  body: Record<string, unknown>,
  user: UserProfile
): Promise<{ handled: boolean; data?: T }> {
  const actorName = (user.full_name || user.email || 'User').trim().slice(0, 120);

  // ==================== PROJECTS ====================
  if (path === '/api/projects' && method === 'GET') {
    const lightweight = params.get('lightweight') === '1';
    const [projectsAll, propertiesAll] = await Promise.all([
      fetchActiveProjects(),
      lightweight ? Promise.resolve([] as PropertyRecord[]) : fetchActiveProperties(),
    ]);
    const propertyCounts: Record<string, number> = {};
    const propsByProject: Record<string, PropertyRecord[]> = {};
    for (const prop of propertiesAll) {
      propertyCounts[prop.project_id] = (propertyCounts[prop.project_id] || 0) + 1;
      if (!propsByProject[prop.project_id]) propsByProject[prop.project_id] = [];
      propsByProject[prop.project_id].push(prop);
    }

    const search = (params.get('search') || '').trim().toLowerCase();
    const projectType = params.get('project_type') || '';
    const subtype = params.get('property_subtype') || '';
    const status = params.get('project_status') || '';
    const locality = params.get('locality') || '';
    const bhk = (params.get('bhk') || '').trim();
    const sizeMin = toFiniteNumberOrNull(params.get('size_min'));
    const sizeMax = toFiniteNumberOrNull(params.get('size_max'));
    const sizeUom = asAreaUomOrNull(params.get('size_uom')) || '';
    const budgetMin = toFiniteNumberOrNull(params.get('budget_min'));
    const budgetMax = toFiniteNumberOrNull(params.get('budget_max'));

    const filtered = projectsAll.filter((p) => {
      if (projectType && p.project_type !== projectType) return false;
      if (subtype) {
        if (p.project_type === 'Commercial') {
          if (!parseCommercialSubtypes(p.property_subtype).includes(subtype as ProjectSubType)) {
            return false;
          }
        } else if (p.property_subtype !== subtype) {
          return false;
        }
      }
      if (status && p.project_status !== status) return false;
      if (locality && p.locality !== locality) return false;
      const linked = propsByProject[p.id] || [];
      if (bhk && !projectMatchesBhk(p, linked, bhk)) return false;
      if ((sizeMin !== null || sizeMax !== null) && !projectMatchesSizeRange(p, linked, sizeMin, sizeMax, sizeUom)) {
        return false;
      }
      if ((budgetMin !== null || budgetMax !== null) && !projectMatchesBudgetRange(p, linked, budgetMin, budgetMax)) {
        return false;
      }
      if (search) {
        const hay = `${p.id} ${p.project_code} ${p.project_name} ${p.developer_name} ${p.locality} ${p.rera_number || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return { handled: true, data: { projects: filtered, propertyCounts } as T };
  }

  if (path === '/api/projects' && method === 'POST') {
    await ensureFirestoreOnline();
    const actorUid = await requireAuthenticatedUid(user);
    const clean = sanitizeProjectPayload(body);
    const existingProjects = await fetchActiveProjects();
    if (
      existingProjects.some(
        (p) => p.project_name.trim().toLowerCase() === clean.project_name.trim().toLowerCase()
      )
    ) {
      throw new Error(`A project named "${clean.project_name}" already exists in Project Master.`);
    }

    const imagesInput = parseIncomingImages(body.images).slice(0, 50);
    const rawCoverUrl =
      imagesInput.length > 0 ? await createThumbnailDataUrl(imagesInput[0].data_url).catch(() => null) : null;
    const coverImageUrl = rawCoverUrl && rawCoverUrl.length <= 150000 ? rawCoverUrl : null;

    const projectCode = await allocateSequenceCode('PRJ');
    const projectId = projectCode.replace('-', '_');
    const projRef = doc(db, 'projects', projectId);

    try {
      await withFirestoreRetry(() =>
        setDoc(projRef, {
          id: projectId,
          project_code: projectCode,
          ...clean,
          image_count: imagesInput.length,
          cover_image_url: coverImageUrl,
          created_by: actorUid,
          created_by_name: actorName,
          is_deleted: false,
          deleted_at: null,
          deleted_by: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}`);
    }

    let uploadedImagesCount = 0;
    try {
      const IMG_BATCH = 8;
      for (let start = 0; start < imagesInput.length; start += IMG_BATCH) {
        const chunk = imagesInput.slice(start, start + IMG_BATCH);
        const batch = writeBatch(db);
        chunk.forEach((img, offset) => {
          const idx = start + offset;
          const imgId = uidGen('pimg');
          batch.set(doc(db, 'projects', projectId, 'images', imgId), {
            id: imgId,
            parent_id: projectId,
            data_url: img.data_url,
            image_category: img.image_category || null,
            caption: img.caption,
            sort_order: idx,
            uploaded_by: actorUid,
            createdAt: serverTimestamp(),
          });
        });
        await withFirestoreRetry(() => batch.commit());
        uploadedImagesCount += chunk.length;
      }
    } catch (imgError) {
      try {
        await withFirestoreRetry(() =>
          updateDoc(projRef, {
            image_count: uploadedImagesCount,
            cover_image_url: uploadedImagesCount > 0 ? coverImageUrl : null,
            updatedAt: serverTimestamp(),
          })
        );
      } catch {
        // non-blocking metadata sync
      }
      const [partialSnap, partialImages] = await Promise.all([
        withFirestoreRetry(() => getDoc(projRef)).catch(() => null),
        fetchEntityImages('projects', projectId).catch(() => [] as InventoryImageRecord[]),
      ]);
      try {
        handleFirestoreError(imgError, OperationType.CREATE, `projects/${projectId}/images`);
      } catch (wrappedErr) {
        if (wrappedErr instanceof Error && partialSnap && partialSnap.exists()) {
          (
            wrappedErr as Error & {
              savedProject?: ProjectRecord;
              savedImages?: InventoryImageRecord[];
            }
          ).savedProject = mapProjectDoc(projectId, partialSnap.data() as Record<string, unknown>);
          (
            wrappedErr as Error & {
              savedImages?: InventoryImageRecord[];
            }
          ).savedImages = partialImages;
        }
        throw wrappedErr;
      }
    }

    await writeInventoryAudit({
      entityType: 'project',
      entityId: projectId,
      actionType: 'Created',
      fieldName: 'project_name',
      newValue: `${projectCode} · ${clean.project_name}`,
      user,
    });

    const [freshSnap, createdImages] = await Promise.all([
      withFirestoreRetry(() => getDoc(projRef)),
      fetchEntityImages('projects', projectId),
    ]);
    return {
      handled: true,
      data: {
        project: mapProjectDoc(projectId, freshSnap.data() as Record<string, unknown>),
        images: createdImages,
      } as T,
    };
  }

  if (path.startsWith('/api/projects/')) {
    const projectId = path.split('/')[3];
    if (!projectId) throw new Error('Invalid project ID.');

    if (method === 'GET') {
      const [projSnap, images, propertiesAll] = await Promise.all([
        withFirestoreRetry(() => getDoc(doc(db, 'projects', projectId))),
        fetchEntityImages('projects', projectId),
        fetchActiveProperties(),
      ]);
      if (!projSnap.exists()) throw new Error('Project not found.');
      const project = mapProjectDoc(projSnap.id, projSnap.data() as Record<string, unknown>);
      if (project.is_deleted === 1) throw new Error('Project has been deleted.');
      const linkedProperties = propertiesAll.filter((p) => p.project_id === projectId);
      return {
        handled: true,
        data: { project, images, properties: linkedProperties } as T,
      };
    }

    if (method === 'PATCH') {
      await ensureFirestoreOnline();
      const actorUid = await requireAuthenticatedUid(user);
      const projRef = doc(db, 'projects', projectId);
      const projSnap = await withFirestoreRetry(() => getDoc(projRef));
      if (!projSnap.exists()) throw new Error('Project not found.');
      const current = mapProjectDoc(projSnap.id, projSnap.data() as Record<string, unknown>);
      if (current.is_deleted === 1) throw new Error('Deleted projects cannot be edited.');

      const clean = sanitizeProjectPayload(body);
      const existingProjects = await fetchActiveProjects();
      if (
        existingProjects.some(
          (p) =>
            p.id !== projectId &&
            p.project_name.trim().toLowerCase() === clean.project_name.trim().toLowerCase()
        )
      ) {
        throw new Error(`Another project named "${clean.project_name}" already exists.`);
      }

      const removedImageIds = Array.isArray(body.removed_image_ids)
        ? body.removed_image_ids.map((x) => String(x)).filter(Boolean)
        : [];
      const newImages = parseIncomingImages(body.new_images);
      const updatedImages = Array.isArray(body.updated_images)
        ? body.updated_images
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && item.id))
            .map((item) => ({
              id: String(item.id).slice(0, 64),
              image_category: asProjectImageCategoryOrNull(item.image_category),
              caption: item.caption ? String(item.caption).trim().slice(0, 200) : null,
              sort_order:
                typeof item.sort_order === 'number' && Number.isFinite(item.sort_order) && item.sort_order >= 0
                  ? Math.floor(item.sort_order)
                  : undefined,
            }))
        : [];

      for (const remId of removedImageIds) {
        try {
          await deleteDoc(doc(db, 'projects', projectId, 'images', remId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}/images/${remId}`);
        }
      }

      for (const upd of updatedImages) {
        if (removedImageIds.includes(upd.id)) continue;
        const patchFields: Record<string, unknown> = {
          image_category: upd.image_category || null,
          caption: upd.caption,
        };
        if (typeof upd.sort_order === 'number') {
          patchFields.sort_order = upd.sort_order;
        }
        try {
          await withFirestoreRetry(() =>
            updateDoc(doc(db, 'projects', projectId, 'images', upd.id), patchFields)
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}/images/${upd.id}`);
        }
      }

      const existingRemaining = (await fetchEntityImages('projects', projectId)).filter(
        (img) => !removedImageIds.includes(img.id)
      );
      const baseSort = existingRemaining.reduce((mx, img) => Math.max(mx, img.sort_order + 1), 0);

      for (let i = 0; i < newImages.length; i++) {
        const imgId = uidGen('pimg');
        try {
          await withFirestoreRetry(() =>
            setDoc(doc(db, 'projects', projectId, 'images', imgId), {
              id: imgId,
              parent_id: projectId,
              data_url: newImages[i].data_url,
              image_category: newImages[i].image_category || null,
              caption: newImages[i].caption,
              sort_order: typeof newImages[i].sort_order === 'number' ? newImages[i].sort_order : baseSort + i,
              uploaded_by: actorUid,
              createdAt: serverTimestamp(),
            })
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}/images/${imgId}`);
        }
      }

      const allFinalImages = await fetchEntityImages('projects', projectId);
      const coverImageUrl =
        allFinalImages.length > 0
          ? await createThumbnailDataUrl(allFinalImages[0].data_url).catch(() => current.cover_image_url)
          : null;

      try {
        await withFirestoreRetry(() =>
          updateDoc(projRef, {
            ...clean,
            image_count: Math.min(50, allFinalImages.length),
            cover_image_url: coverImageUrl,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
      }

      // Sync project_name / locality / project_type onto linked properties if changed
      if (
        clean.project_name !== current.project_name ||
        clean.locality !== current.locality ||
        clean.project_type !== current.project_type
      ) {
        const linked = (await fetchActiveProperties()).filter((pr) => pr.project_id === projectId);
        if (linked.length > 0) {
          const b = writeBatch(db);
          for (const pr of linked.slice(0, 450)) {
            b.update(doc(db, 'properties', pr.id), {
              project_name: clean.project_name,
              locality: clean.locality,
              project_type: clean.project_type,
              updatedAt: serverTimestamp(),
            });
          }
          try {
            await b.commit();
          } catch (error) {
            handleFirestoreError(error, OperationType.WRITE, 'properties');
          }
        }
      }

      await writeInventoryAudit({
        entityType: 'project',
        entityId: projectId,
        actionType: 'Updated',
        fieldName: 'project_name',
        previousValue: current.project_name,
        newValue: clean.project_name,
        user,
      });

      const updatedSnap = await withFirestoreRetry(() => getDoc(projRef));
      return {
        handled: true,
        data: {
          project: mapProjectDoc(projectId, updatedSnap.data() as Record<string, unknown>),
          images: allFinalImages,
        } as T,
      };
    }

    if (method === 'DELETE') {
      if (user.role !== 'super_admin') throw new Error('Only Super Admin can delete a project.');
      await ensureFirestoreOnline();
      const actorUid = await requireAuthenticatedUid(user);
      const projRef = doc(db, 'projects', projectId);
      const projSnap = await withFirestoreRetry(() => getDoc(projRef));
      if (!projSnap.exists()) throw new Error('Project not found.');
      const current = mapProjectDoc(projSnap.id, projSnap.data() as Record<string, unknown>);

      const linked = (await fetchActiveProperties()).filter((pr) => pr.project_id === projectId);
      if (linked.length > 0) {
        throw new Error(
          `Cannot delete "${current.project_name}" because ${linked.length} active property unit(s) are linked to it.`
        );
      }

      try {
        await withFirestoreRetry(() =>
          updateDoc(projRef, {
            is_deleted: true,
            deleted_at: new Date().toISOString(),
            deleted_by: actorUid,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
      }

      await writeInventoryAudit({
        entityType: 'project',
        entityId: projectId,
        actionType: 'Deleted',
        fieldName: 'project_code',
        previousValue: `${current.project_code} · ${current.project_name}`,
        user,
      });

      return { handled: true, data: { ok: true } as T };
    }
  }

  // ==================== PROPERTIES ====================
  if (path === '/api/properties' && method === 'GET') {
    const propertiesAll = await fetchActiveProperties();
    const search = (params.get('search') || '').trim().toLowerCase();
    const projectId = params.get('project_id') || '';
    const projectType = params.get('project_type') || '';
    const subtype = params.get('property_subtype') || '';
    const txType = params.get('transaction_type') || '';
    const status = params.get('availability_status') || '';
    const ownership = params.get('ownership_type') || '';
    const propertySource = params.get('property_source') || '';
    const locality = params.get('locality') || '';
    const bhk = (params.get('bhk_config') || '').trim();
    const furnishing = (params.get('furnishing_status') || '').trim();
    const sizeMin = toFiniteNumberOrNull(params.get('size_min'));
    const sizeMax = toFiniteNumberOrNull(params.get('size_max'));
    const sizeUom = asAreaUomOrNull(params.get('size_uom')) || '';
    const budgetMin = toFiniteNumberOrNull(params.get('budget_min'));
    const budgetMax = toFiniteNumberOrNull(params.get('budget_max'));

    const fSizeMin = sizeMin !== null ? (sizeUom ? areaToSqFt(sizeMin, sizeUom) : sizeMin) : null;
    const fSizeMax = sizeMax !== null ? (sizeUom ? areaToSqFt(sizeMax, sizeUom) : sizeMax) : null;

    const filtered = propertiesAll.filter((p) => {
      if (projectId && p.project_id !== projectId) return false;
      if (projectType && p.project_type !== projectType) return false;
      if (subtype && p.property_subtype !== subtype) return false;
      if (txType && p.transaction_type !== txType) return false;
      if (status && p.availability_status !== status) return false;
      if (ownership && p.ownership_type !== ownership) return false;
      if (propertySource && p.property_source !== propertySource) return false;
      if (locality && p.locality !== locality) return false;
      if (bhk && (!p.bhk_config || p.bhk_config.trim().toLowerCase() !== bhk.toLowerCase())) return false;
      if (furnishing && p.furnishing_status !== furnishing) return false;
      if (fSizeMin !== null || fSizeMax !== null) {
        const sizes = getPropertySizeEntries(p);
        if (sizes.length === 0) return false;
        const matchedSize = sizes.some((s) => {
          const val = sizeUom ? areaToSqFt(s.value, s.uom) : s.value;
          return rangeOverlaps(val, val, fSizeMin, fSizeMax);
        });
        if (!matchedSize) return false;
      }
      if (budgetMin !== null || budgetMax !== null) {
        const price = getPropertyEffectivePrice(p);
        if (price === null || !rangeOverlaps(price, price, budgetMin, budgetMax)) return false;
      }
      if (search) {
        const contactStr = p.contacts.map((c) => `${c.contact_name} ${c.mobile_number}`).join(' ');
        const hay = `${p.property_code} ${p.project_code} ${p.project_name} ${p.unit_number} ${p.block || ''} ${p.locality} ${p.bhk_config || ''} ${p.property_source || ''} ${contactStr}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return { handled: true, data: { properties: filtered } as T };
  }

  if (path === '/api/properties' && method === 'POST') {
    await ensureFirestoreOnline();
    const actorUid = await requireAuthenticatedUid(user);
    const projectId = String(body.project_id || '').trim();
    if (!projectId) {
      throw new Error('Mandatory Project Master selection is required before saving a property.');
    }
    const projSnap = await withFirestoreRetry(() => getDoc(doc(db, 'projects', projectId)));
    if (!projSnap.exists()) {
      throw new Error('Selected Project Master record does not exist.');
    }
    const project = mapProjectDoc(projSnap.id, projSnap.data() as Record<string, unknown>);
    if (project.is_deleted === 1) {
      throw new Error('Cannot link a property to a deleted project.');
    }

    const clean = sanitizePropertyPayload(body, project);
    const imagesInput = parseIncomingImages(body.images);
    const coverImageUrl =
      imagesInput.length > 0 ? await createThumbnailDataUrl(imagesInput[0].data_url).catch(() => null) : null;

    const propertyCode = await allocateSequenceCode('PRP');
    const propertyId = propertyCode.replace('-', '_');

    try {
      await withFirestoreRetry(() =>
        setDoc(doc(db, 'properties', propertyId), {
          id: propertyId,
          property_code: propertyCode,
          ...clean,
          image_count: imagesInput.length,
          cover_image_url: coverImageUrl,
          created_by: actorUid,
          created_by_name: actorName,
          is_deleted: false,
          deleted_at: null,
          deleted_by: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `properties/${propertyId}`);
    }

    for (let i = 0; i < imagesInput.length; i++) {
      const imgId = uidGen('uimg');
      try {
        await withFirestoreRetry(() =>
          setDoc(doc(db, 'properties', propertyId, 'images', imgId), {
            id: imgId,
            parent_id: propertyId,
            data_url: imagesInput[i].data_url,
            caption: imagesInput[i].caption,
            sort_order: i,
            uploaded_by: actorUid,
            createdAt: serverTimestamp(),
          })
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `properties/${propertyId}/images/${imgId}`);
      }
    }

    await writeInventoryAudit({
      entityType: 'property',
      entityId: propertyId,
      actionType: 'Created',
      fieldName: 'property_code',
      newValue: `${propertyCode} · ${project.project_name} (${clean.unit_number} · ${clean.transaction_type})`,
      user,
    });

    const freshSnap = await withFirestoreRetry(() => getDoc(doc(db, 'properties', propertyId)));
    return {
      handled: true,
      data: { property: mapPropertyDoc(propertyId, freshSnap.data() as Record<string, unknown>) } as T,
    };
  }

  if (path.startsWith('/api/properties/')) {
    const propertyId = path.split('/')[3];
    if (!propertyId) throw new Error('Invalid property ID.');

    if (method === 'GET') {
      const propSnap = await withFirestoreRetry(() => getDoc(doc(db, 'properties', propertyId)));
      if (!propSnap.exists()) throw new Error('Property not found.');
      const property = mapPropertyDoc(propSnap.id, propSnap.data() as Record<string, unknown>);
      if (property.is_deleted === 1) throw new Error('Property has been deleted.');

      const [images, projSnap] = await Promise.all([
        fetchEntityImages('properties', propertyId),
        withFirestoreRetry(() => getDoc(doc(db, 'projects', property.project_id))),
      ]);
      const project = projSnap.exists()
        ? mapProjectDoc(projSnap.id, projSnap.data() as Record<string, unknown>)
        : null;

      return {
        handled: true,
        data: { property, images, project } as T,
      };
    }

    if (method === 'PATCH') {
      await ensureFirestoreOnline();
      const actorUid = await requireAuthenticatedUid(user);
      const propRef = doc(db, 'properties', propertyId);
      const propSnap = await withFirestoreRetry(() => getDoc(propRef));
      if (!propSnap.exists()) throw new Error('Property not found.');
      const current = mapPropertyDoc(propSnap.id, propSnap.data() as Record<string, unknown>);
      if (current.is_deleted === 1) throw new Error('Deleted properties cannot be edited.');

      // Quick availability status update path
      if (body.quick_status_only === true) {
        const nextStatus = String(body.availability_status || '') as PropertyAvailabilityStatus;
        if (!PROPERTY_AVAILABILITY_STATUSES.includes(nextStatus)) {
          throw new Error('Availability Status must be Available, On Hold, Sold, or Rented.');
        }
        try {
          await withFirestoreRetry(() =>
            updateDoc(propRef, {
              availability_status: nextStatus,
              updatedAt: serverTimestamp(),
            })
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `properties/${propertyId}`);
        }
        await writeInventoryAudit({
          entityType: 'property',
          entityId: propertyId,
          actionType: 'Status Changed',
          fieldName: 'availability_status',
          previousValue: current.availability_status,
          newValue: nextStatus,
          user,
        });
        const freshSnap = await withFirestoreRetry(() => getDoc(propRef));
        return {
          handled: true,
          data: { property: mapPropertyDoc(propertyId, freshSnap.data() as Record<string, unknown>) } as T,
        };
      }

      const projectId = String(body.project_id || current.project_id).trim();
      const projSnap = await withFirestoreRetry(() => getDoc(doc(db, 'projects', projectId)));
      if (!projSnap.exists()) throw new Error('Selected Project Master record does not exist.');
      const project = mapProjectDoc(projSnap.id, projSnap.data() as Record<string, unknown>);
      if (project.is_deleted === 1) throw new Error('Selected Project Master record is deleted.');

      const clean = sanitizePropertyPayload(body, project);
      const removedImageIds = Array.isArray(body.removed_image_ids)
        ? body.removed_image_ids.map((x) => String(x)).filter(Boolean)
        : [];
      const newImages = parseIncomingImages(body.new_images);

      for (const remId of removedImageIds) {
        try {
          await deleteDoc(doc(db, 'properties', propertyId, 'images', remId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `properties/${propertyId}/images/${remId}`);
        }
      }

      const existingRemaining = (await fetchEntityImages('properties', propertyId)).filter(
        (img) => !removedImageIds.includes(img.id)
      );
      const baseSort = existingRemaining.reduce((mx, img) => Math.max(mx, img.sort_order + 1), 0);

      for (let i = 0; i < newImages.length; i++) {
        const imgId = uidGen('uimg');
        try {
          await withFirestoreRetry(() =>
            setDoc(doc(db, 'properties', propertyId, 'images', imgId), {
              id: imgId,
              parent_id: propertyId,
              data_url: newImages[i].data_url,
              caption: newImages[i].caption,
              sort_order: baseSort + i,
              uploaded_by: actorUid,
              createdAt: serverTimestamp(),
            })
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `properties/${propertyId}/images/${imgId}`);
        }
      }

      const allFinalImages = await fetchEntityImages('properties', propertyId);
      const coverImageUrl =
        allFinalImages.length > 0
          ? await createThumbnailDataUrl(allFinalImages[0].data_url).catch(() => current.cover_image_url)
          : null;

      try {
        await withFirestoreRetry(() =>
          updateDoc(propRef, {
            ...clean,
            image_count: Math.min(50, allFinalImages.length),
            cover_image_url: coverImageUrl,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `properties/${propertyId}`);
      }

      await writeInventoryAudit({
        entityType: 'property',
        entityId: propertyId,
        actionType: 'Updated',
        fieldName: 'unit_number',
        previousValue: `${current.property_code} · ${current.unit_number}`,
        newValue: `${current.property_code} · ${clean.unit_number} (${clean.transaction_type} · ${clean.availability_status})`,
        user,
      });

      const updatedSnap = await withFirestoreRetry(() => getDoc(propRef));
      return {
        handled: true,
        data: {
          property: mapPropertyDoc(propertyId, updatedSnap.data() as Record<string, unknown>),
          images: allFinalImages,
        } as T,
      };
    }

    if (method === 'DELETE') {
      if (user.role !== 'super_admin') throw new Error('Only Super Admin can delete a property.');
      await ensureFirestoreOnline();
      const actorUid = await requireAuthenticatedUid(user);
      const propRef = doc(db, 'properties', propertyId);
      const propSnap = await withFirestoreRetry(() => getDoc(propRef));
      if (!propSnap.exists()) throw new Error('Property not found.');
      const current = mapPropertyDoc(propSnap.id, propSnap.data() as Record<string, unknown>);

      try {
        await withFirestoreRetry(() =>
          updateDoc(propRef, {
            is_deleted: true,
            deleted_at: new Date().toISOString(),
            deleted_by: actorUid,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `properties/${propertyId}`);
      }

      await writeInventoryAudit({
        entityType: 'property',
        entityId: propertyId,
        actionType: 'Deleted',
        fieldName: 'property_code',
        previousValue: `${current.property_code} · ${current.project_name} (${current.unit_number})`,
        user,
      });

      return { handled: true, data: { ok: true } as T };
    }
  }

  return { handled: false };
}
