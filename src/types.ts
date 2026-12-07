export type UserRole = 'super_admin' | 'sales_executive';
export type UserStatus = 'active' | 'inactive';
export type ThemeMode = 'light' | 'dark';
export type LeadViewMode = 'table' | 'kanban';

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'custom'
  | 'all_time';

export type MasterCategory =
  | 'lead_source'
  | 'property_source'
  | 'lead_stage'
  | 'property_type'
  | 'property_subtype'
  | 'transaction_type'
  | 'locality'
  | 'bhk_config'
  | 'dead_reason'
  | 'furnishing_type'
  | 'possession_pref';

export interface MasterItem {
  id: string;
  category: MasterCategory;
  name: string;
  parent_value: string | null;
  sort_order: number;
  is_active: number;
  is_terminal: number;
  terminal_outcome: 'won' | 'lost' | null;
  system_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserProfile {
  id: string;
  uid?: string | null;
  email: string;
  full_name: string;
  mobile: string;
  designation: string;
  role: UserRole;
  status: UserStatus;
  profile_photo: string | null;
  theme_preference: ThemeMode;
  lead_view_preference: LeadViewMode;
  page_size_preference: number;
  table_columns_preference: string[] | null;
  active_lead_count?: number;
  invite_id?: string | null;
  is_pending_claim?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompanySettings {
  company_name: string;
  short_name: string;
  company_logo: string | null;
  default_table_columns: string[];
  lead_seq?: number;
  project_seq?: number;
  property_seq?: number;
}

export interface DuplicateMatch {
  id: string;
  lead_code: string;
  customer_name: string;
  mobile: string;
  requirement_summary: string;
  stage: string;
  assigned_to: string | null;
  assigned_to_name: string;
  is_deleted: number;
  created_at: string;
}

export interface LeadRecord {
  id: string;
  lead_code: string;
  customer_name: string;
  mobile: string;
  alternate_mobile: string | null;
  whatsapp: string | null;
  email: string | null;
  company_name: string | null;
  customer_remarks: string | null;
  lead_source: string;
  property_type: string;
  property_subtype: string;
  transaction_type: string;
  localities: string[];
  budget_from: number | null;
  budget_to: number | null;
  min_area: number | null;
  max_area: number | null;
  min_plot_area: number | null;
  max_plot_area: number | null;
  min_construction_area: number | null;
  max_construction_area: number | null;
  area_unit: string | null;
  bhk_config: string | null;
  commercial_config: string | null;
  furnishing_type: string | null;
  preferred_floor: string | null;
  possession_pref: string | null;
  required_workstations: number | null;
  required_cabins: number | null;
  requirement_remarks: string | null;
  stage: string;
  is_terminal_stage?: boolean;
  created_by: string;
  created_by_name?: string;
  assigned_to: string;
  assigned_to_uid?: string | null;
  assigned_to_email?: string;
  assigned_to_name?: string;
  is_deleted: number;
  deleted_at: string | null;
  deleted_by: string | null;
  deleted_by_name?: string | null;
  is_inactive: number;
  inactive_since: string | null;
  last_qualifying_interaction_at: string;
  last_interaction_type: string | null;
  last_interaction_remarks: string | null;
  inactive_days?: number;
  booking_date: string | null;
  booking_project_name: string | null;
  final_transaction_amount: number | null;
  brokerage_amount: number | null;
  brokerage_percentage: number | null;
  payment_status: 'Pending' | 'Partially Paid' | 'Paid' | null;
  booking_remarks: string | null;
  dead_reason: string | null;
  dead_remarks: string | null;
  dead_by: string | null;
  dead_by_name?: string | null;
  dead_at: string | null;
  import_batch_ref: string | null;
  created_at: string;
  updated_at: string;
}

export type ActivityType =
  | 'Follow-up Call'
  | 'WhatsApp Follow-up'
  | 'Site Visit'
  | 'Meeting'
  | 'Other';

export type ActivityStatus = 'Pending' | 'Completed' | 'Cancelled';

export interface ActivityRecord {
  id: string;
  lead_id: string;
  lead_code?: string;
  customer_name?: string;
  customer_mobile?: string;
  lead_stage?: string;
  activity_type: ActivityType;
  scheduled_date: string;
  scheduled_time: string;
  scheduled_at: string;
  assigned_to: string;
  assigned_to_uid?: string | null;
  assigned_to_email?: string;
  assigned_to_name?: string;
  description: string | null;
  status: ActivityStatus;
  is_overdue?: boolean;
  completed_by: string | null;
  completed_by_name?: string | null;
  completed_at: string | null;
  completion_remarks: string | null;
  cancelled_by: string | null;
  cancelled_by_name?: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  reschedule_count: number;
  previous_schedule_json: string | null;
  created_by: string;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
}

export type CommunicationType =
  | 'Call Completed'
  | 'WhatsApp Message Sent'
  | 'Customer Response Received'
  | 'Discussion Summary'
  | 'Next Action/Follow-up Remarks';

export interface CommunicationRecord {
  id: string;
  lead_id: string;
  comm_type: CommunicationType;
  description: string;
  next_action_remarks: string | null;
  employee_id: string;
  employee_name: string;
  created_at: string;
}

export interface TimelineEvent {
  id: string;
  lead_id: string;
  event_type: string;
  description: string;
  metadata: Record<string, unknown> | null;
  employee_id: string | null;
  employee_name: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  lead_id: string | null;
  lead_code?: string | null;
  action_type: string;
  field_name: string | null;
  previous_value: string | null;
  new_value: string | null;
  remarks: string | null;
  employee_id: string | null;
  employee_name: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  lead_id: string | null;
  lead_code?: string | null;
  activity_id: string | null;
  notif_type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface ImportBatchRecord {
  id: string;
  batch_ref: string;
  filename: string;
  uploaded_by: string;
  uploaded_by_name: string;
  total_count: number;
  success_count: number;
  skipped_count: number;
  failed_count: number;
  decisions: Array<{
    rowNumber: number;
    mobile: string;
    customerName: string;
    decision: 'skip' | 'separate';
    matchedLeadCodes: string[];
  }>;
  errors: Array<{
    rowNumber: number;
    customerName: string;
    mobile: string;
    errors: string[];
    raw: Record<string, string>;
  }>;
  created_at: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  raw: Record<string, string>;
  normalized: Record<string, unknown>;
  errors: string[];
  duplicates: DuplicateMatch[];
  isValid: boolean;
}

export const ALL_TABLE_COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'lead_code', label: 'Lead ID' },
  { key: 'customer_name', label: 'Customer Name' },
  { key: 'mobile', label: 'Mobile' },
  { key: 'requirement', label: 'Property Requirement' },
  { key: 'localities', label: 'Localities' },
  { key: 'budget', label: 'Budget (INR)' },
  { key: 'stage', label: 'Stage' },
  { key: 'lead_source', label: 'Source' },
  { key: 'assigned_to', label: 'Assigned To' },
  { key: 'last_interaction', label: 'Last Interaction' },
  { key: 'created_at', label: 'Created Date' },
];

export const DEFAULT_TABLE_COLUMNS = [
  'lead_code',
  'customer_name',
  'mobile',
  'requirement',
  'localities',
  'budget',
  'stage',
  'assigned_to',
  'created_at',
];

export const AREA_UNITS = ['Sq. Ft.', 'Sq. Yards (Vaar)', 'Sq. Mtr.'] as const;

// ==================== PROJECT MASTER & PROPERTY MASTER (INVENTORY PART 1) ====================

export type InventoryAreaUom = 'Sq. Ft.' | 'Sq. Meter' | 'Sq. Yard';
export type InventorySizeType = 'Carpet' | 'Super Built-Up';
export type InventoryRateUom = 'Per Sq. Ft.' | 'Per Sq. Yard' | 'Per Sq. Meter';
export type ProjectType = 'Residential' | 'Commercial';
export type ProjectSubType =
  | 'Apartments'
  | 'Bungalows'
  | 'Weekend Homes'
  | 'Offices'
  | 'Showrooms'
  | 'Corporate Houses';
export type ApartmentCategory = 'Exclusive Apartments' | 'Apartments with Showrooms';
export type ProjectStatus = 'Ready to Move' | 'Under Construction' | 'Pre Launch';
export type BuildingAgeOption =
  | '0–2 Years'
  | '2–5 Years'
  | '5–10 Years'
  | '10–15 Years'
  | '15–20 Years'
  | '20+ Years';

export const INVENTORY_AREA_UOMS: InventoryAreaUom[] = ['Sq. Ft.', 'Sq. Meter', 'Sq. Yard'];
export const INVENTORY_SIZE_TYPES: InventorySizeType[] = ['Super Built-Up', 'Carpet'];
export const INVENTORY_RATE_UOMS: InventoryRateUom[] = ['Per Sq. Ft.', 'Per Sq. Yard', 'Per Sq. Meter'];

export const PROJECT_SUBTYPES_BY_TYPE: Record<ProjectType, ProjectSubType[]> = {
  Residential: ['Apartments', 'Bungalows', 'Weekend Homes'],
  Commercial: ['Offices', 'Showrooms', 'Corporate Houses'],
};

export function parseCommercialSubtypes(raw: string | string[] | null | undefined): ProjectSubType[] {
  const validCommercial = PROJECT_SUBTYPES_BY_TYPE.Commercial;
  const parts = Array.isArray(raw)
    ? raw.map((s) => String(s || '').trim())
    : String(raw || '')
        .split(',')
        .map((s) => s.trim());
  const set = new Set<ProjectSubType>();
  for (const p of parts) {
    if (validCommercial.includes(p as ProjectSubType)) {
      set.add(p as ProjectSubType);
    }
  }
  return validCommercial.filter((item) => set.has(item));
}

export function formatCommercialSubtypes(items: ProjectSubType[]): string {
  return parseCommercialSubtypes(items).join(', ');
}

export const PROJECT_STATUS_OPTIONS: ProjectStatus[] = ['Ready to Move', 'Under Construction', 'Pre Launch'];

export const BUILDING_AGE_OPTIONS: BuildingAgeOption[] = [
  '0–2 Years',
  '2–5 Years',
  '5–10 Years',
  '10–15 Years',
  '15–20 Years',
  '20+ Years',
];

export const APARTMENT_UNIT_TYPES = ['Simplex', 'Duplex', 'Triplex', 'Penthouse'] as const;
export type ApartmentUnitType = (typeof APARTMENT_UNIT_TYPES)[number];

export const PENTHOUSE_UNIT_TYPES = [
  'Simplex Penthouse',
  'Duplex Penthouse',
  'Triplex Penthouse',
] as const;
export type PenthouseUnitType = (typeof PENTHOUSE_UNIT_TYPES)[number];

export const PROJECT_IMAGE_CATEGORIES = [
  'Amenities',
  'Interior',
  'Sample House',
  'Elevation',
] as const;
export type ProjectImageCategory = (typeof PROJECT_IMAGE_CATEGORIES)[number];

export const PROJECT_DOC_TYPES = ['brochure', 'fact_sheet'] as const;
export type ProjectDocType = (typeof PROJECT_DOC_TYPES)[number];

export const MAX_PROJECT_PDF_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export interface ProjectDocumentMeta {
  doc_id: string;
  doc_type: ProjectDocType;
  file_name: string;
  file_size: number;
  mime_type: 'application/pdf';
  chunk_count: number;
  uploaded_by: string;
  uploaded_at: string;
}

export function ordinalFloorLabel(n: number): string {
  if (n === 0) return 'Ground Floor';
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th Floor`;
  switch (n % 10) {
    case 1:
      return `${n}st Floor`;
    case 2:
      return `${n}nd Floor`;
    case 3:
      return `${n}rd Floor`;
    default:
      return `${n}th Floor`;
  }
}

export const COMMERCIAL_FLOOR_OPTIONS: string[] = Array.from({ length: 46 }, (_, i) => ordinalFloorLabel(i));

export function buildFloorOptionsUpTo(maxFloor: number): string[] {
  const capped = Math.max(0, Math.min(200, Math.floor(maxFloor)));
  return Array.from({ length: capped + 1 }, (_, i) => ordinalFloorLabel(i));
}

export function parseFloorNumber(floor: string | null | undefined): number | null {
  if (!floor) return null;
  const trimmed = floor.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === 'ground floor' || trimmed === 'ground' || trimmed === '0') return 0;
  const wordMap: Record<string, number> = {
    'first floor': 1,
    'second floor': 2,
    'third floor': 3,
    'fourth floor': 4,
    'fifth floor': 5,
  };
  if (trimmed in wordMap) return wordMap[trimmed];
  const m = /^(\d+)(?:st|nd|rd|th)?\s*(?:floor)?$/i.exec(trimmed);
  if (m) {
    const n = Number(m[1]);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
}

export function getFloorRangeList(fromFloor: string | null | undefined, toFloor: string | null | undefined): string[] {
  const fromIdx = fromFloor ? COMMERCIAL_FLOOR_OPTIONS.indexOf(fromFloor) : -1;
  const toIdx = toFloor ? COMMERCIAL_FLOOR_OPTIONS.indexOf(toFloor) : -1;
  if (fromIdx === -1 && toIdx === -1) return [];
  const start = fromIdx !== -1 ? fromIdx : 0;
  const end = toIdx !== -1 ? toIdx : start;
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  return COMMERCIAL_FLOOR_OPTIONS.slice(lo, hi + 1);
}

export interface ProjectMapLocation {
  lat: number;
  lng: number;
  formatted_address?: string;
  place_id?: string;
  maps_url?: string;
}

export interface ProjectDeveloperContact {
  id: string;
  contact_person_name: string;
  designation: string;
  mobile_number: string;
  alternate_number: string | null;
  email: string | null;
}

export interface ProjectApartmentConfigRow {
  id: string;
  block: string;
  bhk: string;
  unit_type?: ApartmentUnitType | null;
  penthouse_type?: PenthouseUnitType | null;
  terrace_area?: number | null;
  terrace_uom?: InventoryAreaUom | null;
  size: number;
  size_type?: InventorySizeType | null;
  uom: InventoryAreaUom;
  height_ft?: number | null;
}

export interface ProjectShowroomConfigRow {
  id: string;
  block: string;
  floor: string;
  size: number;
  size_type?: InventorySizeType | null;
  uom: InventoryAreaUom;
  height_ft?: number | null;
}

export interface ProjectResidentialPricingRow {
  id: string;
  config_id: string | null;
  bhk: string;
  configured_size: number | null;
  size_type?: InventorySizeType | null;
  size_uom: InventoryAreaUom | null;
  pricing_method: 'rate_based' | 'unit_wise';
  regular_rate: number | null;
  dp_rate: number | null;
  semi_dp_rate: number | null;
  rate_uom: 'Per Sq. Ft.' | 'Per Sq. Yard' | null;
  unit_price_type: 'Basic Price' | 'Box Price' | null;
  total_price: number | null;
}

export interface ProjectCommercialConfigRow {
  id: string;
  subtype: string;
  floor_from: string;
  floor_to: string;
  min_size: number | null;
  max_size: number | null;
  size_type: InventorySizeType;
  uom: InventoryAreaUom;
  height_ft?: number | null;
}

export interface ProjectCommercialPricingRow {
  id: string;
  config_id?: string | null;
  subtype: string;
  floor_from: string;
  floor_to: string;
  min_size: number | null;
  max_size: number | null;
  size_type?: InventorySizeType | null;
  uom: InventoryAreaUom;
  height_ft?: number | null;
  rate: number | null;
  rate_uom: InventoryRateUom;
}

export const PROJECT_OTHER_CHARGE_TYPES = [
  'Other Charges',
  'Package',
  'Maintenance Deposit',
  'Running Maintenance',
  'PLC',
  'FRC',
  'Advocate Fee',
  'Parking Charges',
] as const;
export type ProjectOtherChargeType = (typeof PROJECT_OTHER_CHARGE_TYPES)[number];

export const PROJECT_OTHER_CHARGE_UOMS = [
  'Per Sq. Ft.',
  'Per Sq. Yard',
  'Per Sq. Meter',
  'Per Unit',
  'Lump Sum',
] as const;
export type ProjectOtherChargeUom = (typeof PROJECT_OTHER_CHARGE_UOMS)[number];

export interface ProjectOtherChargeRow {
  id: string;
  charge_type: ProjectOtherChargeType;
  rate: number | null;
  uom: ProjectOtherChargeUom;
  size_type: InventorySizeType | null;
  notes: string | null;
}

export interface InventoryImageRecord {
  id: string;
  parent_id: string;
  data_url: string;
  image_category?: ProjectImageCategory | null;
  caption: string | null;
  sort_order: number;
  uploaded_by: string;
  created_at: string;
}

export interface ProjectRecord {
  id: string;
  project_code: string;
  project_name: string;
  developer_name: string;
  project_land_area: number | null;
  project_land_area_uom: InventoryAreaUom | null;
  project_type: ProjectType;
  property_subtype: string;
  apartment_category: ApartmentCategory | null;
  project_status: ProjectStatus;
  possession_date: string | null;
  building_age: BuildingAgeOption | null;
  rera_registered: boolean;
  rera_number: string | null;
  loading_factor: number | null;
  total_phases: number | null;
  total_towers: number | null;
  total_blocks: number | null;
  total_floors: number | null;
  total_units: number | null;
  basement_floors: number | null;
  architect_names: string[];
  locality: string;
  google_map_location: ProjectMapLocation | null;
  developer_contacts: ProjectDeveloperContact[];
  apartment_configs: ProjectApartmentConfigRow[];
  showroom_configs: ProjectShowroomConfigRow[];
  commercial_configs: ProjectCommercialConfigRow[];
  construction_compulsory: boolean | null;
  min_plot_area: number | null;
  max_plot_area: number | null;
  plot_area_uom: InventoryAreaUom | null;
  min_construction_area: number | null;
  max_construction_area: number | null;
  construction_size_type: InventorySizeType | null;
  construction_area_uom: InventoryAreaUom | null;
  bhk_range_min: string | null;
  bhk_range_max: string | null;
  commercial_floor_from: string | null;
  commercial_floor_to: string | null;
  commercial_min_size: number | null;
  commercial_max_size: number | null;
  commercial_size_type: InventorySizeType | null;
  commercial_size_uom: InventoryAreaUom | null;
  residential_pricing: ProjectResidentialPricingRow[];
  commercial_pricing: ProjectCommercialPricingRow[];
  other_charges: ProjectOtherChargeRow[];
  image_count: number;
  cover_image_url: string | null;
  brochure_doc: ProjectDocumentMeta | null;
  fact_sheet_doc: ProjectDocumentMeta | null;
  remarks: string | null;
  created_by: string;
  created_by_name?: string;
  is_deleted: number;
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  updated_at: string;
}

export type PropertyTransactionType = 'Sale' | 'Rent';
export type PropertyAvailabilityStatus = 'Available' | 'On Hold' | 'Sold' | 'Rented';
export type PropertyOwnershipType = 'Owner' | 'Broker' | 'Developer' | 'Estate Manager';
export type PropertyPricingBasis = 'per_area' | 'total_price';
export type PropertyFurnishingStatus = 'Unfurnished' | 'Semi-Furnished' | 'Fully Furnished';

export const PROPERTY_AVAILABILITY_STATUSES: PropertyAvailabilityStatus[] = [
  'Available',
  'On Hold',
  'Sold',
  'Rented',
];

export const PROPERTY_OWNERSHIP_TYPES: PropertyOwnershipType[] = [
  'Owner',
  'Broker',
  'Developer',
  'Estate Manager',
];

export const PROPERTY_FURNISHING_OPTIONS: PropertyFurnishingStatus[] = [
  'Unfurnished',
  'Semi-Furnished',
  'Fully Furnished',
];

export interface PropertyContact {
  id: string;
  contact_name: string;
  mobile_number: string;
  alternate_number: string | null;
  email: string | null;
  remarks: string | null;
}

export interface PropertyRecord {
  id: string;
  property_code: string;
  project_id: string;
  project_code: string;
  project_name: string;
  project_type: ProjectType;
  property_subtype: ProjectSubType;
  locality: string;
  transaction_type: PropertyTransactionType;
  availability_status: PropertyAvailabilityStatus;
  ownership_type: PropertyOwnershipType;
  property_source: string | null;
  block: string | null;
  floor: string | null;
  unit_number: string;
  bhk_config: string | null;
  configured_size_id: string | null;
  configured_size_label: string | null;
  configured_size_value: number | null;
  configured_size_type: InventorySizeType | null;
  configured_size_uom: InventoryAreaUom | null;
  pricing_basis: PropertyPricingBasis;
  price_rate: number | null;
  price_rate_uom: InventoryRateUom | null;
  price_rate_size_type: InventorySizeType | null;
  total_price: number | null;
  other_charges: ProjectOtherChargeRow[];
  carpet_area: number | null;
  carpet_area_uom: InventoryAreaUom | null;
  built_up_area: number | null;
  built_up_area_uom: InventoryAreaUom | null;
  super_built_up_area: number | null;
  super_built_up_area_uom: InventoryAreaUom | null;
  plot_area: number | null;
  plot_area_uom: InventoryAreaUom | null;
  construction_area: number | null;
  construction_area_uom: InventoryAreaUom | null;
  furnishing_status: PropertyFurnishingStatus | null;
  parking_available: 'Yes' | 'No' | null;
  covered_parking_count: number | null;
  open_parking_count: number | null;
  parking_remarks: string | null;
  director_cabins: number | null;
  small_cabins: number | null;
  workstations: number | null;
  conference_rooms: number | null;
  washrooms: number | null;
  pantries: number | null;
  reception_areas: number | null;
  contacts: PropertyContact[];
  description: string | null;
  image_count: number;
  cover_image_url: string | null;
  created_by: string;
  created_by_name?: string;
  is_deleted: number;
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeInventorySizeType(val: string | null | undefined): InventorySizeType | null {
  if (!val) return null;
  const s = String(val).trim();
  if (s === 'Carpet') return 'Carpet';
  if (s === 'Super Built-Up' || s === 'Super Built-up' || s === 'Super Buildup') return 'Super Built-Up';
  return null;
}

export function isAreaBasedOtherChargeUom(uom: ProjectOtherChargeUom | InventoryRateUom | string): boolean {
  return uom === 'Per Sq. Ft.' || uom === 'Per Sq. Yard' || uom === 'Per Sq. Meter';
}

export function calculateAreaRateAmount(
  rate: number,
  rateUom: ProjectOtherChargeUom | InventoryRateUom | string | null | undefined,
  area: number | null | undefined,
  areaUom: InventoryAreaUom | string | null | undefined
): number | null {
  if (!Number.isFinite(rate) || rate <= 0) return null;
  if (area == null || !Number.isFinite(area) || area <= 0) return null;
  const rUom = rateUom || 'Per Sq. Ft.';
  const aUom = areaUom || 'Sq. Ft.';
  if (
    (rUom === 'Per Sq. Ft.' && aUom === 'Sq. Ft.') ||
    (rUom === 'Per Sq. Yard' && aUom === 'Sq. Yard') ||
    (rUom === 'Per Sq. Meter' && aUom === 'Sq. Meter')
  ) {
    return Math.round(rate * area);
  }
  const ratePerSqFt =
    rUom === 'Per Sq. Yard' ? rate / 9 : rUom === 'Per Sq. Meter' ? rate / 10.7639104 : rate;
  const areaInSqFt =
    aUom === 'Sq. Yard' ? area * 9 : aUom === 'Sq. Meter' ? area * 10.7639104 : area;
  return Math.round(ratePerSqFt * areaInSqFt);
}

export interface PropertyPricingBreakdown {
  basePrice: number | null;
  missingBaseAreaType: InventorySizeType | null;
  chargeItems: Array<{
    row: ProjectOtherChargeRow;
    amount: number | null;
    missingAreaType: InventorySizeType | null;
  }>;
  otherChargesTotal: number;
  hasUnresolvedAreaCharges: boolean;
  grandTotal: number | null;
}

export function computePropertyPricingBreakdown(input: {
  pricing_basis: PropertyPricingBasis;
  price_rate: number | null;
  price_rate_uom: InventoryRateUom | null;
  price_rate_size_type?: InventorySizeType | string | null;
  total_price: number | null;
  super_built_up_area: number | null;
  super_built_up_area_uom: InventoryAreaUom | null;
  carpet_area: number | null;
  carpet_area_uom: InventoryAreaUom | null;
  other_charges?: ProjectOtherChargeRow[];
}): PropertyPricingBreakdown {
  let basePrice: number | null = null;
  let missingBaseAreaType: InventorySizeType | null = null;

  if (input.pricing_basis === 'per_area') {
    const basisType: InventorySizeType =
      normalizeInventorySizeType(input.price_rate_size_type) || 'Super Built-Up';
    const areaVal = basisType === 'Carpet' ? input.carpet_area : input.super_built_up_area;
    const areaUom = basisType === 'Carpet' ? input.carpet_area_uom : input.super_built_up_area_uom;
    if (input.price_rate && input.price_rate > 0) {
      const calc = calculateAreaRateAmount(input.price_rate, input.price_rate_uom, areaVal, areaUom);
      if (calc !== null) {
        basePrice = calc;
      } else {
        missingBaseAreaType = basisType;
      }
    }
  } else {
    basePrice = input.total_price && input.total_price > 0 ? input.total_price : null;
  }

  let otherChargesTotal = 0;
  let hasUnresolvedAreaCharges = false;
  const chargeItems = (input.other_charges || []).map((row) => {
    if (row.rate === null || row.rate === undefined || !Number.isFinite(row.rate) || row.rate <= 0) {
      return { row, amount: null, missingAreaType: null };
    }
    if (!isAreaBasedOtherChargeUom(row.uom)) {
      const fixed = Math.round(row.rate);
      otherChargesTotal += fixed;
      return { row, amount: fixed, missingAreaType: null };
    }
    const basisType: InventorySizeType = normalizeInventorySizeType(row.size_type) || 'Super Built-Up';
    const areaVal = basisType === 'Carpet' ? input.carpet_area : input.super_built_up_area;
    const areaUom = basisType === 'Carpet' ? input.carpet_area_uom : input.super_built_up_area_uom;
    const calc = calculateAreaRateAmount(row.rate, row.uom, areaVal, areaUom);
    if (calc !== null) {
      otherChargesTotal += calc;
      return { row, amount: calc, missingAreaType: null };
    }
    hasUnresolvedAreaCharges = true;
    return { row, amount: null, missingAreaType: basisType };
  });

  const grandTotal =
    basePrice !== null
      ? basePrice + otherChargesTotal
      : otherChargesTotal > 0
      ? otherChargesTotal
      : null;

  return {
    basePrice,
    missingBaseAreaType,
    chargeItems,
    otherChargesTotal,
    hasUnresolvedAreaCharges,
    grandTotal,
  };
}

// ==================== MATCHMAKING & LEAD SHORTLIST ====================

export type MatchTier = 'exact' | 'near' | 'alternative';
export type MatchShortlistItemType = 'property' | 'project';

export interface LeadShortlistItem {
  id: string;
  lead_id: string;
  item_type: MatchShortlistItemType;
  entity_id: string;
  entity_code: string;
  title: string;
  subtitle: string;
  project_id: string;
  locality: string;
  match_tier: 'exact' | 'near' | 'manual';
  matched_criteria: string[];
  missed_criteria: string[];
  display_price: number | null;
  consultant_notes: string | null;
  sort_order: number;
  added_by: string;
  added_by_name: string;
  created_at: string;
  updated_at: string;
}

