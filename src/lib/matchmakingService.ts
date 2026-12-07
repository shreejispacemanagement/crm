import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore/lite';
import {
  computePropertyPricingBreakdown,
  getFloorRangeList,
  parseCommercialSubtypes,
  parseFloorNumber,
  type InventoryAreaUom,
  type InventoryRateUom,
  type LeadRecord,
  type LeadShortlistItem,
  type ProjectRecord,
  type PropertyRecord,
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

export interface MatchmakingFilterOptions {
  tolerancePct: number; // 0 = Strict, 10, 15, 25
  strictLocality: boolean;
  includeOnHold: boolean;
  includeNearMatches: boolean;
}

export const DEFAULT_MATCHMAKING_OPTIONS: MatchmakingFilterOptions = {
  tolerancePct: 15,
  strictLocality: true,
  includeOnHold: false,
  includeNearMatches: true,
};

export interface PropertyMatchResult {
  kind: 'property';
  tier: 'exact' | 'near';
  property: PropertyRecord;
  project: ProjectRecord | null;
  effectivePrice: number | null;
  primaryAreaLabel: string | null;
  primaryAreaSqFt: number | null;
  matchedCriteria: string[];
  nearCriteria: string[];
  missedCriteria: string[];
  neutralCriteria: string[];
  priceDeltaPct: number | null;
}

export interface ProjectMatchResult {
  kind: 'project';
  tier: 'exact' | 'near';
  project: ProjectRecord;
  priceMin: number | null;
  priceMax: number | null;
  areaSummary: string | null;
  availableUnitCount: number;
  matchingAvailableUnitCount: number;
  matchedCriteria: string[];
  nearCriteria: string[];
  missedCriteria: string[];
  neutralCriteria: string[];
  priceDeltaPct: number | null;
}

export interface LeadMatchmakingResponse {
  leadId: string;
  options: MatchmakingFilterOptions;
  propertyMatches: PropertyMatchResult[];
  projectMatches: ProjectMatchResult[];
  projectSkipReason: string | null;
  evaluatedPropertyCount: number;
  evaluatedProjectCount: number;
}

// ==================== NORMALIZATION HELPERS ====================

const LOCALITY_SYNONYMS: Record<string, string> = {
  prahladnagar: 'prahladnagar',
  'prahlad nagar': 'prahladnagar',
  'sindhu bhavan road': 'sindhubhavan road',
  'sindhubhavan road': 'sindhubhavan road',
  'sindhu bhavan': 'sindhubhavan road',
  sbr: 'sindhubhavan road',
  'vaishnodevi circle': 'vaishnodevi',
  'vaishno devi': 'vaishnodevi',
  vaishnodevi: 'vaishnodevi',
  'vaishno devi circle': 'vaishnodevi',
  'sg highway': 'sg highway',
  's g highway': 'sg highway',
  'sg road': 'sg highway',
  's g road': 'sg highway',
  'gift city': 'gift city',
  'drive in road': 'drive in road',
  'drive-in road': 'drive in road',
  'sp ring road': 'sp ring road',
  's p ring road': 'sp ring road',
};

export function normalizeLocality(raw: string | null | undefined): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (cleaned in LOCALITY_SYNONYMS) return LOCALITY_SYNONYMS[cleaned];
  const compact = cleaned.replace(/[\s-]+/g, '');
  if (compact in LOCALITY_SYNONYMS) return LOCALITY_SYNONYMS[compact];
  return cleaned;
}

function localityMatchesList(candidate: string, targets: string[]): boolean {
  if (targets.length === 0) return true;
  const candNorm = normalizeLocality(candidate);
  const candCompact = candNorm.replace(/[\s-]+/g, '');
  return targets.some((t) => {
    const tNorm = normalizeLocality(t);
    const tCompact = tNorm.replace(/[\s-]+/g, '');
    return candNorm === tNorm || candCompact === tCompact;
  });
}

function leadAreaToSqFt(value: number, unit: string | null | undefined): number {
  const u = String(unit || '').trim();
  if (u === 'Sq. Yard' || u === 'Sq. Yards (Vaar)') return value * 9;
  if (u === 'Sq. Meter' || u === 'Sq. Mtr.') return value * 10.7639104;
  return value;
}

function rateToPerSqFt(rate: number, rateUom: InventoryRateUom | string | null | undefined): number {
  if (rateUom === 'Per Sq. Yard') return rate / 9;
  if (rateUom === 'Per Sq. Meter') return rate / 10.7639104;
  return rate;
}

function formatCompactInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2).replace(/\.?0+$/, '')} L`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatSqFtArea(sqFt: number): string {
  return `${Math.round(sqFt).toLocaleString('en-IN')} Sq. Ft.`;
}

function parseBhkNumber(val: string | null | undefined): number | null {
  if (!val) return null;
  const match = /(\d+(?:\.\d+)?)/.exec(val);
  return match ? Number(match[1]) : null;
}

function getLeadSubtypeAreaMode(subtype: string | null | undefined): 'standard' | 'plot_only' | 'plot_and_construction' {
  const norm = String(subtype || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
  if (['bungalow', 'bunglow', 'tenament', 'tenement', 'rowhouse', 'row house', 'weekend home', 'weekend homes', 'bungalows'].includes(norm)) {
    return 'plot_and_construction';
  }
  if (norm === 'residential plot' || norm === 'plot') {
    return 'plot_only';
  }
  return 'standard';
}

interface SubtypeMapping {
  targets: string[];
  primary: string | null;
  isPenthouseReq: boolean;
  isPlotOnlyReq: boolean;
  allowMixedUseShowrooms: boolean;
}

export function mapLeadSubtypeToInventorySubtypes(leadType: string, leadSubtype: string): SubtypeMapping {
  const t = String(leadType || '').trim().toLowerCase();
  const s = String(leadSubtype || '').trim().toLowerCase();

  if (t === 'commercial') {
    if (s === 'office' || s === 'offices') {
      return {
        targets: ['Offices', 'Corporate Houses'],
        primary: 'Offices',
        isPenthouseReq: false,
        isPlotOnlyReq: false,
        allowMixedUseShowrooms: false,
      };
    }
    if (s === 'showroom' || s === 'showrooms') {
      return {
        targets: ['Showrooms'],
        primary: 'Showrooms',
        isPenthouseReq: false,
        isPlotOnlyReq: false,
        allowMixedUseShowrooms: true,
      };
    }
    if (s === 'corporate house' || s === 'corporate houses') {
      return {
        targets: ['Corporate Houses'],
        primary: 'Corporate Houses',
        isPenthouseReq: false,
        isPlotOnlyReq: false,
        allowMixedUseShowrooms: false,
      };
    }
    return {
      targets: ['Corporate Houses', 'Offices', 'Showrooms'],
      primary: null,
      isPenthouseReq: false,
      isPlotOnlyReq: false,
      allowMixedUseShowrooms: false,
    };
  }

  // Residential
  if (s === 'penthouse') {
    return {
      targets: ['Apartments'],
      primary: 'Apartments',
      isPenthouseReq: true,
      isPlotOnlyReq: false,
      allowMixedUseShowrooms: false,
    };
  }
  if (s === 'apartment' || s === 'apartments') {
    return {
      targets: ['Apartments'],
      primary: 'Apartments',
      isPenthouseReq: false,
      isPlotOnlyReq: false,
      allowMixedUseShowrooms: false,
    };
  }
  if (s === 'residential plot' || s === 'plot') {
    return {
      targets: ['Bungalows'],
      primary: 'Bungalows',
      isPenthouseReq: false,
      isPlotOnlyReq: true,
      allowMixedUseShowrooms: false,
    };
  }
  if (['bungalow', 'bungalows', 'tenament', 'tenement', 'rowhouse', 'row house'].includes(s)) {
    return {
      targets: ['Bungalows'],
      primary: 'Bungalows',
      isPenthouseReq: false,
      isPlotOnlyReq: false,
      allowMixedUseShowrooms: false,
    };
  }
  if (s === 'weekend home' || s === 'weekend homes') {
    return {
      targets: ['Weekend Homes'],
      primary: 'Weekend Homes',
      isPenthouseReq: false,
      isPlotOnlyReq: false,
      allowMixedUseShowrooms: false,
    };
  }

  return {
    targets: ['Apartments', 'Bungalows', 'Weekend Homes'],
    primary: null,
    isPenthouseReq: false,
    isPlotOnlyReq: false,
    allowMixedUseShowrooms: false,
  };
}

function normalizeFurnishing(raw: string | null | undefined): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('unfurnish')) return 'unfurnished';
  if (s.includes('semi')) return 'semi-furnished';
  if (s.includes('fully') || s === 'furnished') return 'fully furnished';
  return s;
}

function evaluateRangeOverlap(
  itemMin: number,
  itemMax: number,
  reqMin: number | null,
  reqMax: number | null,
  toleranceFraction: number
): { status: 'exact' | 'near' | 'outside'; pctDelta: number | null; detail: string } {
  const lo = Math.min(itemMin, itemMax);
  const hi = Math.max(itemMin, itemMax);
  const effectiveReqMin = reqMin !== null && reqMin > 0 ? reqMin : null;
  const effectiveReqMax = reqMax !== null && reqMax > 0 ? reqMax : null;

  if (effectiveReqMin === null && effectiveReqMax === null) {
    return { status: 'exact', pctDelta: null, detail: '' };
  }

  // Exact overlap check
  const fitsUpper = effectiveReqMax === null || lo <= effectiveReqMax;
  const fitsLower = effectiveReqMin === null || hi >= effectiveReqMin;
  if (fitsUpper && fitsLower) {
    return { status: 'exact', pctDelta: 0, detail: '' };
  }

  // Compute percentage gap from nearest boundary
  let pctDelta = 0;
  let detail = '';
  if (effectiveReqMax !== null && lo > effectiveReqMax) {
    pctDelta = ((lo - effectiveReqMax) / effectiveReqMax) * 100;
    detail = `${Math.round(pctDelta)}% above max`;
  } else if (effectiveReqMin !== null && hi < effectiveReqMin) {
    pctDelta = ((effectiveReqMin - hi) / effectiveReqMin) * 100;
    detail = `${Math.round(pctDelta)}% below min`;
  }

  if (toleranceFraction > 0 && pctDelta <= toleranceFraction * 100 + 0.001) {
    return { status: 'near', pctDelta, detail };
  }

  return { status: 'outside', pctDelta, detail };
}

function evaluateFloorMatch(
  preferredFloor: string,
  candidateFloor: string | null | undefined
): 'match' | 'mismatch' | 'unknown' {
  const pref = preferredFloor.trim().toLowerCase();
  if (!pref) return 'unknown';
  if (!candidateFloor) return 'unknown';
  const cand = candidateFloor.trim().toLowerCase();
  if (cand === pref) return 'match';

  const prefNum = parseFloorNumber(preferredFloor);
  const candNum = parseFloorNumber(candidateFloor);
  if (prefNum !== null && candNum !== null) {
    return prefNum === candNum ? 'match' : 'mismatch';
  }
  if (candNum !== null) {
    if (pref.includes('ground') && candNum === 0) return 'match';
    if (pref.includes('lower') && candNum >= 0 && candNum <= 3) return 'match';
    if (pref.includes('mid') && candNum >= 4 && candNum <= 10) return 'match';
    if ((pref.includes('high') || pref.includes('top')) && candNum >= 11) return 'match';
    return 'mismatch';
  }
  return cand.includes(pref) || pref.includes(cand) ? 'match' : 'mismatch';
}

function evaluatePossessionMatch(
  leadPossession: string,
  project: ProjectRecord | null
): 'match' | 'mismatch' | 'unknown' {
  const pref = leadPossession.trim().toLowerCase();
  if (!pref || !project) return 'unknown';
  const status = project.project_status;
  if (pref.includes('ready')) {
    return status === 'Ready to Move' ? 'match' : 'mismatch';
  }
  if (status === 'Ready to Move') {
    // A ready-to-move project satisfies near-term possession preferences too
    return 'match';
  }
  if (pref.includes('under construction') || pref.includes('pre launch') || pref.includes('2+')) {
    return status === 'Under Construction' || status === 'Pre Launch' ? 'match' : 'unknown';
  }
  if (project.possession_date) {
    const possMs = new Date(project.possession_date).getTime();
    if (!Number.isNaN(possMs)) {
      const monthsAway = (possMs - Date.now()) / (30.4375 * 86400000);
      if (pref.includes('6 month')) return monthsAway <= 6.5 ? 'match' : 'mismatch';
      if (pref.includes('1 year')) return monthsAway <= 12.5 ? 'match' : 'mismatch';
      if (pref.includes('2 year')) return monthsAway <= 24.5 ? 'match' : 'mismatch';
    }
  }
  return 'unknown';
}

function getPropertyPrimaryArea(
  property: PropertyRecord
): { sqFt: number; label: string } | null {
  if (property.super_built_up_area && property.super_built_up_area > 0) {
    const uom = property.super_built_up_area_uom || 'Sq. Ft.';
    return {
      sqFt: leadAreaToSqFt(property.super_built_up_area, uom),
      label: `${property.super_built_up_area.toLocaleString('en-IN')} ${uom} Super Built-Up`,
    };
  }
  if (property.built_up_area && property.built_up_area > 0) {
    const uom = property.built_up_area_uom || 'Sq. Ft.';
    return {
      sqFt: leadAreaToSqFt(property.built_up_area, uom),
      label: `${property.built_up_area.toLocaleString('en-IN')} ${uom} Built-Up`,
    };
  }
  if (property.carpet_area && property.carpet_area > 0) {
    const uom = property.carpet_area_uom || 'Sq. Ft.';
    return {
      sqFt: leadAreaToSqFt(property.carpet_area, uom),
      label: `${property.carpet_area.toLocaleString('en-IN')} ${uom} Carpet`,
    };
  }
  if (property.plot_area && property.plot_area > 0) {
    const uom = property.plot_area_uom || 'Sq. Yard';
    return {
      sqFt: leadAreaToSqFt(property.plot_area, uom),
      label: `${property.plot_area.toLocaleString('en-IN')} ${uom} Plot`,
    };
  }
  if (property.construction_area && property.construction_area > 0) {
    const uom = property.construction_area_uom || 'Sq. Ft.';
    return {
      sqFt: leadAreaToSqFt(property.construction_area, uom),
      label: `${property.construction_area.toLocaleString('en-IN')} ${uom} Construction`,
    };
  }
  if (property.configured_size_value && property.configured_size_value > 0) {
    const uom = property.configured_size_uom || 'Sq. Ft.';
    return {
      sqFt: leadAreaToSqFt(property.configured_size_value, uom),
      label: `${property.configured_size_value.toLocaleString('en-IN')} ${uom}`,
    };
  }
  return null;
}

// ==================== PROPERTY EVALUATION ====================

function evaluatePropertyForLead(
  lead: LeadRecord,
  property: PropertyRecord,
  projectMap: Map<string, ProjectRecord>,
  options: MatchmakingFilterOptions
): PropertyMatchResult | null {
  // 1. Availability gate
  if (property.availability_status === 'Sold' || property.availability_status === 'Rented') {
    return null;
  }
  if (property.availability_status === 'On Hold' && !options.includeOnHold) {
    return null;
  }

  // 2. Property Type gate (Residential vs Commercial)
  const leadTypeNorm = lead.property_type.trim().toLowerCase();
  if (leadTypeNorm && property.project_type.toLowerCase() !== leadTypeNorm) {
    return null;
  }

  // 3. Transaction Type gate (Sale vs Rent)
  const leadTxNorm = lead.transaction_type.trim().toLowerCase();
  const isLeadRent = leadTxNorm === 'rent';
  const isPropRent = property.transaction_type === 'Rent';
  if (leadTxNorm && isLeadRent !== isPropRent) {
    return null;
  }

  // 4. Subtype gate
  const subMap = mapLeadSubtypeToInventorySubtypes(lead.property_type, lead.property_subtype);
  if (lead.property_subtype.trim() && !subMap.targets.includes(property.property_subtype)) {
    return null;
  }

  const matchedCriteria: string[] = [];
  const nearCriteria: string[] = [];
  const missedCriteria: string[] = [];
  const neutralCriteria: string[] = [];
  let hasNonExact = false;

  const project = projectMap.get(property.project_id) || null;

  matchedCriteria.push(`${property.transaction_type} · ${property.property_subtype}`);
  if (property.availability_status === 'On Hold') {
    nearCriteria.push('Unit status is On Hold');
    hasNonExact = true;
  }

  // Secondary subtype match check (e.g., Office vs Corporate House)
  if (subMap.primary && property.property_subtype !== subMap.primary) {
    nearCriteria.push(`Subtype: ${property.property_subtype} (requested ${lead.property_subtype})`);
    hasNonExact = true;
  }

  // Penthouse check
  if (subMap.isPenthouseReq) {
    const unitText = `${property.bhk_config || ''} ${property.configured_size_label || ''} ${property.description || ''}`.toLowerCase();
    const projectHasPenthouse = Boolean(
      project?.apartment_configs.some((c) => c.unit_type === 'Penthouse')
    );
    if (unitText.includes('penthouse')) {
      matchedCriteria.push('Penthouse unit');
    } else if (projectHasPenthouse) {
      neutralCriteria.push('Project offers Penthouse (verify unit)');
      hasNonExact = true;
    } else {
      missedCriteria.push('Not marked as Penthouse');
      hasNonExact = true;
    }
  }

  // Plot-only check for Residential Plot
  if (subMap.isPlotOnlyReq) {
    if (property.plot_area && (!property.construction_area || property.construction_area === 0)) {
      matchedCriteria.push('Open Residential Plot');
    } else if (property.construction_area && property.construction_area > 0) {
      nearCriteria.push(`Includes construction (${property.construction_area} ${property.construction_area_uom || 'Sq. Ft.'})`);
      hasNonExact = true;
    }
  }

  // 5. Locality check
  if (lead.localities.length > 0) {
    if (localityMatchesList(property.locality, lead.localities)) {
      matchedCriteria.push(`Locality: ${property.locality}`);
    } else {
      if (options.strictLocality) return null;
      missedCriteria.push(`Other locality: ${property.locality}`);
      hasNonExact = true;
    }
  }

  // 6. Budget check (using uniform Super Built-Up / Carpet + Other Charges grandTotal)
  const tolFraction = options.tolerancePct / 100;
  const pricing = computePropertyPricingBreakdown(property);
  const effectivePrice = pricing.grandTotal;
  let priceDeltaPct: number | null = null;

  if (lead.budget_from !== null || lead.budget_to !== null) {
    if (effectivePrice === null) {
      neutralCriteria.push('Unit price not entered');
      hasNonExact = true;
    } else {
      const budgetRes = evaluateRangeOverlap(
        effectivePrice,
        effectivePrice,
        lead.budget_from,
        lead.budget_to,
        tolFraction
      );
      priceDeltaPct = budgetRes.pctDelta;
      if (budgetRes.status === 'exact') {
        matchedCriteria.push(`Budget: ${formatCompactInr(effectivePrice)}`);
      } else if (budgetRes.status === 'near') {
        nearCriteria.push(`Price ${budgetRes.detail} (${formatCompactInr(effectivePrice)})`);
        hasNonExact = true;
      } else {
        return null;
      }
    }
  }

  // 7. Area check
  const areaMode = getLeadSubtypeAreaMode(lead.property_subtype);
  const primaryArea = getPropertyPrimaryArea(property);

  if (areaMode === 'plot_and_construction') {
    const reqPlotMin = lead.min_plot_area !== null ? leadAreaToSqFt(lead.min_plot_area, lead.area_unit) : null;
    const reqPlotMax = lead.max_plot_area !== null ? leadAreaToSqFt(lead.max_plot_area, lead.area_unit) : null;
    if (reqPlotMin !== null || reqPlotMax !== null) {
      if (property.plot_area && property.plot_area > 0) {
        const propPlotSq = leadAreaToSqFt(property.plot_area, property.plot_area_uom || 'Sq. Yard');
        const res = evaluateRangeOverlap(propPlotSq, propPlotSq, reqPlotMin, reqPlotMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push(`Plot: ${property.plot_area} ${property.plot_area_uom || 'Sq. Yard'}`);
        } else if (res.status === 'near') {
          nearCriteria.push(`Plot ${res.detail} (${property.plot_area} ${property.plot_area_uom || 'Sq. Yard'})`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Plot area not entered');
        hasNonExact = true;
      }
    }

    const reqConstMin =
      lead.min_construction_area !== null ? leadAreaToSqFt(lead.min_construction_area, lead.area_unit) : null;
    const reqConstMax =
      lead.max_construction_area !== null ? leadAreaToSqFt(lead.max_construction_area, lead.area_unit) : null;
    if (reqConstMin !== null || reqConstMax !== null) {
      if (property.construction_area && property.construction_area > 0) {
        const propConstSq = leadAreaToSqFt(property.construction_area, property.construction_area_uom || 'Sq. Ft.');
        const res = evaluateRangeOverlap(propConstSq, propConstSq, reqConstMin, reqConstMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push(`Construction: ${property.construction_area} ${property.construction_area_uom || 'Sq. Ft.'}`);
        } else if (res.status === 'near') {
          nearCriteria.push(`Construction ${res.detail}`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Construction area not entered');
        hasNonExact = true;
      }
    }
  } else if (areaMode === 'plot_only') {
    const rawMin = lead.min_plot_area ?? lead.min_area;
    const rawMax = lead.max_plot_area ?? lead.max_area;
    const reqMin = rawMin !== null ? leadAreaToSqFt(rawMin, lead.area_unit) : null;
    const reqMax = rawMax !== null ? leadAreaToSqFt(rawMax, lead.area_unit) : null;
    if (reqMin !== null || reqMax !== null) {
      const propPlotRaw = property.plot_area && property.plot_area > 0 ? property.plot_area : null;
      if (propPlotRaw !== null) {
        const propSq = leadAreaToSqFt(propPlotRaw, property.plot_area_uom || 'Sq. Yard');
        const res = evaluateRangeOverlap(propSq, propSq, reqMin, reqMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push(`Plot: ${propPlotRaw} ${property.plot_area_uom || 'Sq. Yard'}`);
        } else if (res.status === 'near') {
          nearCriteria.push(`Plot ${res.detail} (${propPlotRaw} ${property.plot_area_uom || 'Sq. Yard'})`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Plot area not entered');
        hasNonExact = true;
      }
    }
  } else {
    // Standard area mode
    const reqMin = lead.min_area !== null ? leadAreaToSqFt(lead.min_area, lead.area_unit) : null;
    const reqMax = lead.max_area !== null ? leadAreaToSqFt(lead.max_area, lead.area_unit) : null;
    if (reqMin !== null || reqMax !== null) {
      if (primaryArea) {
        const res = evaluateRangeOverlap(primaryArea.sqFt, primaryArea.sqFt, reqMin, reqMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push(`Area: ${primaryArea.label}`);
        } else if (res.status === 'near') {
          nearCriteria.push(`Area ${res.detail} (${primaryArea.label})`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Area not entered');
        hasNonExact = true;
      }
    }
  }

  // 8. BHK check (Residential)
  if (lead.property_type === 'Residential' && lead.bhk_config?.trim()) {
    const reqBhk = lead.bhk_config.trim();
    const propBhk = property.bhk_config?.trim() || '';
    if (!propBhk) {
      neutralCriteria.push('BHK not specified on unit');
      hasNonExact = true;
    } else if (propBhk.toLowerCase() === reqBhk.toLowerCase()) {
      matchedCriteria.push(`Config: ${propBhk}`);
    } else {
      const reqNum = parseBhkNumber(reqBhk);
      const propNum = parseBhkNumber(propBhk);
      if (reqNum !== null && propNum !== null && reqNum === propNum) {
        matchedCriteria.push(`Config: ${propBhk}`);
      } else if (
        options.tolerancePct > 0 &&
        reqNum !== null &&
        propNum !== null &&
        Math.abs(propNum - reqNum) <= 1
      ) {
        nearCriteria.push(`${propBhk} (requested ${reqBhk})`);
        hasNonExact = true;
      } else {
        return null;
      }
    }
  }

  // 9. Commercial Workstations & Cabins
  if (lead.property_type === 'Commercial') {
    if (lead.required_workstations !== null && lead.required_workstations > 0) {
      if (property.workstations !== null) {
        if (property.workstations >= lead.required_workstations) {
          matchedCriteria.push(`${property.workstations} Workstations`);
        } else if (property.workstations >= Math.floor(lead.required_workstations * 0.8)) {
          nearCriteria.push(`${property.workstations} WS (req ${lead.required_workstations})`);
          hasNonExact = true;
        } else {
          missedCriteria.push(`Only ${property.workstations} WS (req ${lead.required_workstations})`);
          hasNonExact = true;
        }
      } else {
        neutralCriteria.push('Workstations count not set');
      }
    }
    if (lead.required_cabins !== null && lead.required_cabins > 0) {
      const totalCabins = (property.director_cabins ?? 0) + (property.small_cabins ?? 0);
      if (property.director_cabins !== null || property.small_cabins !== null) {
        if (totalCabins >= lead.required_cabins) {
          matchedCriteria.push(`${totalCabins} Cabins`);
        } else {
          missedCriteria.push(`${totalCabins} Cabins (req ${lead.required_cabins})`);
          hasNonExact = true;
        }
      } else {
        neutralCriteria.push('Cabins count not set');
      }
    }
  }

  // 10. Furnishing (soft criterion)
  if (lead.furnishing_type?.trim()) {
    const reqFurn = normalizeFurnishing(lead.furnishing_type);
    const propFurn = normalizeFurnishing(property.furnishing_status);
    if (!propFurn) {
      neutralCriteria.push('Furnishing not specified');
    } else if (propFurn === reqFurn) {
      matchedCriteria.push(`${property.furnishing_status}`);
    } else {
      missedCriteria.push(`${property.furnishing_status} (req ${lead.furnishing_type})`);
      hasNonExact = true;
    }
  }

  // 11. Preferred Floor (soft criterion)
  if (lead.preferred_floor?.trim()) {
    const flMatch = evaluateFloorMatch(lead.preferred_floor, property.floor);
    if (flMatch === 'match') {
      matchedCriteria.push(`Floor: ${property.floor}`);
    } else if (flMatch === 'mismatch') {
      missedCriteria.push(`Floor: ${property.floor} (pref ${lead.preferred_floor})`);
      hasNonExact = true;
    } else {
      neutralCriteria.push('Floor not specified');
    }
  }

  // 12. Possession Preference via linked Project (soft criterion)
  if (lead.possession_pref?.trim()) {
    const posMatch = evaluatePossessionMatch(lead.possession_pref, project);
    if (posMatch === 'match' && project) {
      matchedCriteria.push(`Possession: ${project.project_status}`);
    } else if (posMatch === 'mismatch' && project) {
      missedCriteria.push(`Project status: ${project.project_status}`);
      hasNonExact = true;
    }
  }

  const tier: 'exact' | 'near' = !hasNonExact && missedCriteria.length === 0 && nearCriteria.length === 0 ? 'exact' : 'near';
  if (tier === 'near' && !options.includeNearMatches) return null;

  return {
    kind: 'property',
    tier,
    property,
    project,
    effectivePrice,
    primaryAreaLabel: primaryArea?.label || null,
    primaryAreaSqFt: primaryArea?.sqFt ?? null,
    matchedCriteria,
    nearCriteria,
    missedCriteria,
    neutralCriteria,
    priceDeltaPct,
  };
}

// ==================== PROJECT EVALUATION ====================

function collectProjectAreasForLead(
  project: ProjectRecord,
  lead: LeadRecord,
  subMap: SubtypeMapping,
  linkedProps: PropertyRecord[]
): Array<{ minSqFt: number; maxSqFt: number; label: string }> {
  const ranges: Array<{ minSqFt: number; maxSqFt: number; label: string }> = [];
  const areaMode = getLeadSubtypeAreaMode(lead.property_subtype);

  if (project.project_type === 'Residential' && subMap.targets.includes('Apartments') && project.property_subtype === 'Apartments') {
    const reqBhk = lead.bhk_config?.trim().toLowerCase() || '';
    const reqBhkNum = parseBhkNumber(lead.bhk_config);
    const matchingAptRows = project.apartment_configs.filter((c) => {
      if (subMap.isPenthouseReq && c.unit_type !== 'Penthouse') return false;
      if (!reqBhk) return true;
      if (c.bhk.trim().toLowerCase() === reqBhk) return true;
      const cNum = parseBhkNumber(c.bhk);
      return reqBhkNum !== null && cNum !== null && reqBhkNum === cNum;
    });
    const rowsToUse = matchingAptRows.length > 0 ? matchingAptRows : project.apartment_configs;
    for (const c of rowsToUse) {
      if (c.size > 0) {
        const sq = leadAreaToSqFt(c.size, c.uom);
        ranges.push({
          minSqFt: sq,
          maxSqFt: sq,
          label: `${c.size.toLocaleString('en-IN')} ${c.uom} (${c.size_type || 'Super Built-Up'})`,
        });
      }
    }
  }

  if (subMap.targets.includes('Showrooms') && project.showroom_configs.length > 0) {
    for (const sc of project.showroom_configs) {
      if (sc.size > 0) {
        const sq = leadAreaToSqFt(sc.size, sc.uom);
        ranges.push({
          minSqFt: sq,
          maxSqFt: sq,
          label: `${sc.size.toLocaleString('en-IN')} ${sc.uom} Showroom`,
        });
      }
    }
  }

  if (project.project_type === 'Commercial') {
    const matchingComm = project.commercial_configs.filter((cc) => subMap.targets.includes(cc.subtype));
    const commRows = matchingComm.length > 0 ? matchingComm : project.commercial_configs;
    for (const cc of commRows) {
      const lo = cc.min_size && cc.min_size > 0 ? cc.min_size : cc.max_size;
      const hi = cc.max_size && cc.max_size > 0 ? cc.max_size : lo;
      if (lo && hi && lo > 0) {
        const loSq = leadAreaToSqFt(lo, cc.uom);
        const hiSq = leadAreaToSqFt(hi, cc.uom);
        ranges.push({
          minSqFt: Math.min(loSq, hiSq),
          maxSqFt: Math.max(loSq, hiSq),
          label: `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${cc.uom} (${cc.size_type || 'Super Built-Up'})`,
        });
      }
    }
    const matchingPricing = project.commercial_pricing.filter((cp) => subMap.targets.includes(cp.subtype));
    for (const cp of matchingPricing) {
      const lo = cp.min_size && cp.min_size > 0 ? cp.min_size : cp.max_size;
      const hi = cp.max_size && cp.max_size > 0 ? cp.max_size : lo;
      if (lo && hi && lo > 0) {
        const loSq = leadAreaToSqFt(lo, cp.uom);
        const hiSq = leadAreaToSqFt(hi, cp.uom);
        ranges.push({
          minSqFt: Math.min(loSq, hiSq),
          maxSqFt: Math.max(loSq, hiSq),
          label: `${lo.toLocaleString('en-IN')}–${hi.toLocaleString('en-IN')} ${cp.uom}`,
        });
      }
    }
  }

  if (areaMode === 'plot_only' || areaMode === 'plot_and_construction') {
    if ((project.min_plot_area && project.min_plot_area > 0) || (project.max_plot_area && project.max_plot_area > 0)) {
      const lo = project.min_plot_area && project.min_plot_area > 0 ? project.min_plot_area : (project.max_plot_area as number);
      const hi = project.max_plot_area && project.max_plot_area > 0 ? project.max_plot_area : lo;
      const uom = project.plot_area_uom || 'Sq. Yard';
      ranges.push({
        minSqFt: leadAreaToSqFt(lo, uom),
        maxSqFt: leadAreaToSqFt(hi, uom),
        label: `Plot ${lo}–${hi} ${uom}`,
      });
    }
  }

  // Fallback to linked available units if project master rows are empty
  if (ranges.length === 0) {
    for (const pr of linkedProps) {
      if (pr.availability_status !== 'Available') continue;
      const pa = getPropertyPrimaryArea(pr);
      if (pa) {
        ranges.push({ minSqFt: pa.sqFt, maxSqFt: pa.sqFt, label: pa.label });
      }
    }
  }

  return ranges;
}

function collectProjectPricesForLead(
  project: ProjectRecord,
  lead: LeadRecord,
  subMap: SubtypeMapping,
  linkedProps: PropertyRecord[]
): Array<[number, number]> {
  const prices: Array<[number, number]> = [];
  const reqBhk = lead.bhk_config?.trim().toLowerCase() || '';
  const reqBhkNum = parseBhkNumber(lead.bhk_config);

  const aptSqFtByConfigId = new Map<string, number>();
  const aptSqFtList: number[] = [];
  for (const c of project.apartment_configs) {
    if (c.size > 0) {
      const sq = leadAreaToSqFt(c.size, c.uom);
      aptSqFtByConfigId.set(c.id, sq);
      if (!reqBhk || c.bhk.trim().toLowerCase() === reqBhk || (reqBhkNum !== null && parseBhkNumber(c.bhk) === reqBhkNum)) {
        aptSqFtList.push(sq);
      }
    }
  }

  if (project.project_type === 'Residential') {
    const matchingResPricing = project.residential_pricing.filter((rp) => {
      if (!reqBhk) return true;
      if (rp.bhk && rp.bhk.trim().toLowerCase() === reqBhk) return true;
      const rNum = parseBhkNumber(rp.bhk);
      return reqBhkNum !== null && rNum !== null && reqBhkNum === rNum;
    });
    const rows = matchingResPricing.length > 0 ? matchingResPricing : project.residential_pricing;

    for (const rp of rows) {
      if (rp.pricing_method === 'unit_wise' && rp.total_price && rp.total_price > 0) {
        prices.push([rp.total_price, rp.total_price]);
      } else if (rp.pricing_method === 'rate_based') {
        const rates = [rp.regular_rate, rp.dp_rate, rp.semi_dp_rate].filter(
          (v): v is number => typeof v === 'number' && v > 0
        );
        if (rates.length > 0) {
          const minRate = Math.min(...rates.map((r) => rateToPerSqFt(r, rp.rate_uom)));
          const maxRate = Math.max(...rates.map((r) => rateToPerSqFt(r, rp.rate_uom)));
          if (rp.configured_size && rp.configured_size > 0) {
            const sq = leadAreaToSqFt(rp.configured_size, rp.size_uom || 'Sq. Ft.');
            prices.push([minRate * sq, maxRate * sq]);
          } else if (rp.config_id && aptSqFtByConfigId.has(rp.config_id)) {
            const sq = aptSqFtByConfigId.get(rp.config_id) as number;
            prices.push([minRate * sq, maxRate * sq]);
          } else if (aptSqFtList.length > 0) {
            const loSq = Math.min(...aptSqFtList);
            const hiSq = Math.max(...aptSqFtList);
            prices.push([minRate * loSq, maxRate * hiSq]);
          }
        }
      }
    }
  }

  if (project.project_type === 'Commercial') {
    const matchingCommPricing = project.commercial_pricing.filter((cp) => subMap.targets.includes(cp.subtype));
    const rows = matchingCommPricing.length > 0 ? matchingCommPricing : project.commercial_pricing;
    for (const cp of rows) {
      if (cp.rate && cp.rate > 0) {
        const rateSq = rateToPerSqFt(cp.rate, cp.rate_uom);
        const cfg =
          project.commercial_configs.find(
            (cc) => cc.subtype === cp.subtype && ((cc.min_size && cc.min_size > 0) || (cc.max_size && cc.max_size > 0))
          ) ||
          project.commercial_configs.find((cc) => (cc.min_size && cc.min_size > 0) || (cc.max_size && cc.max_size > 0));
        const loRaw = cp.min_size && cp.min_size > 0 ? cp.min_size : cfg?.min_size || project.commercial_min_size;
        const hiRaw = cp.max_size && cp.max_size > 0 ? cp.max_size : cfg?.max_size || project.commercial_max_size || loRaw;
        const uom = cp.uom || cfg?.uom || project.commercial_size_uom || 'Sq. Ft.';
        if (loRaw && loRaw > 0) {
          const loSq = leadAreaToSqFt(loRaw, uom);
          const hiSq = leadAreaToSqFt(hiRaw && hiRaw > 0 ? hiRaw : loRaw, uom);
          prices.push([rateSq * Math.min(loSq, hiSq), rateSq * Math.max(loSq, hiSq)]);
        }
      }
    }
  }

  for (const pr of linkedProps) {
    if (pr.transaction_type !== 'Sale') continue;
    if (pr.availability_status === 'Sold' || pr.availability_status === 'Rented') continue;
    if (lead.property_subtype.trim() && !subMap.targets.includes(pr.property_subtype)) continue;
    const eff = computePropertyPricingBreakdown(pr).grandTotal;
    if (eff !== null) {
      prices.push([eff, eff]);
    }
  }

  return prices;
}

function evaluateProjectForLead(
  lead: LeadRecord,
  project: ProjectRecord,
  linkedProps: PropertyRecord[],
  options: MatchmakingFilterOptions
): ProjectMatchResult | null {
  const leadTypeNorm = lead.property_type.trim().toLowerCase();
  const subMap = mapLeadSubtypeToInventorySubtypes(lead.property_type, lead.property_subtype);

  // 1. Property Type & Subtype check (including mixed-use Apartments with Showrooms)
  const isMixedShowroomMatch =
    leadTypeNorm === 'commercial' &&
    subMap.allowMixedUseShowrooms &&
    project.project_type === 'Residential' &&
    project.apartment_category === 'Apartments with Showrooms' &&
    project.showroom_configs.length > 0;

  if (!isMixedShowroomMatch) {
    if (leadTypeNorm && project.project_type.toLowerCase() !== leadTypeNorm) {
      return null;
    }
    const projectSubs =
      project.project_type === 'Commercial'
        ? parseCommercialSubtypes(project.property_subtype)
        : [project.property_subtype];
    if (lead.property_subtype.trim() && !projectSubs.some((ps) => subMap.targets.includes(ps))) {
      return null;
    }
  }

  const matchedCriteria: string[] = [];
  const nearCriteria: string[] = [];
  const missedCriteria: string[] = [];
  const neutralCriteria: string[] = [];
  let hasNonExact = false;

  matchedCriteria.push(
    isMixedShowroomMatch ? 'Mixed-Use Showrooms' : `${project.project_type} · ${project.property_subtype}`
  );

  // Penthouse check on Apartment projects
  if (subMap.isPenthouseReq) {
    const hasPenthouseCfg = project.apartment_configs.some((c) => c.unit_type === 'Penthouse');
    if (hasPenthouseCfg) {
      matchedCriteria.push('Has Penthouse configs');
    } else {
      missedCriteria.push('No Penthouse config listed');
      hasNonExact = true;
    }
  }

  // Residential Plot vs Bungalow construction_compulsory check
  if (subMap.isPlotOnlyReq) {
    if (project.construction_compulsory === false) {
      matchedCriteria.push('Plot-only allowed');
    } else if (project.construction_compulsory === true) {
      nearCriteria.push('Construction compulsory in project');
      hasNonExact = true;
    }
  }

  // 2. Locality check
  if (lead.localities.length > 0) {
    if (localityMatchesList(project.locality, lead.localities)) {
      matchedCriteria.push(`Locality: ${project.locality}`);
    } else {
      if (options.strictLocality) return null;
      missedCriteria.push(`Other locality: ${project.locality}`);
      hasNonExact = true;
    }
  }

  // 3. BHK check (Residential Apartments)
  if (project.project_type === 'Residential' && lead.bhk_config?.trim()) {
    const reqBhk = lead.bhk_config.trim();
    const reqLower = reqBhk.toLowerCase();
    const reqNum = parseBhkNumber(reqBhk);

    const exactBhk =
      project.apartment_configs.some(
        (c) =>
          c.bhk.trim().toLowerCase() === reqLower ||
          (reqNum !== null && parseBhkNumber(c.bhk) === reqNum)
      ) ||
      project.residential_pricing.some(
        (rp) =>
          (rp.bhk && rp.bhk.trim().toLowerCase() === reqLower) ||
          (reqNum !== null && parseBhkNumber(rp.bhk) === reqNum)
      ) ||
      (() => {
        if (!project.bhk_range_min && !project.bhk_range_max) return false;
        const lo = parseBhkNumber(project.bhk_range_min);
        const hi = parseBhkNumber(project.bhk_range_max);
        if (reqNum !== null && (lo !== null || hi !== null)) {
          const minN = Math.min(lo ?? reqNum, hi ?? reqNum);
          const maxN = Math.max(lo ?? reqNum, hi ?? reqNum);
          return reqNum >= minN && reqNum <= maxN;
        }
        return false;
      })() ||
      linkedProps.some(
        (pr) =>
          pr.bhk_config &&
          (pr.bhk_config.trim().toLowerCase() === reqLower ||
            (reqNum !== null && parseBhkNumber(pr.bhk_config) === reqNum))
      );

    const hasAnyBhkInfo =
      project.apartment_configs.length > 0 ||
      project.residential_pricing.length > 0 ||
      Boolean(project.bhk_range_min || project.bhk_range_max);

    if (exactBhk) {
      matchedCriteria.push(`Has ${reqBhk}`);
    } else if (!hasAnyBhkInfo) {
      neutralCriteria.push('BHK configs not entered');
      hasNonExact = true;
    } else {
      return null;
    }
  }

  // 4. Area check
  const tolFraction = options.tolerancePct / 100;
  const areaMode = getLeadSubtypeAreaMode(lead.property_subtype);
  const projectAreas = collectProjectAreasForLead(project, lead, subMap, linkedProps);
  let areaSummary: string | null =
    projectAreas.length > 0 ? projectAreas[0].label : null;
  if (projectAreas.length > 1) {
    const minSq = Math.min(...projectAreas.map((a) => a.minSqFt));
    const maxSq = Math.max(...projectAreas.map((a) => a.maxSqFt));
    areaSummary = `${formatSqFtArea(minSq)} – ${formatSqFtArea(maxSq)}`;
  }

  if (areaMode === 'plot_and_construction') {
    const reqPlotMin = lead.min_plot_area !== null ? leadAreaToSqFt(lead.min_plot_area, lead.area_unit) : null;
    const reqPlotMax = lead.max_plot_area !== null ? leadAreaToSqFt(lead.max_plot_area, lead.area_unit) : null;
    if (reqPlotMin !== null || reqPlotMax !== null) {
      if ((project.min_plot_area && project.min_plot_area > 0) || (project.max_plot_area && project.max_plot_area > 0)) {
        const lo = leadAreaToSqFt(project.min_plot_area || (project.max_plot_area as number), project.plot_area_uom || 'Sq. Yard');
        const hi = leadAreaToSqFt(project.max_plot_area || (project.min_plot_area as number), project.plot_area_uom || 'Sq. Yard');
        const res = evaluateRangeOverlap(lo, hi, reqPlotMin, reqPlotMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push(`Plot: ${project.min_plot_area ?? lo}–${project.max_plot_area ?? hi} ${project.plot_area_uom || 'Sq. Yard'}`);
        } else if (res.status === 'near') {
          nearCriteria.push(`Plot range ${res.detail}`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Plot range not entered');
        hasNonExact = true;
      }
    }

    const reqConstMin =
      lead.min_construction_area !== null ? leadAreaToSqFt(lead.min_construction_area, lead.area_unit) : null;
    const reqConstMax =
      lead.max_construction_area !== null ? leadAreaToSqFt(lead.max_construction_area, lead.area_unit) : null;
    if (reqConstMin !== null || reqConstMax !== null) {
      if (
        (project.min_construction_area && project.min_construction_area > 0) ||
        (project.max_construction_area && project.max_construction_area > 0)
      ) {
        const lo = leadAreaToSqFt(
          project.min_construction_area || (project.max_construction_area as number),
          project.construction_area_uom || 'Sq. Ft.'
        );
        const hi = leadAreaToSqFt(
          project.max_construction_area || (project.min_construction_area as number),
          project.construction_area_uom || 'Sq. Ft.'
        );
        const res = evaluateRangeOverlap(lo, hi, reqConstMin, reqConstMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push('Construction area matches');
        } else if (res.status === 'near') {
          nearCriteria.push(`Construction range ${res.detail}`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Construction range not entered');
      }
    }
  } else if (areaMode === 'plot_only') {
    const rawMin = lead.min_plot_area ?? lead.min_area;
    const rawMax = lead.max_plot_area ?? lead.max_area;
    const reqMin = rawMin !== null ? leadAreaToSqFt(rawMin, lead.area_unit) : null;
    const reqMax = rawMax !== null ? leadAreaToSqFt(rawMax, lead.area_unit) : null;
    if (reqMin !== null || reqMax !== null) {
      if ((project.min_plot_area && project.min_plot_area > 0) || (project.max_plot_area && project.max_plot_area > 0)) {
        const lo = leadAreaToSqFt(project.min_plot_area || (project.max_plot_area as number), project.plot_area_uom || 'Sq. Yard');
        const hi = leadAreaToSqFt(project.max_plot_area || (project.min_plot_area as number), project.plot_area_uom || 'Sq. Yard');
        const res = evaluateRangeOverlap(lo, hi, reqMin, reqMax, tolFraction);
        if (res.status === 'exact') {
          matchedCriteria.push(`Plot range matches`);
        } else if (res.status === 'near') {
          nearCriteria.push(`Plot range ${res.detail}`);
          hasNonExact = true;
        } else {
          return null;
        }
      } else {
        neutralCriteria.push('Plot range not entered');
        hasNonExact = true;
      }
    }
  } else {
    const reqMin = lead.min_area !== null ? leadAreaToSqFt(lead.min_area, lead.area_unit) : null;
    const reqMax = lead.max_area !== null ? leadAreaToSqFt(lead.max_area, lead.area_unit) : null;
    if (reqMin !== null || reqMax !== null) {
      if (projectAreas.length === 0) {
        neutralCriteria.push('Config sizes not entered');
        hasNonExact = true;
      } else {
        const exactHit = projectAreas.find(
          (a) => evaluateRangeOverlap(a.minSqFt, a.maxSqFt, reqMin, reqMax, 0).status === 'exact'
        );
        if (exactHit) {
          matchedCriteria.push(`Size: ${exactHit.label}`);
        } else {
          const nearHits = projectAreas
            .map((a) => ({ a, res: evaluateRangeOverlap(a.minSqFt, a.maxSqFt, reqMin, reqMax, tolFraction) }))
            .filter((x) => x.res.status === 'near')
            .sort((x, y) => (x.res.pctDelta ?? 999) - (y.res.pctDelta ?? 999));
          if (nearHits.length > 0) {
            nearCriteria.push(`Size ${nearHits[0].res.detail} (${nearHits[0].a.label})`);
            hasNonExact = true;
          } else {
            return null;
          }
        }
      }
    }
  }

  // 5. Budget check
  const priceRanges = collectProjectPricesForLead(project, lead, subMap, linkedProps);
  const priceMin = priceRanges.length > 0 ? Math.min(...priceRanges.map((r) => r[0])) : null;
  const priceMax = priceRanges.length > 0 ? Math.max(...priceRanges.map((r) => r[1])) : null;
  let priceDeltaPct: number | null = null;

  if (lead.budget_from !== null || lead.budget_to !== null) {
    if (priceRanges.length === 0) {
      neutralCriteria.push('Project pricing not configured');
      hasNonExact = true;
    } else {
      const exactPrice = priceRanges.find(
        ([lo, hi]) => evaluateRangeOverlap(lo, hi, lead.budget_from, lead.budget_to, 0).status === 'exact'
      );
      if (exactPrice) {
        priceDeltaPct = 0;
        matchedCriteria.push(
          `Budget fits (${formatCompactInr(priceMin)}–${formatCompactInr(priceMax)})`
        );
      } else {
        const nearPrices = priceRanges
          .map(([lo, hi]) => ({
            lo,
            hi,
            res: evaluateRangeOverlap(lo, hi, lead.budget_from, lead.budget_to, tolFraction),
          }))
          .filter((x) => x.res.status === 'near')
          .sort((x, y) => (x.res.pctDelta ?? 999) - (y.res.pctDelta ?? 999));
        if (nearPrices.length > 0) {
          priceDeltaPct = nearPrices[0].res.pctDelta;
          nearCriteria.push(`Price ${nearPrices[0].res.detail}`);
          hasNonExact = true;
        } else {
          return null;
        }
      }
    }
  }

  // 6. Possession check
  if (lead.possession_pref?.trim()) {
    const posMatch = evaluatePossessionMatch(lead.possession_pref, project);
    if (posMatch === 'match') {
      matchedCriteria.push(`Status: ${project.project_status}`);
    } else if (posMatch === 'mismatch') {
      missedCriteria.push(`Status: ${project.project_status} (req ${lead.possession_pref})`);
      hasNonExact = true;
    }
  }

  // 7. Floor check (commercial floor ranges / total_floors)
  if (lead.preferred_floor?.trim()) {
    const reqFloorNum = parseFloorNumber(lead.preferred_floor);
    if (project.project_type === 'Commercial' && project.commercial_configs.length > 0 && reqFloorNum !== null) {
      const floorMatched = project.commercial_configs
        .filter((cc) => subMap.targets.includes(cc.subtype))
        .some((cc) => getFloorRangeList(cc.floor_from, cc.floor_to).some((f) => parseFloorNumber(f) === reqFloorNum));
      if (floorMatched) {
        matchedCriteria.push(`Offers ${lead.preferred_floor}`);
      } else if (project.total_floors !== null && reqFloorNum > project.total_floors) {
        missedCriteria.push(`Max ${project.total_floors} floors`);
        hasNonExact = true;
      }
    } else if (reqFloorNum !== null && project.total_floors !== null) {
      if (reqFloorNum <= project.total_floors) {
        matchedCriteria.push(`Floor available (up to ${project.total_floors}F)`);
      } else {
        missedCriteria.push(`Project has ${project.total_floors} floors (pref ${lead.preferred_floor})`);
        hasNonExact = true;
      }
    }
  }

  const availableUnits = linkedProps.filter((pr) => pr.availability_status === 'Available');
  const matchingAvailableUnits = availableUnits.filter(
    (pr) => !lead.property_subtype.trim() || subMap.targets.includes(pr.property_subtype)
  );

  const tier: 'exact' | 'near' = !hasNonExact && missedCriteria.length === 0 && nearCriteria.length === 0 ? 'exact' : 'near';
  if (tier === 'near' && !options.includeNearMatches) return null;

  return {
    kind: 'project',
    tier,
    project,
    priceMin,
    priceMax,
    areaSummary,
    availableUnitCount: availableUnits.length,
    matchingAvailableUnitCount: matchingAvailableUnits.length,
    matchedCriteria,
    nearCriteria,
    missedCriteria,
    neutralCriteria,
    priceDeltaPct,
  };
}

// ==================== PUBLIC ENGINE & SHORTLIST CRUD ====================

export function evaluateLeadMatches(
  lead: LeadRecord,
  projects: ProjectRecord[],
  properties: PropertyRecord[],
  optionsInput?: Partial<MatchmakingFilterOptions>
): LeadMatchmakingResponse {
  const options: MatchmakingFilterOptions = {
    ...DEFAULT_MATCHMAKING_OPTIONS,
    ...optionsInput,
    strictLocality:
      optionsInput?.strictLocality !== undefined
        ? optionsInput.strictLocality
        : lead.localities.length > 0,
  };

  const projectMap = new Map<string, ProjectRecord>();
  const propsByProject = new Map<string, PropertyRecord[]>();
  for (const proj of projects) {
    if (proj.is_deleted === 1) continue;
    projectMap.set(proj.id, proj);
    propsByProject.set(proj.id, []);
  }
  for (const prop of properties) {
    if (prop.is_deleted === 1) continue;
    const arr = propsByProject.get(prop.project_id);
    if (arr) arr.push(prop);
  }

  const budgetMid =
    lead.budget_from !== null && lead.budget_to !== null
      ? (lead.budget_from + lead.budget_to) / 2
      : lead.budget_to ?? lead.budget_from ?? null;

  const propertyMatches: PropertyMatchResult[] = [];
  for (const prop of properties) {
    if (prop.is_deleted === 1) continue;
    const res = evaluatePropertyForLead(lead, prop, projectMap, options);
    if (res) propertyMatches.push(res);
  }

  propertyMatches.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier === 'exact' ? -1 : 1;
    if (a.property.availability_status !== b.property.availability_status) {
      return a.property.availability_status === 'Available' ? -1 : 1;
    }
    if (b.matchedCriteria.length !== a.matchedCriteria.length) {
      return b.matchedCriteria.length - a.matchedCriteria.length;
    }
    const aIssues = a.missedCriteria.length + a.nearCriteria.length;
    const bIssues = b.missedCriteria.length + b.nearCriteria.length;
    if (aIssues !== bIssues) return aIssues - bIssues;
    if (budgetMid !== null && a.effectivePrice !== null && b.effectivePrice !== null) {
      return Math.abs(a.effectivePrice - budgetMid) - Math.abs(b.effectivePrice - budgetMid);
    }
    return b.property.updated_at.localeCompare(a.property.updated_at);
  });

  const isRentLead = lead.transaction_type.trim().toLowerCase() === 'rent';
  const projectMatches: ProjectMatchResult[] = [];
  let projectSkipReason: string | null = null;

  if (isRentLead) {
    projectSkipReason = 'Lead transaction type is Rent. Projects represent developer sale inventory; showing matching Rental Property units.';
  } else {
    for (const proj of projects) {
      if (proj.is_deleted === 1) continue;
      const linked = propsByProject.get(proj.id) || [];
      const res = evaluateProjectForLead(lead, proj, linked, options);
      if (res) projectMatches.push(res);
    }
    projectMatches.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier === 'exact' ? -1 : 1;
      if (b.matchingAvailableUnitCount !== a.matchingAvailableUnitCount) {
        return b.matchingAvailableUnitCount - a.matchingAvailableUnitCount;
      }
      if (b.matchedCriteria.length !== a.matchedCriteria.length) {
        return b.matchedCriteria.length - a.matchedCriteria.length;
      }
      const aIssues = a.missedCriteria.length + a.nearCriteria.length;
      const bIssues = b.missedCriteria.length + b.nearCriteria.length;
      if (aIssues !== bIssues) return aIssues - bIssues;
      return b.project.updated_at.localeCompare(a.project.updated_at);
    });
  }

  return {
    leadId: lead.id,
    options,
    propertyMatches,
    projectMatches,
    projectSkipReason,
    evaluatedPropertyCount: properties.filter((p) => p.is_deleted === 0).length,
    evaluatedProjectCount: projects.filter((p) => p.is_deleted === 0).length,
  };
}

// ==================== SHORTLIST FIRESTORE PERSISTENCE ====================

export function mapShortlistDoc(id: string, data: Record<string, unknown>): LeadShortlistItem {
  return {
    id,
    lead_id: String(data.lead_id || ''),
    item_type: data.item_type === 'project' ? 'project' : 'property',
    entity_id: String(data.entity_id || ''),
    entity_code: String(data.entity_code || ''),
    title: String(data.title || ''),
    subtitle: String(data.subtitle || ''),
    project_id: String(data.project_id || ''),
    locality: String(data.locality || ''),
    match_tier:
      data.match_tier === 'exact' || data.match_tier === 'near' ? data.match_tier : 'manual',
    matched_criteria: Array.isArray(data.matched_criteria)
      ? data.matched_criteria.map((s) => String(s)).slice(0, 20)
      : [],
    missed_criteria: Array.isArray(data.missed_criteria)
      ? data.missed_criteria.map((s) => String(s)).slice(0, 20)
      : [],
    display_price:
      data.display_price !== null && data.display_price !== undefined && Number.isFinite(Number(data.display_price))
        ? Number(data.display_price)
        : null,
    consultant_notes: data.consultant_notes ? String(data.consultant_notes) : null,
    sort_order: Number(data.sort_order || 0),
    added_by: String(data.added_by || ''),
    added_by_name: String(data.added_by_name || ''),
    created_at: tsToIso(data.createdAt),
    updated_at: tsToIso(data.updatedAt),
  };
}

export async function fetchLeadShortlist(leadId: string): Promise<LeadShortlistItem[]> {
  try {
    const snap = await withFirestoreRetry(() => getDocs(collection(db, 'leads', leadId, 'shortlist')));
    return snap.docs
      .map((d) => mapShortlistDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `leads/${leadId}/shortlist`);
  }
}

export async function upsertLeadShortlistItem(
  leadId: string,
  input: {
    item_type: 'property' | 'project';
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
    consultant_notes?: string | null;
  },
  user: UserProfile
): Promise<LeadShortlistItem> {
  await ensureFirestoreOnline();
  const actorUid = auth.currentUser?.uid || user.uid || user.id;
  const actorName = (user.full_name || user.email || 'User').trim().slice(0, 120);
  const itemId = `${input.item_type === 'project' ? 'proj' : 'prop'}_${input.entity_id}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  const itemRef = doc(db, 'leads', leadId, 'shortlist', itemId);

  const existingSnap = await withFirestoreRetry(() => getDoc(itemRef));
  const currentList = existingSnap.exists() ? [] : await fetchLeadShortlist(leadId);
  const nextOrder = existingSnap.exists()
    ? Number(existingSnap.data().sort_order || 0)
    : currentList.reduce((mx, x) => Math.max(mx, x.sort_order + 1), 0);

  const cleanPayload = {
    id: itemId,
    lead_id: leadId,
    item_type: input.item_type,
    entity_id: input.entity_id.slice(0, 128),
    entity_code: input.entity_code.trim().slice(0, 40),
    title: input.title.trim().slice(0, 200),
    subtitle: input.subtitle.trim().slice(0, 200),
    project_id: input.project_id.slice(0, 128),
    locality: input.locality.trim().slice(0, 120),
    match_tier: input.match_tier,
    matched_criteria: input.matched_criteria.map((s) => String(s).slice(0, 120)).slice(0, 20),
    missed_criteria: input.missed_criteria.map((s) => String(s).slice(0, 120)).slice(0, 20),
    display_price: input.display_price !== null && Number.isFinite(input.display_price) ? Math.round(input.display_price) : null,
    consultant_notes: input.consultant_notes ? input.consultant_notes.trim().slice(0, 500) : null,
    sort_order: nextOrder,
  };

  try {
    if (existingSnap.exists()) {
      await withFirestoreRetry(() =>
        updateDoc(itemRef, {
          ...cleanPayload,
          added_by: existingSnap.data().added_by || actorUid,
          added_by_name: existingSnap.data().added_by_name || actorName,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await withFirestoreRetry(() =>
        setDoc(itemRef, {
          ...cleanPayload,
          added_by: actorUid,
          added_by_name: actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leads/${leadId}/shortlist/${itemId}`);
  }

  const fresh = await withFirestoreRetry(() => getDoc(itemRef));
  return mapShortlistDoc(itemId, fresh.data() as Record<string, unknown>);
}

export async function updateLeadShortlistNote(
  leadId: string,
  itemId: string,
  consultantNotes: string | null
): Promise<LeadShortlistItem> {
  await ensureFirestoreOnline();
  const itemRef = doc(db, 'leads', leadId, 'shortlist', itemId);
  try {
    await withFirestoreRetry(() =>
      updateDoc(itemRef, {
        consultant_notes: consultantNotes ? consultantNotes.trim().slice(0, 500) : null,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `leads/${leadId}/shortlist/${itemId}`);
  }
  const fresh = await withFirestoreRetry(() => getDoc(itemRef));
  return mapShortlistDoc(itemId, fresh.data() as Record<string, unknown>);
}

export async function removeLeadShortlistItem(leadId: string, itemId: string): Promise<void> {
  await ensureFirestoreOnline();
  try {
    await withFirestoreRetry(() => deleteDoc(doc(db, 'leads', leadId, 'shortlist', itemId)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `leads/${leadId}/shortlist/${itemId}`);
  }
}

export async function reorderLeadShortlist(leadId: string, orderedItemIds: string[]): Promise<void> {
  if (orderedItemIds.length === 0) return;
  await ensureFirestoreOnline();
  const b = writeBatch(db);
  orderedItemIds.forEach((itemId, idx) => {
    b.update(doc(db, 'leads', leadId, 'shortlist', itemId), {
      sort_order: idx,
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await b.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leads/${leadId}/shortlist`);
  }
}
