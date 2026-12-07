import {
  ArrowLeft,
  Building2,
  Car,
  Copy,
  Edit3,
  Home,
  Image as ImageIcon,
  MapPin,
  Phone,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatAmountInWords, formatINR } from '../lib/api.ts';
import {
  PROPERTY_AVAILABILITY_STATUSES,
  computePropertyPricingBreakdown,
  normalizeInventorySizeType,
  type InventoryImageRecord,
  type MasterItem,
  type ProjectRecord,
  type PropertyAvailabilityStatus,
  type PropertyRecord,
  type UserProfile,
} from '../types.ts';
import { PropertyFormModal } from './PropertyFormModal.tsx';

interface PropertyDetailViewProps {
  propertyId: string;
  user: UserProfile;
  masters: MasterItem[];
  onBack: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenProperty: (propertyId: string) => void;
  onMutated: () => void;
}

export const PropertyDetailView: React.FC<PropertyDetailViewProps> = ({
  propertyId,
  user,
  masters,
  onBack,
  onOpenProject,
  onOpenProperty,
  onMutated,
}) => {
  const [property, setProperty] = useState<PropertyRecord | null>(null);
  const [images, setImages] = useState<InventoryImageRecord[]>([]);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [showDuplicate, setShowDuplicate] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        property: PropertyRecord;
        images: InventoryImageRecord[];
        project: ProjectRecord | null;
      }>(`/api/properties/${propertyId}`);
      setProperty(res.property);
      setImages(res.images);
      setProject(res.project);
    } catch (err) {
      setError((err as Error).message || 'Unable to load property.');
    } finally {
      setLoading(false);
    }
  }, [propertyId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleQuickStatus = async (nextStatus: PropertyAvailabilityStatus) => {
    if (!property || nextStatus === property.availability_status) return;
    setUpdatingStatus(true);
    setError(null);
    try {
      const res = await apiFetch<{ property: PropertyRecord }>(`/api/properties/${property.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ quick_status_only: true, availability_status: nextStatus }),
      });
      setProperty(res.property);
      onMutated();
    } catch (err) {
      setError((err as Error).message || 'Unable to update availability status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDelete = async () => {
    if (!property) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/properties/${property.id}`, { method: 'DELETE' });
      onMutated();
      onBack();
    } catch (err) {
      setError((err as Error).message || 'Unable to delete property.');
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-10 text-center text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#121E2C]">
        Loading Property Master details...
      </div>
    );
  }

  if (!property) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Properties
        </button>
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error || 'Property not found.'}
        </div>
      </div>
    );
  }

  const showFurnishing =
    property.property_subtype === 'Apartments' || property.property_subtype === 'Offices';
  const showParking = property.property_subtype !== 'Weekend Homes';
  const showCommercialLayout =
    property.property_subtype === 'Offices' || property.property_subtype === 'Corporate Houses';
  const oppositeTx = property.transaction_type === 'Sale' ? 'Rent' : 'Sale';
  const pricingBreakdown = computePropertyPricingBreakdown(property);
  const priceRateSizeBasis = normalizeInventorySizeType(property.price_rate_size_type) || 'Super Built-Up';

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Properties
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#737373]">Status:</span>
            <select
              value={property.availability_status}
              disabled={updatingStatus}
              onChange={(e) => handleQuickStatus(e.target.value as PropertyAvailabilityStatus)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#16273A] focus:border-[#C99B56] focus:outline-none dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
            >
              {PROPERTY_AVAILABILITY_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowDuplicate(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C99B56] bg-[#FBF6EE] px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#F5E9D3] dark:bg-[#2A2318] dark:text-[#C99B56]"
            title={`Create a separate ${oppositeTx} record for this same physical unit`}
          >
            <Copy className="h-3.5 w-3.5" /> Clone for {oppositeTx}
          </button>

          <button
            type="button"
            onClick={() => setShowEdit(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:bg-[#121E2C] dark:text-white"
          >
            <Edit3 className="h-3.5 w-3.5" /> Edit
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
              <span className="text-red-700 dark:text-red-300 font-medium">Delete unit?</span>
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

      {/* Property Header Card */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#16273A] px-2 py-0.5 text-[11px] font-bold font-mono-tabular text-[#C99B56]">
                {property.property_code}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  property.transaction_type === 'Sale'
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                    : 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300'
                }`}
              >
                For {property.transaction_type}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  property.availability_status === 'Available'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : property.availability_status === 'On Hold'
                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {property.availability_status}
              </span>
              <span className="rounded border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-medium text-[#525252] dark:border-[#1E3349] dark:text-[#D4D4D4]">
                Ownership: {property.ownership_type}
              </span>
              {property.property_source && (
                <span className="rounded border border-[#C99B56]/40 bg-[#FBF6EE] px-2 py-0.5 text-[11px] font-medium text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]">
                  Source: {property.property_source}
                </span>
              )}
            </div>

            <h1 className="text-xl font-bold text-[#16273A] dark:text-white flex items-center gap-2">
              <Home className="h-4 w-4 text-[#C99B56]" />
              {property.block ? `Block ${property.block} · ` : ''}Unit {property.unit_number}
              {property.bhk_config ? ` (${property.bhk_config})` : ''}
            </h1>

            <div className="text-xs text-[#525252] dark:text-[#A3A3A3] flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenProject(property.project_id)}
                className="inline-flex items-center gap-1 font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
              >
                <Building2 className="h-3.5 w-3.5" />
                {property.project_code} · {property.project_name}
              </button>
              <span>·</span>
              <span>
                {property.project_type} / {property.property_subtype}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-[#C99B56]" /> {property.locality}
              </span>
            </div>
          </div>

          {/* Pricing Card */}
          <div className="rounded-xl border border-[#C99B56]/40 bg-[#FBF6EE] px-4 py-3 text-right dark:bg-[#2A2318]/60 dark:border-[#C99B56]/30">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#737373]">
              {property.transaction_type === 'Rent'
                ? pricingBreakdown.grandTotal !== null
                  ? 'Total Monthly Rent'
                  : 'Rent Rate'
                : pricingBreakdown.grandTotal !== null
                ? 'Total Asking Price'
                : 'Asking Sale Rate'}
            </div>
            <div className="mt-0.5 text-lg font-bold font-mono-tabular text-[#16273A] dark:text-white">
              {pricingBreakdown.grandTotal !== null
                ? formatINR(pricingBreakdown.grandTotal)
                : property.pricing_basis === 'per_area'
                ? `${formatINR(property.price_rate)} ${property.price_rate_uom || ''}`
                : formatINR(property.total_price)}
            </div>
            {pricingBreakdown.grandTotal !== null && (
              <div className="text-[11px] font-semibold text-[#C99B56]">
                ₹{formatAmountInWords(pricingBreakdown.grandTotal)}
                {property.transaction_type === 'Rent' ? ' / month' : ''}
              </div>
            )}
            {property.pricing_basis === 'per_area' && property.price_rate && (
              <div className="mt-0.5 text-[10px] text-[#525252] dark:text-[#A3A3A3]">
                {formatINR(property.price_rate)} {property.price_rate_uom || ''} ({priceRateSizeBasis})
              </div>
            )}
            {pricingBreakdown.otherChargesTotal > 0 && (
              <div className="text-[10px] text-[#525252] dark:text-[#A3A3A3]">
                Incl. Other Charges: +{formatINR(pricingBreakdown.otherChargesTotal)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unit Details & Measurements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
            Unit Details & Measurements
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-[#737373]">Block / Wing</div>
              <div className="font-semibold">{property.block || '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#737373]">Floor</div>
              <div className="font-semibold">{property.floor || '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#737373]">Unit Number</div>
              <div className="font-semibold font-mono-tabular">{property.unit_number}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#737373]">BHK / Configuration</div>
              <div className="font-semibold">{property.bhk_config || '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#737373]">Property Source</div>
              <div className="font-semibold">{property.property_source || '—'}</div>
            </div>
            {(property.configured_size_label || property.configured_size_value !== null) && (
              <div className="col-span-2">
                <div className="text-[11px] text-[#737373]">Configured Size (Legacy)</div>
                <div className="font-semibold font-mono-tabular">
                  {property.configured_size_label
                    ? property.configured_size_label
                    : `${property.configured_size_value?.toLocaleString('en-IN')} ${property.configured_size_uom || ''}${
                        property.configured_size_type ? ` (${property.configured_size_type})` : ''
                      }`}
                </div>
              </div>
            )}

            {property.super_built_up_area !== null && (
              <div>
                <div className="text-[11px] text-[#737373]">Super Built-Up Area</div>
                <div className="font-semibold font-mono-tabular">
                  {property.super_built_up_area.toLocaleString('en-IN')} {property.super_built_up_area_uom}
                </div>
              </div>
            )}
            {property.carpet_area !== null && (
              <div>
                <div className="text-[11px] text-[#737373]">Carpet Area</div>
                <div className="font-semibold font-mono-tabular">
                  {property.carpet_area.toLocaleString('en-IN')} {property.carpet_area_uom}
                </div>
              </div>
            )}
            {property.built_up_area !== null && (
              <div>
                <div className="text-[11px] text-[#737373]">Built-up Area</div>
                <div className="font-semibold font-mono-tabular">
                  {property.built_up_area.toLocaleString('en-IN')} {property.built_up_area_uom}
                </div>
              </div>
            )}
            {property.plot_area !== null && (
              <div>
                <div className="text-[11px] text-[#737373]">Plot Area</div>
                <div className="font-semibold font-mono-tabular">
                  {property.plot_area.toLocaleString('en-IN')} {property.plot_area_uom}
                </div>
              </div>
            )}
            {property.construction_area !== null && (
              <div>
                <div className="text-[11px] text-[#737373]">Construction Area</div>
                <div className="font-semibold font-mono-tabular">
                  {property.construction_area.toLocaleString('en-IN')} {property.construction_area_uom}
                </div>
              </div>
            )}

            {showFurnishing && (
              <div>
                <div className="text-[11px] text-[#737373]">Furnishing Status</div>
                <div className="font-semibold">{property.furnishing_status || '—'}</div>
              </div>
            )}
          </div>

          {showParking && (
            <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E3349] text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[#16273A] dark:text-white">
                <Car className="h-3.5 w-3.5 text-[#C99B56]" /> Parking Details
              </div>
              <div className="text-[#525252] dark:text-[#A3A3A3]">
                Available: <span className="font-semibold text-[#16273A] dark:text-white">{property.parking_available || 'Not specified'}</span>
                {property.parking_available === 'Yes' && (
                  <>
                    {' '}
                    · Covered: <span className="font-mono-tabular font-semibold">{property.covered_parking_count ?? 0}</span>
                    {' '}
                    · Open: <span className="font-mono-tabular font-semibold">{property.open_parking_count ?? 0}</span>
                  </>
                )}
              </div>
              {property.parking_remarks && (
                <div className="text-[11px] text-[#737373]">{property.parking_remarks}</div>
              )}
            </div>
          )}

          {property.description && (
            <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E3349] text-xs">
              <div className="text-[11px] font-semibold text-[#737373] mb-1">Property Description / Remarks</div>
              <p className="text-[#16273A] dark:text-[#E2E8F0] whitespace-pre-line">{property.description}</p>
            </div>
          )}
        </div>

        {/* Right Column: Contacts + Commercial Layout + Linked Project */}
        <div className="space-y-5">
          {showCommercialLayout && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
              <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                Commercial Office / Corporate House Layout
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                {[
                  ['Director Cabins', property.director_cabins],
                  ['Small Cabins', property.small_cabins],
                  ['Workstations', property.workstations],
                  ['Conference Rooms', property.conference_rooms],
                  ['Washrooms', property.washrooms],
                  ['Pantries', property.pantries],
                  ['Reception Areas', property.reception_areas],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="rounded-lg border border-[#E2E8F0] p-2.5 dark:border-[#1E3349]"
                  >
                    <div className="text-[10px] text-[#737373]">{label}</div>
                    <div className="mt-0.5 text-sm font-bold font-mono-tabular text-[#16273A] dark:text-white">
                      {val ?? 0}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {property.other_charges && property.other_charges.length > 0 && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                  Other Charges ({property.other_charges.length})
                </h2>
                {pricingBreakdown.otherChargesTotal > 0 && (
                  <span className="text-xs font-bold font-mono-tabular text-[#C99B56]">
                    Total: {formatINR(pricingBreakdown.otherChargesTotal)}
                  </span>
                )}
              </div>
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl dark:border-[#1E3349]">
                <table className="min-w-full text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0C141E] text-[11px] text-[#737373]">
                    <tr>
                      <th className="px-3 py-2 text-left">Charge</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-left">UOM / Basis</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
                    {pricingBreakdown.chargeItems.map((item, idx) => (
                      <tr key={item.row.id || `${item.row.charge_type}-${idx}`}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-[#16273A] dark:text-white">
                            {item.row.charge_type}
                          </div>
                          {item.row.notes && (
                            <div className="text-[10px] text-[#737373]">{item.row.notes}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular">
                          {item.row.rate != null ? formatINR(item.row.rate) : '—'}
                        </td>
                        <td className="px-3 py-2 text-[#525252] dark:text-[#A3A3A3]">
                          {item.row.uom}
                          {item.row.size_type
                            ? ` (${normalizeInventorySizeType(item.row.size_type) || item.row.size_type})`
                            : ''}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular font-semibold">
                          {item.amount != null
                            ? formatINR(item.amount)
                            : item.missingAreaType
                            ? `Needs ${item.missingAreaType}`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-[#C99B56]" />
              <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
                Property Contacts ({property.contacts.length})
              </h2>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E3349]">
              {property.contacts.map((c) => (
                <div key={c.id} className="py-2.5 text-xs flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#16273A] dark:text-white">{c.contact_name}</div>
                    {c.email && <div className="text-[11px] text-[#737373]">{c.email}</div>}
                    {c.remarks && <div className="text-[11px] text-[#525252] dark:text-[#A3A3A3]">{c.remarks}</div>}
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div className="font-semibold text-[#16273A] dark:text-[#C99B56]">{c.mobile_number}</div>
                    {c.alternate_number && <div className="text-[11px] text-[#737373]">{c.alternate_number}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {project && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-2 dark:border-[#1E3349] dark:bg-[#121E2C]">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-[#C99B56]">
                  Linked Project Master
                </div>
                <button
                  type="button"
                  onClick={() => onOpenProject(project.id)}
                  className="text-xs font-semibold text-[#16273A] hover:underline dark:text-[#C99B56]"
                >
                  Open Project →
                </button>
              </div>
              <div className="text-sm font-bold text-[#16273A] dark:text-white">
                {project.project_code} · {project.project_name}
              </div>
              <div className="text-xs text-[#525252] dark:text-[#A3A3A3]">
                {project.developer_name} · {project.locality} · {project.project_status}
                {project.rera_registered && project.rera_number ? ` · RERA: ${project.rera_number}` : ''}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Unit-Specific Property Images (Strictly Separate from Project Master Images) */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[#C99B56]" />
            <h2 className="text-sm font-bold text-[#16273A] dark:text-white">
              Unit-Specific Property Photos ({images.length})
            </h2>
          </div>
          <span className="rounded bg-[#FBF6EE] px-2 py-0.5 text-[10px] font-semibold text-[#16273A] dark:bg-[#2A2318] dark:text-[#C99B56]">
            Actual Unit Photos Only (Strictly Separate from Project Images)
          </span>
        </div>

        {images.length === 0 ? (
          <p className="text-xs text-[#737373]">
            No unit-specific photos uploaded for Unit {property.unit_number} yet. (Project Master photos are kept separate and are not displayed as unit photos.)
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {images.map((img) => (
              <div
                key={img.id}
                className="rounded-xl border border-[#E2E8F0] overflow-hidden bg-[#F8FAFC] dark:border-[#1E3349] dark:bg-[#0C141E]"
              >
                <img src={img.data_url} alt={img.caption || property.unit_number} className="h-36 w-full object-cover" />
                {img.caption && (
                  <div className="px-2.5 py-1.5 text-[11px] font-medium truncate text-[#525252] dark:text-[#D4D4D4]">
                    {img.caption}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {showEdit && (
        <PropertyFormModal
          masters={masters}
          preselectedProject={project}
          initialProperty={property}
          initialImages={images}
          onClose={() => setShowEdit(false)}
          onSaved={() => {
            setShowEdit(false);
            loadDetail();
            onMutated();
          }}
        />
      )}

      {showDuplicate && (
        <PropertyFormModal
          masters={masters}
          preselectedProject={project}
          duplicateFromProperty={property}
          onClose={() => setShowDuplicate(false)}
          onSaved={(created) => {
            setShowDuplicate(false);
            onMutated();
            onOpenProperty(created.id);
          }}
        />
      )}
    </div>
  );
};
