import { ChevronLeft, ChevronRight } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch, openDatePickerOnClick } from '../lib/api.ts';
import type { ActivityRecord, UserProfile } from '../types.ts';

interface CalendarViewProps {
  user: UserProfile;
  users: UserProfile[];
  onOpenLead: (leadId: string) => void;
}

type CalMode = 'day' | 'week' | 'month' | 'agenda';

export const CalendarView: React.FC<CalendarViewProps> = ({ user, users, onOpenLead }) => {
  const [calMode, setCalMode] = useState<CalMode>('agenda');
  const [cursorDate, setCursorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (user.role === 'super_admin' && employeeFilter !== 'all') qs.set('employeeId', employeeFilter);
      if (typeFilter !== 'all') qs.set('activityType', typeFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await apiFetch<{ activities: ActivityRecord[] }>(`/api/activities?${qs.toString()}`);
      setActivities(res.activities);
    } catch (err) {
      setError((err as Error).message || 'Unable to load activities.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [employeeFilter, typeFilter, statusFilter]);

  const parseSafeDate = (val: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
      const parsed = new Date(`${val}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  };

  const shiftDate = (days: number) => {
    const d = parseSafeDate(cursorDate);
    d.setDate(d.getDate() + days);
    setCursorDate(d.toISOString().slice(0, 10));
  };

  const weekDates = useMemo(() => {
    const base = parseSafeDate(cursorDate);
    const day = base.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const mon = new Date(base);
    mon.setDate(base.getDate() + diffToMon);
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      return d.toISOString().slice(0, 10);
    });
  }, [cursorDate]);

  const monthGrid = useMemo(() => {
    const base = parseSafeDate(cursorDate);
    const year = base.getFullYear();
    const month = base.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay() === 0 ? 6 : first.getDay() - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<string | null> = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return cells;
  }, [cursorDate]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#16273A] dark:text-white">Calendar &amp; Scheduling</h1>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            {user.role === 'super_admin'
              ? 'Company-wide follow-up calls, WhatsApp follow-ups, site visits, and meetings'
              : 'My scheduled follow-ups, site visits, and meetings'}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          {(['day', 'week', 'month', 'agenda'] as CalMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setCalMode(m)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
                calMode === m
                  ? 'bg-[#16273A] text-white dark:bg-[#C99B56] dark:text-[#16273A]'
                  : 'text-[#525252] dark:text-[#A3A3A3]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Date Navigation */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 flex flex-wrap items-center justify-between gap-3 dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => shiftDate(calMode === 'month' ? -30 : calMode === 'week' ? -7 : -1)}
            className="rounded-lg border border-[#E2E8F0] p-1.5 hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={cursorDate}
            onChange={(e) => setCursorDate(e.target.value || new Date().toISOString().slice(0, 10))}
            onClick={openDatePickerOnClick}
            className="cursor-pointer rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-mono-tabular dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
          />
          <button
            type="button"
            onClick={() => shiftDate(calMode === 'month' ? 30 : calMode === 'week' ? 7 : 1)}
            className="rounded-lg border border-[#E2E8F0] p-1.5 hover:bg-[#FBF6EE] dark:border-[#1E3349] dark:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(new Date().toISOString().slice(0, 10))}
            className="rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-medium dark:border-[#1E3349] dark:text-white"
          >
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'super_admin' && (
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
            >
              <option value="all">All Employees</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          )}

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
          >
            <option value="all">All Activity Types</option>
            <option value="Follow-up Call">Follow-up Call</option>
            <option value="WhatsApp Follow-up">WhatsApp Follow-up</option>
            <option value="Site Visit">Site Visit</option>
            <option value="Meeting">Meeting</option>
            <option value="Other">Other</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs dark:border-[#1E3349] dark:bg-[#0C141E] dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-50 px-3.5 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-semibold underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Views */}
      {loading ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-xs text-[#737373] dark:border-[#1E3349] dark:bg-[#121E2C]">
          Loading schedule...
        </div>
      ) : calMode === 'day' ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <h2 className="text-sm font-semibold text-[#16273A] dark:text-white mb-3 font-mono-tabular">
            Schedule for {cursorDate}
          </h2>
          {activities.filter((a) => a.scheduled_date === cursorDate).length === 0 ? (
            <p className="text-xs text-[#737373]">No activities scheduled for {cursorDate}.</p>
          ) : (
            <div className="space-y-2.5">
              {activities
                .filter((a) => a.scheduled_date === cursorDate)
                .map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpenLead(a.lead_id)}
                    className="w-full text-left flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] p-3 hover:border-[#C99B56] dark:border-[#1E3349]"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[#16273A] dark:text-white">
                        {a.activity_type} · {a.customer_name} ({a.lead_code})
                      </div>
                      <div className="text-[11px] text-[#737373] mt-0.5">
                        {a.description || '—'} · {a.assigned_to_name}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-tabular text-xs font-semibold text-[#C99B56]">{a.scheduled_time}</div>
                      <div className="text-[11px] text-[#737373]">{a.is_overdue ? 'Overdue' : a.status}</div>
                    </div>
                  </button>
                ))}
            </div>
          )}
        </div>
      ) : calMode === 'week' ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
          {weekDates.map((d) => {
            const dayActs = activities.filter((a) => a.scheduled_date === d);
            return (
              <div
                key={d}
                className="rounded-xl border border-[#E2E8F0] bg-white p-3 min-h-[200px] dark:border-[#1E3349] dark:bg-[#121E2C]"
              >
                <div className="font-mono-tabular text-xs font-semibold text-[#16273A] dark:text-white pb-2 mb-2 border-b border-[#E2E8F0] dark:border-[#1E3349]">
                  {d}
                </div>
                <div className="space-y-2">
                  {dayActs.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpenLead(a.lead_id)}
                      className={`w-full text-left rounded-md border p-2 text-[11px] hover:border-[#C99B56] ${
                        a.is_overdue
                          ? 'border-red-500/40 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-[#E2E8F0] dark:border-[#1E3349]'
                      }`}
                    >
                      <div className="font-mono-tabular font-semibold text-[#C99B56]">{a.scheduled_time}</div>
                      <div className="font-medium text-[#16273A] dark:text-white truncate">{a.customer_name}</div>
                      <div className="text-[#737373] truncate">{a.activity_type}</div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : calMode === 'month' ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-semibold text-[#737373] pb-2">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {monthGrid.map((dateStr, idx) => {
              if (!dateStr) return <div key={idx} className="min-h-[92px] rounded-lg bg-[#F8FAFC]/50 dark:bg-[#0F1926]" />;
              const dayActs = activities.filter((a) => a.scheduled_date === dateStr);
              return (
                <div
                  key={dateStr}
                  className="min-h-[92px] rounded-lg border border-[#E2E8F0] p-1.5 dark:border-[#1E3349]"
                >
                  <div className="font-mono-tabular text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mb-1">
                    {dateStr.slice(8)}
                  </div>
                  <div className="space-y-1">
                    {dayActs.slice(0, 3).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => onOpenLead(a.lead_id)}
                        className="block w-full text-left truncate rounded bg-[#FBF6EE] px-1.5 py-0.5 text-[10px] font-medium text-[#16273A] hover:bg-[#C99B56]/30 dark:bg-[#2A2318] dark:text-[#FBF6EE]"
                      >
                        {a.scheduled_time} {a.customer_name}
                      </button>
                    ))}
                    {dayActs.length > 3 && (
                      <div className="text-[10px] text-[#737373] px-1">+{dayActs.length - 3} more</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* AGENDA VIEW */
        <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden dark:border-[#1E3349] dark:bg-[#121E2C]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] dark:bg-[#0F1926] dark:border-[#1E3349]">
                <tr>
                  <th className="px-4 py-3 font-semibold text-[#525252]">Date &amp; Time</th>
                  <th className="px-4 py-3 font-semibold text-[#525252]">Activity</th>
                  <th className="px-4 py-3 font-semibold text-[#525252]">Lead</th>
                  <th className="px-4 py-3 font-semibold text-[#525252]">Assignee</th>
                  <th className="px-4 py-3 font-semibold text-[#525252]">Status</th>
                  <th className="px-4 py-3 font-semibold text-[#525252]">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]/60 dark:divide-[#1E3349]">
                {activities.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#737373]">
                      No activities match your current filters.
                    </td>
                  </tr>
                ) : (
                  activities.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => onOpenLead(a.lead_id)}
                      className="cursor-pointer hover:bg-[#FBF6EE]/40 dark:hover:bg-[#1A2C40]"
                    >
                      <td className="px-4 py-3 font-mono-tabular whitespace-nowrap text-[#16273A] dark:text-white">
                        {a.scheduled_date} {a.scheduled_time}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#16273A] dark:text-white whitespace-nowrap">
                        {a.activity_type}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono-tabular font-semibold text-[#C99B56] mr-1.5">{a.lead_code}</span>
                        <span className="text-[#16273A] dark:text-white">{a.customer_name}</span>
                      </td>
                      <td className="px-4 py-3 text-[#525252] dark:text-[#A3A3A3] whitespace-nowrap">
                        {a.assigned_to_name}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {a.is_overdue ? (
                          <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                            Overdue
                          </span>
                        ) : (
                          <span className="text-[#525252] dark:text-[#A3A3A3]">{a.status}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#525252] dark:text-[#A3A3A3] max-w-xs truncate">
                        {a.completion_remarks || a.cancel_reason || a.description || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
