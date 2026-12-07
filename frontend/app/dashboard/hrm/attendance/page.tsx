'use client';

import HrmPageHeader from '@/app/components/hrm/HrmPageHeader';
import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';

interface Employee {
  id: number;
  employee_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  mobile?: string;
  branch?: { id: number; name: string };
  department?: { id: number; name: string };
  designation?: { id: number; name: string };
}

interface AttendanceRecord {
  id: number;
  employee_id: number;
  date: string;
  in_time: string | null;
  out_time: string | null;
  status: 'present' | 'absent' | 'late' | 'half_day'; 
  work_hours: number | null;
  notes: string | null;
  employee: Employee;
}

type CsvUploadMonth = { month_year: string; branch_id: number; branch_name: string; rows: number; employees: number };

type CsvUploadResult = {
  ok: boolean;
  check_only: boolean;
  message?: string;
  created_records: number;
  updated_records: number;
  unchanged_records: number;
  skipped_rows: number;
  error_rows: number;
  errors: string[];
  months: CsvUploadMonth[];
  columns_used?: Record<string, string>;
};

/** Today's date on this computer (YYYY-MM-DD). Not toISOString(): that is the UTC date, which is yesterday before 5:30 AM in Sri Lanka. */
function localDateString(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatMonthLabel(monthYear: string): string {
  const [year, month] = monthYear.split('-').map(Number);
  if (!year || !month) return monthYear;
  return new Date(year, month - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

export default function AttendancePage() {
  const apiBase = getApiBaseUrl();
  const widgetPrefix = 'hrm_attendance_widget_';
  type NoticeTone = 'success' | 'error' | 'info';

  const [token, setToken] = useState('');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'mark' | 'upload' | 'history' | 'machine'>('mark');
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [uploadResult, setUploadResult] = useState<CsvUploadResult | null>(null);
  const [payrollRuns, setPayrollRuns] = useState<Record<string, { loading: boolean; message?: string; error?: string }>>({});
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceRecord[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedMarkDate, setSelectedMarkDate] = useState(localDateString());
  const [todayAttendance, setTodayAttendance] = useState<{[key: number]: AttendanceRecord}>({});
  const [showMarkModal, setShowMarkModal] = useState(false);
  const [markingEmployee, setMarkingEmployee] = useState<Employee | null>(null);
  const [markStatus, setMarkStatus] = useState<'present' | 'absent' | 'late' | 'half_day'>('present');
  const [markInTime, setMarkInTime] = useState('');
  const [markNotes, setMarkNotes] = useState('');
  const [showMarkOutModal, setShowMarkOutModal] = useState(false);
  const [markingOutAttendance, setMarkingOutAttendance] = useState<AttendanceRecord | null>(null);
  const [markOutTimeInput, setMarkOutTimeInput] = useState('');
  const [markOutNotes, setMarkOutNotes] = useState('');
  const [fingerprintConfig, setFingerprintConfig] = useState({
    enabled: false,
    baseUrl: '',
    logsEndpoint: '/logs',
    apiKey: '',
    deviceId: '',
    requestTimeout: 10,
  });
  const [fingerprintSyncDate, setFingerprintSyncDate] = useState(localDateString());
  const [fingerprintSyncResult, setFingerprintSyncResult] = useState<{
    created_records?: number;
    updated_records?: number;
    skipped_records?: number;
    errors?: string[];
  } | null>(null);
  const [fingerprintLoading, setFingerprintLoading] = useState(false);
  const [fingerprintSaving, setFingerprintSaving] = useState(false);
  const [fingerprintSyncing, setFingerprintSyncing] = useState(false);
  const [noticeModal, setNoticeModal] = useState<{ title: string; message: string; tone: NoticeTone } | null>(null);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<string[]>([]);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);
  const router = useRouter();

  const openNoticeModal = (tone: NoticeTone, title: string, message: string) => {
    setNoticeModal({ tone, title, message });
  };

  const fetchWidgetPreferences = useCallback(
    async (authToken?: string) => {
      const tokenToUse = authToken || token;
      if (!tokenToUse) return;
      try {
        const response = await axios.get(`${apiBase}/dashboard/widgets`, {
          headers: {
            Authorization: `Bearer ${tokenToUse}`,
            Accept: 'application/json',
          },
        });
        const widgets = Array.isArray(response.data?.widgets) ? response.data.widgets : [];
        const hiddenKeys = widgets
          .filter((item: { widget_key?: string; is_visible?: boolean | number | null }) => !item?.is_visible)
          .map((item: { widget_key?: string }) => item.widget_key)
          .filter((key: unknown): key is string => typeof key === 'string' && key.startsWith(widgetPrefix));
        setHiddenWidgetKeys(hiddenKeys);
        setWidgetNotice(null);
      } catch {
        setWidgetNotice('Failed to load widget preferences.');
      }
    },
    [apiBase, token, widgetPrefix]
  );

  const saveWidgetPreference = useCallback(
    async (widgetKey: string, isVisible: boolean) => {
      if (!token) return false;
      const normalizedKey = widgetKey.trim();
      if (!normalizedKey || normalizedKey.length > 120) {
        setWidgetNotice('Invalid widget key. Please refresh and try again.');
        return false;
      }
      try {
        await axios.patch(
          `${apiBase}/dashboard/widgets`,
          {
            widget_key: normalizedKey,
            is_visible: Boolean(isVisible),
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          }
        );
        setWidgetNotice(null);
        return true;
      } catch {
        setWidgetNotice('Failed to save widget preference.');
        return false;
      }
    },
    [apiBase, token]
  );

  const hideWidget = useCallback(
    async (widgetKey: string) => {
      const ok = await saveWidgetPreference(widgetKey, false);
      if (!ok) return;
      setHiddenWidgetKeys((prev) => (prev.includes(widgetKey) ? prev : [...prev, widgetKey]));
    },
    [saveWidgetPreference]
  );

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      fetchEmployees(storedToken);
      fetchTodayAttendance(storedToken, selectedMarkDate);
      fetchWidgetPreferences(storedToken);
      fetchFingerprintConfig(storedToken);
    }
  }, [router, fetchWidgetPreferences]);

  useEffect(() => {
    if (!token) return;
    void fetchTodayAttendance(token, selectedMarkDate);
  }, [token, selectedMarkDate]);

  const fetchEmployees = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get(`${apiBase}/hr/employees`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });
      const rows = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.data)
          ? response.data.data
          : [];

      setEmployees(rows);
    } catch (error) {
      console.error('Error fetching employees:', error);
      setEmployees([]);
    }
  };

  const fetchTodayAttendance = async (authToken?: string, targetDate?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const dateToUse = targetDate || selectedMarkDate || localDateString();
      const response = await axios.get(`${apiBase}/hr/attendance?date=${dateToUse}`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });
      const attendanceMap: {[key: number]: AttendanceRecord} = {};
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      rows.forEach((record: AttendanceRecord) => {
        attendanceMap[record.employee_id] = record;
      });
      setTodayAttendance(attendanceMap);
    } catch (error) {
      console.error('Error fetching today\'s attendance:', error);
    }
  };

  const markAttendance = async (
    employeeId: number,
    status: 'present' | 'absent' | 'late' | 'half_day',
    date: string,
    inTime?: string,
    outTime?: string,
    notes?: string
  ) => {
    if (!token) return;
    setLoading(true);
    try {
      const payload: any = { 
        employee_id: employeeId, 
        status,
        date
      };
      
      if (inTime) payload.in_time = inTime;
      if (outTime) payload.out_time = outTime;
      if (notes) payload.notes = notes;

      await axios.post(
        `${apiBase}/hr/attendance/mark`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      openNoticeModal('success', 'Attendance Marked', `Marked ${status} successfully.`);
      // Refresh today's attendance data
      fetchTodayAttendance(undefined, selectedMarkDate);
      // Close modal if open
      setShowMarkModal(false);
      resetMarkForm();
    } catch (error: any) {
      console.error('Error marking attendance:', error);
      
      let errorMessage = 'Failed to mark attendance.';
      
      if (error.response?.status === 409) {
        errorMessage = error.response.data?.message || 'Attendance already marked for this employee today.';
      } else if (error.response?.status === 422) {
        errorMessage = 'Validation error: ' + (error.response.data?.errors ? Object.values(error.response.data.errors).flat().join(', ') : error.response.data?.message);
      } else if (error.response?.status === 500) {
        errorMessage = 'Server error: ' + (error.response.data?.message || 'Internal server error');
      } else {
        errorMessage = error.response?.data?.message || error.response?.data?.error || errorMessage;
      }
      
      openNoticeModal('error', 'Attendance Error', errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const openMarkModal = (employee: Employee, status: 'present' | 'absent' | 'late' | 'half_day' = 'present') => {
    setMarkingEmployee(employee);
    setMarkStatus(status);
    setShowMarkModal(true);
  };

  const resetMarkForm = () => {
    setMarkingEmployee(null);
    setMarkStatus('present');
    setMarkInTime('');
    setMarkNotes('');
  };

  const handleMarkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!markingEmployee) return;
    markAttendance(
      markingEmployee.id,
      markStatus,
      selectedMarkDate,
      markInTime || undefined,
      undefined,
      markNotes || undefined
    );
  };

  const openMarkOutModal = (attendance: AttendanceRecord) => {
    setMarkingOutAttendance(attendance);
    setMarkOutTimeInput('');
    setMarkOutNotes('');
    setShowMarkOutModal(true);
  };

  const markOut = async (attendanceId: number, outTime: string, notes?: string) => {
    if (!token) return;
    setLoading(true);
    try {
      const payload: any = { 
        employee_id: markingOutAttendance?.employee_id,
        out_time: outTime,
        date: markingOutAttendance?.date
          ? String(markingOutAttendance.date).split('T')[0]
          : localDateString()
      };
      
      if (notes) payload.notes = notes;

      await axios.post(
        `${apiBase}/hr/attendance/mark-out`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      openNoticeModal('success', 'Marked Out', 'Marked out successfully.');
      // Refresh today's attendance data
      fetchTodayAttendance(undefined, selectedMarkDate);
      setShowMarkOutModal(false);
    } catch (error: any) {
      console.error('Error marking out:', error);
      if (error.response?.status === 409) {
        openNoticeModal('error', 'Mark Out Error', error.response.data.message || 'Attendance is already marked out.');
      } else if (error.response?.status === 404) {
        openNoticeModal('error', 'Mark Out Error', error.response.data.message || 'Attendance record not found.');
      } else {
        openNoticeModal('error', 'Mark Out Error', 'Failed to mark out.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleMarkOutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!markingOutAttendance || !markOutTimeInput) return;
    markOut(markingOutAttendance.id, markOutTimeInput, markOutNotes || undefined);
  };

  const handleCsvUpload = async (checkOnly: boolean) => {
    if (!csvFile) {
      openNoticeModal('info', 'CSV Required', 'Please select a CSV file first.');
      return;
    }
    setLoading(true);
    const formData = new FormData();
    formData.append('csv_file', csvFile);
    if (checkOnly) formData.append('check_only', '1');

    try {
      const response = await axios.post(
        `${apiBase}/hr/attendance/upload-csv`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data',
          },
        }
      );
      const data = response.data as CsvUploadResult;
      setUploadResult(data);
      setPayrollRuns({});
      if (!checkOnly) {
        openNoticeModal(
          'success',
          'Upload Completed',
          `Saved: ${data.created_records || 0} new, ${data.updated_records || 0} updated, ${data.unchanged_records || 0} already the same.`
            + (data.error_rows ? ` ${data.error_rows} row(s) have errors and were not saved.` : '')
        );
        fetchTodayAttendance(undefined, selectedMarkDate);
      }
    } catch (error: any) {
      console.error('Error uploading CSV:', error);
      setUploadResult(null);
      openNoticeModal('error', checkOnly ? 'Check Failed' : 'Upload Failed', error.response?.data?.error || error.response?.data?.message || error.message);
    } finally {
      setLoading(false);
    }
  };

  const generatePaySheets = async (month: CsvUploadMonth) => {
    const key = `${month.month_year}|${month.branch_id}`;
    if (!window.confirm(
      `Create / update pay sheets for ${formatMonthLabel(month.month_year)} – ${month.branch_name}?\n\n`
      + 'Pending pay sheets are worked out again from attendance. Processed and paid pay sheets are not changed.'
    )) {
      return;
    }

    setPayrollRuns((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const response = await axios.post(
        `${apiBase}/hr/payrolls/recalculate`,
        { month_year: month.month_year, branch_id: month.branch_id },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const s = response.data?.summary || {};
      const parts = [
        `${s.created ?? 0} created`,
        `${s.updated ?? 0} updated`,
        `${s.unchanged ?? 0} unchanged`,
      ];
      if (s.skipped_paid) parts.push(`${s.skipped_paid} paid (not changed)`);
      if (s.skipped_processed) parts.push(`${s.skipped_processed} processed (not changed)`);
      if (s.skipped_no_attendance) parts.push(`${s.skipped_no_attendance} without attendance (no pay sheet)`);
      setPayrollRuns((prev) => ({ ...prev, [key]: { loading: false, message: `Pay sheets: ${parts.join(', ')}.` } }));
    } catch (error: any) {
      console.error('Error generating pay sheets:', error);
      setPayrollRuns((prev) => ({
        ...prev,
        [key]: { loading: false, error: error.response?.data?.message || 'Could not create the pay sheets. Please try again.' },
      }));
    }
  };

  const downloadCsvTemplate = () => {
    const content = [
      'employee_code,date,in_time,out_time,status,notes',
      'EMP0001,03/11/2026,08:30,17:00,present,',
      'EMP0001,04/11/2026,08:50,17:00,late,Traffic',
      'EMP0001,05/11/2026,08:30,12:30,half_day,',
      'EMP0001,06/11/2026,,,absent,Sick',
      'EMP0002,03/11/2026,22:00,06:00,present,Night shift',
    ].join('\r\n');
    const url = window.URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'attendance_template.csv');
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const fetchAttendanceHistory = async () => {
    if (!selectedEmployee) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);

      const response = await axios.get(
        `${apiBase}/hr/attendance/employee/${selectedEmployee.id}?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setAttendanceHistory(response.data.attendance);
    } catch (error) {
      console.error('Error fetching attendance history:', error);
      openNoticeModal('error', 'History Error', 'Failed to fetch attendance history.');
    } finally {
      setLoading(false);
    }
  };

  const fetchFingerprintConfig = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      setFingerprintLoading(true);
      const response = await axios.get(`${apiBase}/hr/attendance/fingerprint-config`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });
      const config = response.data?.config || {};
      setFingerprintConfig({
        enabled: Boolean(config.enabled),
        baseUrl: String(config.base_url || ''),
        logsEndpoint: String(config.logs_endpoint || '/logs'),
        apiKey: String(config.api_key || ''),
        deviceId: String(config.device_id || ''),
        requestTimeout: Number(config.request_timeout || 10),
      });
    } catch (error) {
      console.error('Error fetching fingerprint config:', error);
      openNoticeModal('error', 'Fingerprint Config', 'Failed to load fingerprint machine configuration.');
    } finally {
      setFingerprintLoading(false);
    }
  };

  const saveFingerprintConfig = async () => {
    if (!token) return;
    try {
      setFingerprintSaving(true);
      await axios.put(
        `${apiBase}/hr/attendance/fingerprint-config`,
        {
          enabled: fingerprintConfig.enabled,
          base_url: fingerprintConfig.baseUrl.trim(),
          logs_endpoint: fingerprintConfig.logsEndpoint.trim() || '/logs',
          api_key: fingerprintConfig.apiKey.trim() || null,
          device_id: fingerprintConfig.deviceId.trim() || null,
          request_timeout: Number(fingerprintConfig.requestTimeout || 10),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      openNoticeModal('success', 'Fingerprint Config', 'Fingerprint machine configuration saved.');
    } catch (error: any) {
      console.error('Error saving fingerprint config:', error);
      const msg = error?.response?.data?.message || 'Failed to save fingerprint machine configuration.';
      openNoticeModal('error', 'Fingerprint Config', msg);
    } finally {
      setFingerprintSaving(false);
    }
  };

  const syncFingerprintLogs = async () => {
    if (!token) return;
    try {
      setFingerprintSyncing(true);
      setFingerprintSyncResult(null);
      const response = await axios.post(
        `${apiBase}/hr/attendance/fingerprint-sync`,
        { date: fingerprintSyncDate },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setFingerprintSyncResult({
        created_records: response.data?.created_records || 0,
        updated_records: response.data?.updated_records || 0,
        skipped_records: response.data?.skipped_records || 0,
        errors: Array.isArray(response.data?.errors) ? response.data.errors : [],
      });
      openNoticeModal('success', 'Fingerprint Sync', response.data?.message || 'Fingerprint sync completed.');
      await fetchTodayAttendance(undefined, selectedMarkDate);
    } catch (error: any) {
      console.error('Error syncing fingerprint logs:', error);
      const msg = error?.response?.data?.message || 'Failed to sync logs from fingerprint machine.';
      openNoticeModal('error', 'Fingerprint Sync', msg);
    } finally {
      setFingerprintSyncing(false);
    }
  };

  const filteredEmployees = employees.filter(e => {
    const term = search.toLowerCase();
    return (
      e.first_name.toLowerCase().includes(term) ||
      e.last_name.toLowerCase().includes(term) ||
      e.email.toLowerCase().includes(term) ||
      e.employee_code.toLowerCase().includes(term)
    );
  });
  const showQuickCodeCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_code`);
  const showQuickNameCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_name`);
  const showQuickEmailCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_email`);
  const showQuickPhoneCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_phone`);
  const showQuickInCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_in`);
  const showQuickOutCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_out`);
  const showQuickStatusCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_status`);
  const showQuickActionsCol = !hiddenWidgetKeys.includes(`${widgetPrefix}quick_col_actions`);
  const showAnyQuickColumn =
    showQuickCodeCol ||
    showQuickNameCol ||
    showQuickEmailCol ||
    showQuickPhoneCol ||
    showQuickInCol ||
    showQuickOutCol ||
    showQuickStatusCol ||
    showQuickActionsCol;

  const showHistoryDateCol = !hiddenWidgetKeys.includes(`${widgetPrefix}history_col_date`);
  const showHistoryInCol = !hiddenWidgetKeys.includes(`${widgetPrefix}history_col_in`);
  const showHistoryOutCol = !hiddenWidgetKeys.includes(`${widgetPrefix}history_col_out`);
  const showHistoryStatusCol = !hiddenWidgetKeys.includes(`${widgetPrefix}history_col_status`);
  const showHistoryHoursCol = !hiddenWidgetKeys.includes(`${widgetPrefix}history_col_hours`);
  const showHistoryNotesCol = !hiddenWidgetKeys.includes(`${widgetPrefix}history_col_notes`);
  const showAnyHistoryColumn =
    showHistoryDateCol ||
    showHistoryInCol ||
    showHistoryOutCol ||
    showHistoryStatusCol ||
    showHistoryHoursCol ||
    showHistoryNotesCol;

  if (!token) {
    return (
      <PageSkeleton />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 relative overflow-hidden">
      

      {widgetNotice && (
        <div className="relative z-10 max-w-none mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{widgetNotice}</div>
        </div>
      )}

      <HrmPageHeader
        title="Attendance"
        subtitle="Mark attendance, upload CSV files and view history"
      />

      <main className="w-full py-6 px-4 sm:px-6 lg:px-8">

        {/* Tabs */}
        {!hiddenWidgetKeys.includes(`${widgetPrefix}tabs`) && (
        <div className="mb-6 flex justify-center relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => hideWidget(`${widgetPrefix}tabs`)}
              className="absolute -top-2 right-0 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
              aria-label="Hide attendance tabs widget"
              title="Hide widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div className="bg-white rounded-lg border border-slate-200 p-1 shadow-sm inline-flex max-w-full overflow-x-auto">
            <button
              onClick={() => setActiveTab('mark')}
              className={`px-6 py-2 rounded-md font-medium transition ${ activeTab === 'mark' ? 'bg-cyan-700 text-white shadow-sm' : 'text-gray-600 hover:text-gray-900' }`}
            >
              Quick Mark
            </button>
            <button
              onClick={() => setActiveTab('upload')}
              className={`px-6 py-2 rounded-md font-medium transition ${ activeTab === 'upload' ? 'bg-cyan-700 text-white shadow-sm' : 'text-gray-600 hover:text-gray-900' }`}
            >
              CSV Upload
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-6 py-2 rounded-md font-medium transition ${ activeTab === 'history' ? 'bg-cyan-700 text-white shadow-sm' : 'text-gray-600 hover:text-gray-900' }`}
            >
              View History
            </button>
            <button
              onClick={() => setActiveTab('machine')}
              className={`px-6 py-2 rounded-md font-medium transition ${ activeTab === 'machine' ? 'bg-cyan-700 text-white shadow-sm' : 'text-gray-600 hover:text-gray-900' }`}
            >
              Fingerprint Machine
            </button>
          </div>
        </div>
        )}

        {/* Tab Content */}
        {activeTab === 'mark' && (
          <>
            {/* Controls */}
            {!hiddenWidgetKeys.includes(`${widgetPrefix}mark_controls`) && (
            <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-3 relative">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => hideWidget(`${widgetPrefix}mark_controls`)}
                  className="absolute -top-2 right-0 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label="Hide quick mark controls widget"
                  title="Hide widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  placeholder="Search employees..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full md:w-80 px-4 py-2 rounded-md border border-slate-200 bg-white text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-cyan-600"
                />
                <input
                  type="date"
                  value={selectedMarkDate}
                  onChange={(e) => setSelectedMarkDate(e.target.value)}
                  className="px-4 py-2 rounded-md border border-slate-200 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-cyan-600"
                  aria-label="Attendance date"
                  title="Attendance date"
                />
              </div>
              <div className="text-sm text-gray-600">
                {loading ? 'Updating attendance...' : `${filteredEmployees.length} employees listed for ${selectedMarkDate}`}
              </div>
            </div>
            )}

            {/* Employees Table */}
            {!hiddenWidgetKeys.includes(`${widgetPrefix}quick_mark_table`) && (
            <div className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden relative">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => hideWidget(`${widgetPrefix}quick_mark_table`)}
                  className="absolute top-3 right-3 z-20 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label="Hide quick mark table widget"
                  title="Hide widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              {showAnyQuickColumn ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      {showQuickCodeCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Code</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_code`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickNameCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Name</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_name`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickEmailCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Email</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_email`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickPhoneCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Phone</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_phone`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickInCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>In Time</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_in`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickOutCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Out Time</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_out`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickStatusCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Status ({selectedMarkDate})</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_status`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showQuickActionsCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Actions</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}quick_col_actions`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-200">
                    {filteredEmployees.map((emp) => {
                      const attendance = todayAttendance[emp.id];
                      const isMarked = !!attendance;
                      
                      return (
                        <tr key={emp.id} className={`hover:bg-white ${ isMarked ? attendance.status === 'present' ? 'bg-green-50/50' : attendance.status === 'absent' ? 'bg-red-50/50' : attendance.status === 'late' ? 'bg-yellow-50/50' : 'bg-blue-50/50' : '' }`}>
                          {showQuickCodeCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{emp.employee_code}</td>}
                          {showQuickNameCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{emp.first_name} {emp.last_name}</td>}
                          {showQuickEmailCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{emp.email}</td>}
                          {showQuickPhoneCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{emp.phone || emp.mobile || '-'}</td>}
                          {showQuickInCol && (
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                              {isMarked && attendance.in_time ? attendance.in_time : '-'}
                            </td>
                          )}
                          {showQuickOutCol && (
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                              {isMarked && attendance.out_time ? attendance.out_time : '-'}
                            </td>
                          )}
                          {showQuickStatusCol && <td className="px-6 py-4 whitespace-nowrap text-sm">
                            {isMarked ? (
                              <div className="flex items-center space-x-2">
                                <span className={`px-2 py-1 rounded-full text-xs font-medium ${ attendance.status === 'present' ? 'bg-green-100 text-green-800' : attendance.status === 'absent' ? 'bg-red-100 text-red-800' : attendance.status === 'late' ? 'bg-yellow-100 text-yellow-800' : 'bg-blue-100 text-blue-800' }`}>
                                  {attendance.status.replace('_', ' ').toUpperCase()}
                                </span>
                                <svg className="w-4 h-4 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                </svg>
                              </div>
                            ) : (
                              <span className="text-gray-400 text-xs">Not marked</span>
                            )}
                          </td>}
                          {showQuickActionsCol && <td className="px-6 py-4 whitespace-nowrap text-sm">
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() => openMarkModal(emp, 'present')}
                                disabled={isMarked || loading}
                                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${ isMarked ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-green-500 text-white hover:bg-green-600' }`}
                              >
                                Present
                              </button>
                              <button
                                onClick={() => openMarkModal(emp, 'absent')}
                                disabled={isMarked || loading}
                                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${ isMarked ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-red-500 text-white hover:bg-red-600' }`}
                              >
                                Absent
                              </button>
                              <button
                                onClick={() => openMarkModal(emp, 'late')}
                                disabled={isMarked || loading}
                                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${ isMarked ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-yellow-500 text-white hover:bg-yellow-600' }`}
                              >
                                Late
                              </button>
                              <button
                                onClick={() => openMarkModal(emp, 'half_day')}
                                disabled={isMarked || loading}
                                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${ isMarked ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-cyan-700 text-white hover:bg-cyan-800' }`}
                              >
                                Half Day
                              </button>
                              {isMarked && attendance.status === 'present' && !attendance.out_time && (
                                <button
                                  onClick={() => openMarkOutModal(attendance)}
                                  disabled={loading}
                                  className="px-3 py-1 rounded-full text-xs font-medium transition-colors bg-purple-500 text-white hover:bg-purple-600"
                                >
                                  Mark Out
                                </button>
                              )}
                            </div>
                          </td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              ) : (
                <div className="py-12 text-center text-sm text-gray-500">All quick mark table columns are hidden.</div>
              )}
            </div>
            )}
          </>
        )}

        {activeTab === 'upload' && !hiddenWidgetKeys.includes(`${widgetPrefix}upload_section`) && (
          <div className="relative space-y-5 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => hideWidget(`${widgetPrefix}upload_section`)}
                className="absolute top-3 right-3 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide CSV upload widget"
                title="Hide widget"
              >
                ×
              </button>
            </WidgetCloseGate>

            <div>
              <h3 className="text-xl font-bold text-slate-900">Upload Attendance CSV</h3>
              <p className="mt-1 text-sm text-slate-600">
                Upload the CSV from your fingerprint machine or the template below. Check the file first, then save it.
                After saving, you can create the pay sheets for that month.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <p className="mb-2 font-semibold text-slate-900">Accepted columns</p>
                <ul className="space-y-1 text-xs">
                  <li><span className="font-semibold">Employee code</span> (required) – employee_code or Employee_ID. Must match the employee code (e.g. EMP0001).</li>
                  <li><span className="font-semibold">Date</span> (required) – 2026-11-09 or 09/11/2026 (day / month / year).</li>
                  <li><span className="font-semibold">In / Out time</span> – in_time / Check_In and out_time / Check_Out: 08:30, 08:30:00 or 8:30 AM.</li>
                  <li><span className="font-semibold">Status</span> – present, late, half day or absent. Empty = present if there is an in time.</li>
                  <li><span className="font-semibold">Notes</span> – optional. Other columns (name, device, total hours) are ignored.</li>
                </ul>
              </div>
              <div className="rounded-lg border border-cyan-100 bg-cyan-50/60 p-4 text-xs text-cyan-900">
                <p className="mb-2 text-sm font-semibold">Good to know</p>
                <ul className="list-disc space-y-1 pl-4">
                  <li>Uploading the same employee and date again <span className="font-semibold">updates</span> that day. Nothing is doubled, so you can upload a corrected file.</li>
                  <li>Night shift: an out time earlier than the in time is the next morning (22:00 → 06:00 = 8 hours).</li>
                  <li>Future dates and unknown employee codes are not saved. They are listed as errors.</li>
                  <li>Pay sheets: late day = full day, half day = half a day.</li>
                </ul>
                <button
                  type="button"
                  onClick={downloadCsvTemplate}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-cyan-300 bg-white px-3 py-1.5 text-xs font-semibold text-cyan-800 hover:bg-cyan-50"
                >
                  Download CSV template
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-lg border border-dashed border-slate-300 p-4 sm:flex-row sm:items-center">
              <label className="flex flex-1 cursor-pointer items-center gap-3 text-sm text-slate-600">
                <span className="rounded-md bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-100">Choose CSV file</span>
                <span className="truncate">{csvFile ? `${csvFile.name} (${Math.max(1, Math.round(csvFile.size / 1024))} KB)` : 'No file selected'}</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    setCsvFile(e.target.files?.[0] || null);
                    setUploadResult(null);
                    setPayrollRuns({});
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCsvUpload(true)}
                  disabled={!csvFile || loading}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? 'Please wait…' : 'Check file'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCsvUpload(false)}
                  disabled={!csvFile || loading}
                  className="rounded-md bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? 'Please wait…' : 'Upload & save'}
                </button>
              </div>
            </div>

            {uploadResult && (
              <div className={`rounded-lg border p-4 ${uploadResult.check_only ? 'border-amber-200 bg-amber-50/60' : 'border-emerald-200 bg-emerald-50/60'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className={`font-semibold ${uploadResult.check_only ? 'text-amber-900' : 'text-emerald-900'}`}>
                    {uploadResult.check_only ? 'Check result – nothing saved yet' : 'Upload result – saved'}
                  </h4>
                  {uploadResult.check_only && uploadResult.created_records + uploadResult.updated_records > 0 && (
                    <button
                      type="button"
                      onClick={() => handleCsvUpload(false)}
                      disabled={loading}
                      className="rounded-md bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-800 disabled:opacity-50"
                    >
                      Looks good – save it
                    </button>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {[
                    { label: uploadResult.check_only ? 'Will be added' : 'Added', value: uploadResult.created_records, tone: 'text-emerald-700' },
                    { label: uploadResult.check_only ? 'Will be updated' : 'Updated', value: uploadResult.updated_records, tone: 'text-cyan-700' },
                    { label: 'Already the same', value: uploadResult.unchanged_records, tone: 'text-slate-700' },
                    { label: 'Blank rows skipped', value: uploadResult.skipped_rows, tone: 'text-slate-500' },
                    { label: 'Rows with errors', value: uploadResult.error_rows, tone: uploadResult.error_rows > 0 ? 'text-rose-700' : 'text-slate-500' },
                  ].map((box) => (
                    <div key={box.label} className="rounded-md border border-white bg-white/80 px-3 py-2">
                      <p className="text-[11px] font-semibold text-slate-500">{box.label}</p>
                      <p className={`text-lg font-bold ${box.tone}`}>{box.value ?? 0}</p>
                    </div>
                  ))}
                </div>

                {uploadResult.columns_used && Object.keys(uploadResult.columns_used).length > 0 && (
                  <p className="mt-2 text-xs text-slate-600">
                    Columns used:{' '}
                    {Object.entries(uploadResult.columns_used).map(([field, column]) => `${column} → ${field.replace('_', ' ')}`).join(' · ')}
                  </p>
                )}

                {uploadResult.errors.length > 0 && (
                  <div className="mt-3 rounded-md border border-rose-200 bg-white p-3">
                    <p className="text-sm font-semibold text-rose-700">Rows not saved – please fix and upload again:</p>
                    <ul className="mt-1 max-h-48 list-inside list-disc overflow-y-auto text-xs text-rose-700">
                      {uploadResult.errors.map((error, index) => (
                        <li key={index}>{error}</li>
                      ))}
                    </ul>
                    {uploadResult.error_rows > uploadResult.errors.length && (
                      <p className="mt-1 text-xs text-rose-600">…and {uploadResult.error_rows - uploadResult.errors.length} more.</p>
                    )}
                  </div>
                )}

                {uploadResult.months.length > 0 && (
                  <div className="mt-4">
                    <p className="text-sm font-semibold text-slate-900">
                      {uploadResult.check_only ? 'Months in this file' : 'Pay sheets for the uploaded months'}
                    </p>
                    <div className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-white">
                      <table className="min-w-full text-left text-sm text-slate-700">
                        <thead className="bg-slate-50 text-xs text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Month</th>
                            <th className="px-3 py-2 font-semibold">Branch</th>
                            <th className="px-3 py-2 text-right font-semibold">Employees</th>
                            <th className="px-3 py-2 text-right font-semibold">Days</th>
                            <th className="px-3 py-2 font-semibold">Pay sheets</th>
                          </tr>
                        </thead>
                        <tbody>
                          {uploadResult.months.map((month) => {
                            const key = `${month.month_year}|${month.branch_id}`;
                            const run = payrollRuns[key];
                            return (
                              <tr key={key} className="border-t border-slate-100 align-top">
                                <td className="whitespace-nowrap px-3 py-2 font-medium">{formatMonthLabel(month.month_year)}</td>
                                <td className="px-3 py-2">{month.branch_name}</td>
                                <td className="px-3 py-2 text-right">{month.employees}</td>
                                <td className="px-3 py-2 text-right">{month.rows}</td>
                                <td className="px-3 py-2">
                                  {uploadResult.check_only ? (
                                    <span className="text-xs text-slate-500">Save the file first</span>
                                  ) : (
                                    <div className="space-y-1">
                                      <button
                                        type="button"
                                        onClick={() => generatePaySheets(month)}
                                        disabled={run?.loading}
                                        className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                      >
                                        {run?.loading ? 'Working…' : run?.message ? 'Update again' : 'Create / update pay sheets'}
                                      </button>
                                      {run?.message && (
                                        <p className="text-xs text-emerald-800">
                                          {run.message}{' '}
                                          <button
                                            type="button"
                                            onClick={() => router.push('/dashboard/hrm/payroll')}
                                            className="font-semibold text-cyan-700 underline"
                                          >
                                            Open Payroll
                                          </button>
                                        </p>
                                      )}
                                      {run?.error && <p className="text-xs text-rose-700">{run.error}</p>}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'history' && !hiddenWidgetKeys.includes(`${widgetPrefix}history_section`) && (
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-8 relative">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => hideWidget(`${widgetPrefix}history_section`)}
                className="absolute top-3 right-3 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide attendance history widget"
                title="Hide widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <h3 className="text-2xl font-bold text-gray-900 mb-4">Attendance History</h3>
            <div className="mb-6 flex flex-col md:flex-row gap-4">
              <select
                value={selectedEmployee?.id || ''}
                onChange={(e) => {
                  const emp = employees.find(emp => emp.id === parseInt(e.target.value));
                  setSelectedEmployee(emp || null);
                }}
                className="px-4 py-2 rounded-md border border-slate-200 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-cyan-600"
              >
                <option value="">Select Employee</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employee_code} - {emp.first_name} {emp.last_name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-4 py-2 rounded-md border border-slate-200 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-cyan-600"
                placeholder="Start Date"
              />
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-4 py-2 rounded-md border border-slate-200 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-cyan-600"
                placeholder="End Date"
              />
              <button
                onClick={fetchAttendanceHistory}
                disabled={!selectedEmployee || loading}
                className="px-6 py-2 bg-cyan-700 text-white rounded-md font-medium hover:bg-cyan-800 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'Loading...' : 'View History'}
              </button>
            </div>
            {attendanceHistory.length > 0 && (
              <div className="overflow-x-auto">
                {showAnyHistoryColumn ? (
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      {showHistoryDateCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Date</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}history_col_date`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showHistoryInCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>In Time</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}history_col_in`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showHistoryOutCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Out Time</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}history_col_out`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showHistoryStatusCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Status</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}history_col_status`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showHistoryHoursCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Work Hours</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}history_col_hours`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                      {showHistoryNotesCol && <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider"><div className="flex items-center gap-2"><span>Notes</span><WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}history_col_notes`)} className="h-5 w-5 rounded-full border border-slate-200 bg-white text-gray-600 hover:text-rose-600">×</button></WidgetCloseGate></div></th>}
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-200">
                    {attendanceHistory.map((record) => (
                      <tr key={record.id} className="hover:bg-white">
                        {showHistoryDateCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{record.date}</td>}
                        {showHistoryInCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{record.in_time || '-'}</td>}
                        {showHistoryOutCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{record.out_time || '-'}</td>}
                        {showHistoryStatusCol && <td className="px-6 py-4 whitespace-nowrap text-sm">
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${ record.status === 'present' ? 'bg-green-100 text-green-800' : record.status === 'absent' ? 'bg-red-100 text-red-800' : record.status === 'late' ? 'bg-yellow-100 text-yellow-800' : 'bg-blue-100 text-blue-800' }`}>
                            {record.status.replace('_', ' ').toUpperCase()}
                          </span>
                        </td>}
                        {showHistoryHoursCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{record.work_hours || '-'}</td>}
                        {showHistoryNotesCol && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{record.notes || '-'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                ) : (
                  <div className="py-12 text-center text-sm text-gray-500">All history table columns are hidden.</div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'machine' && !hiddenWidgetKeys.includes(`${widgetPrefix}fingerprint_section`) && (
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-8 relative">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => hideWidget(`${widgetPrefix}fingerprint_section`)}
                className="absolute top-3 right-3 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide fingerprint config widget"
                title="Hide widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <h3 className="text-2xl font-bold text-gray-900 mb-2">Fingerprint Machine Configuration</h3>
            <p className="text-gray-600 mb-6">
              Connect attendance with your fingerprint machine over the same network. Configure machine access, then run sync.
            </p>

            {fingerprintLoading ? (
              <div className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">
                Loading machine configuration...
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="flex items-center gap-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={fingerprintConfig.enabled}
                      onChange={(e) => setFingerprintConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
                    />
                    <span className="text-sm font-medium text-orange-800">Enable fingerprint sync</span>
                  </label>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Machine Base URL</label>
                    <input
                      type="text"
                      value={fingerprintConfig.baseUrl}
                      onChange={(e) => setFingerprintConfig((prev) => ({ ...prev, baseUrl: e.target.value }))}
                      placeholder="http://192.168.1.50:8080"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Logs Endpoint</label>
                    <input
                      type="text"
                      value={fingerprintConfig.logsEndpoint}
                      onChange={(e) => setFingerprintConfig((prev) => ({ ...prev, logsEndpoint: e.target.value }))}
                      placeholder="/logs"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">API Key (optional)</label>
                    <input
                      type="text"
                      value={fingerprintConfig.apiKey}
                      onChange={(e) => setFingerprintConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Device ID (optional)</label>
                    <input
                      type="text"
                      value={fingerprintConfig.deviceId}
                      onChange={(e) => setFingerprintConfig((prev) => ({ ...prev, deviceId: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Timeout (seconds)</label>
                    <input
                      type="number"
                      min={3}
                      max={60}
                      value={fingerprintConfig.requestTimeout}
                      onChange={(e) =>
                        setFingerprintConfig((prev) => ({ ...prev, requestTimeout: Number(e.target.value || 10) }))
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                    />
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    onClick={saveFingerprintConfig}
                    disabled={fingerprintSaving}
                    className="px-6 py-2 bg-cyan-700 text-white rounded-md font-medium hover:bg-cyan-800 transition disabled:opacity-50"
                  >
                    {fingerprintSaving ? 'Saving...' : 'Save Configuration'}
                  </button>
                </div>

                <div className="mt-8 rounded-lg border border-orange-200 bg-orange-50/60 p-5">
                  <h4 className="text-lg font-semibold text-gray-900 mb-3">Sync Logs</h4>
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Sync Date</label>
                      <input
                        type="date"
                        value={fingerprintSyncDate}
                        onChange={(e) => setFingerprintSyncDate(e.target.value)}
                        className="px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                      />
                    </div>
                    <button
                      onClick={syncFingerprintLogs}
                      disabled={fingerprintSyncing}
                      className="px-6 py-2 bg-emerald-500 text-white rounded-md font-medium hover:bg-emerald-600 transition disabled:opacity-50"
                    >
                      {fingerprintSyncing ? 'Syncing...' : 'Sync from Machine'}
                    </button>
                  </div>

                  {fingerprintSyncResult && (
                    <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm">
                      <p className="text-emerald-800 font-semibold">Sync Result</p>
                      <p className="text-emerald-700">Created: {fingerprintSyncResult.created_records || 0}</p>
                      <p className="text-emerald-700">Updated: {fingerprintSyncResult.updated_records || 0}</p>
                      <p className="text-amber-700">Skipped: {fingerprintSyncResult.skipped_records || 0}</p>
                      {fingerprintSyncResult.errors && fingerprintSyncResult.errors.length > 0 && (
                        <div className="mt-2">
                          <p className="text-red-700 font-semibold">Errors:</p>
                          <ul className="list-disc list-inside text-red-600">
                            {fingerprintSyncResult.errors.map((error, index) => (
                              <li key={index}>{error}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Feedback Modal */}
      {noticeModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center text-white text-lg font-bold ${ noticeModal.tone === 'success' ? 'bg-green-500' : noticeModal.tone === 'error' ? 'bg-red-500' : 'bg-cyan-700' }`}>
                  {noticeModal.tone === 'success' ? '✓' : noticeModal.tone === 'error' ? '!' : 'i'}
                </div>
                <h3 className="text-xl font-bold text-gray-900">{noticeModal.title}</h3>
              </div>
              <p className="text-gray-700 leading-relaxed">{noticeModal.message}</p>
              <div className="flex justify-end mt-6">
                <button
                  type="button"
                  onClick={() => setNoticeModal(null)}
                  className="px-5 py-2 bg-cyan-700 text-white rounded-lg hover:bg-cyan-800 transition-colors"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Attendance Marking Modal */}
      {showMarkModal && markingEmployee && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
            <div className="p-6">
              <h3 className="text-xl font-bold text-gray-900 mb-4">
                Mark Attendance for {markingEmployee.first_name} {markingEmployee.last_name}
              </h3>
              <form onSubmit={handleMarkSubmit}>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Attendance Date
                    </label>
                    <input
                      type="date"
                      value={selectedMarkDate}
                      onChange={(e) => setSelectedMarkDate(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Status
                    </label>
                    <select
                      value={markStatus}
                      onChange={(e) => setMarkStatus(e.target.value as 'present' | 'absent' | 'late' | 'half_day')}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                      required
                    >
                      <option value="present">Present</option>
                      <option value="absent">Absent</option>
                      <option value="late">Late</option>
                      <option value="half_day">Half Day</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      In Time
                    </label>
                    <input
                      type="time"
                      value={markInTime}
                      onChange={(e) => setMarkInTime(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Notes (Optional)
                    </label>
                    <textarea
                      value={markNotes}
                      onChange={(e) => setMarkNotes(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 placeholder:text-gray-500 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                      placeholder="Add any additional notes..."
                    />
                  </div>
                </div>
                <div className="flex justify-end space-x-3 mt-6">
                  <button
                    type="button"
                    onClick={() => setShowMarkModal(false)}
                    className="px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-6 py-2 bg-cyan-700 text-white rounded-lg hover:bg-cyan-800 transition-colors disabled:opacity-50"
                  >
                    {loading ? 'Marking...' : 'Mark Attendance'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Mark Out Modal */}
      {showMarkOutModal && markingOutAttendance && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
            <div className="p-6">
              <h3 className="text-xl font-bold text-gray-900 mb-4">
                Mark Out for {markingOutAttendance.employee.first_name} {markingOutAttendance.employee.last_name}
              </h3>
              <form onSubmit={handleMarkOutSubmit}>
                <div className="space-y-4">
                  <div className="bg-gray-50 p-3 rounded-lg">
                    <p className="text-sm text-gray-600">
                      <strong>In Time:</strong> {markingOutAttendance.in_time || 'Not set'}
                    </p>
                    <p className="text-sm text-gray-600">
                      <strong>Status:</strong> {markingOutAttendance.status.replace('_', ' ').toUpperCase()}
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Out Time *
                    </label>
                    <input
                      type="time"
                      value={markOutTimeInput}
                      onChange={(e) => setMarkOutTimeInput(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Notes (Optional)
                    </label>
                    <textarea
                      value={markOutNotes}
                      onChange={(e) => setMarkOutNotes(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 placeholder:text-gray-500 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                      placeholder="Add any additional notes..."
                    />
                  </div>
                </div>
                <div className="flex justify-end space-x-3 mt-6">
                  <button
                    type="button"
                    onClick={() => setShowMarkOutModal(false)}
                    className="px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading || !markOutTimeInput}
                    className="px-6 py-2 bg-purple-500 text-white rounded-lg hover:bg-purple-600 transition-colors disabled:opacity-50"
                  >
                    {loading ? 'Marking Out...' : 'Mark Out'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
