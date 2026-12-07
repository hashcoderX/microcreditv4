'use client';


import HrmPageHeader, { hrmPrimaryButton, hrmSecondaryButton } from '@/app/components/hrm/HrmPageHeader';
import { Briefcase, CalendarClock, Download, Eye, FileSignature, FileText, GraduationCap, Pencil, Trash2, Upload, UserCheck, UserPlus, UserRound, X } from 'lucide-react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { getApiBaseUrl, getBackendOrigin } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';

interface Candidate {
  id: number;
  candidate_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string;
  position_applied: string;
  status: 'applied' | 'shortlisted' | 'interviewed' | 'selected' | 'rejected' | 'hired';
  interview_date?: string;
  interview_time?: string;
  interview_notes?: string;
  interviewers?: { id: number; first_name: string; last_name: string; employee_code?: string }[];
  joining_date?: string;
  expected_salary?: number;
  offered_salary?: number;
  cv_path?: string;
  photo_path?: string;
  photo_url?: string;
  appointment_letter_path?: string;
  notes?: string;
}

interface Department {
  id: number;
  name: string;
}

interface Designation {
  id: number;
  name: string;
}

interface Branch {
  id: number;
  name: string;
}

interface CandidateDocument {
  id: number;
  type: string;
  file_path: string;
  original_name?: string;
  notes?: string;
  created_at?: string;
}

interface CandidateEducation {
  id: number;
  institution: string;
  degree?: string;
  field_of_study?: string;
  start_date?: string;
  end_date?: string;
  grade?: string;
  description?: string;
}

interface CandidateExperience {
  id: number;
  company: string;
  role: string;
  start_date?: string;
  end_date?: string;
  is_current?: boolean;
  responsibilities?: string;
  achievements?: string;
}

interface Interview {
  id: number;
  interview_date: string;
  interview_time: string;
  interview_notes?: string;
  score?: number | null;
  result?: 'pending' | 'pass' | 'fail';
  interviewers?: { id: number; first_name: string; last_name: string; employee_code?: string }[];
}

type CandidateFull = Candidate & {
  documents?: CandidateDocument[];
  educations?: CandidateEducation[];
  experiences?: CandidateExperience[];
  interviews?: Interview[];
};

type CandidateStatus = 'applied' | 'shortlisted' | 'interviewed' | 'selected' | 'rejected' | 'hired';

const CANDIDATE_STATUS_OPTIONS: Array<{ value: CandidateStatus; label: string; selectedClass: string }> = [
  { value: 'applied', label: 'Applied', selectedClass: 'border-slate-500 bg-slate-100 text-slate-900 ring-2 ring-slate-500/20' },
  { value: 'shortlisted', label: 'Shortlisted', selectedClass: 'border-sky-500 bg-sky-50 text-sky-900 ring-2 ring-sky-500/20' },
  { value: 'interviewed', label: 'Interviewed', selectedClass: 'border-indigo-500 bg-indigo-50 text-indigo-900 ring-2 ring-indigo-500/20' },
  { value: 'selected', label: 'Selected', selectedClass: 'border-emerald-500 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20' },
  { value: 'rejected', label: 'Rejected', selectedClass: 'border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20' },
  { value: 'hired', label: 'Hired', selectedClass: 'border-cyan-600 bg-cyan-50 text-cyan-900 ring-2 ring-cyan-600/20' },
];

const candidateInputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20';

function CandidateFieldLabel({ children, required = false }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="mb-1.5 block text-sm font-medium text-slate-700">
      {children}
      {required && <span className="ml-0.5 text-rose-600">*</span>}
    </label>
  );
}

function CandidateFormSection({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700">{icon}</div>
        <div>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <p className="text-xs text-slate-500">{description}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function CandidateFilePicker({
  accept,
  file,
  onChange,
  emptyTitle,
  emptyHint,
  currentNote,
}: {
  accept: string;
  file: File | null;
  onChange: (file: File | null) => void;
  emptyTitle: string;
  emptyHint: string;
  currentNote?: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <label className="flex min-h-[72px] flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-center text-xs text-slate-500 transition hover:border-cyan-400 hover:bg-cyan-50/40">
          <Upload className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <span className="max-w-full truncate font-medium text-slate-700">{file ? file.name : emptyTitle}</span>
          <span>{file ? `${(file.size / 1024).toFixed(0)} KB · click to change` : emptyHint}</span>
          <input
            type="file"
            accept={accept}
            onChange={(e) => {
              onChange(e.target.files?.[0] || null);
              e.target.value = '';
            }}
            className="sr-only"
          />
        </label>
        {file && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            aria-label="Remove selected file"
            title="Remove selected file"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {currentNote && !file && <p className="mt-1 text-xs text-slate-500">{currentNote}</p>}
    </div>
  );
}

export default function Candidates() {
  const [token, setToken] = useState('');
  const apiBase = getApiBaseUrl();
  const backendOrigin = getBackendOrigin();
  const widgetPrefix = 'hrm_candidates_widget_';
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employeesOptions, setEmployeesOptions] = useState<Array<{id:number; first_name:string; last_name:string; employee_code?:string}>>([]);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showConvertForm, setShowConvertForm] = useState(false);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [showEduModal, setShowEduModal] = useState(false);
  const [showExpModal, setShowExpModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showInterviewModal, setShowInterviewModal] = useState(false);
  const [upcomingInterviews, setUpcomingInterviews] = useState<Interview[]>([]);
  const [editingCandidate, setEditingCandidate] = useState<Candidate | null>(null);
  const [convertingCandidate, setConvertingCandidate] = useState<Candidate | null>(null);
  const [activeCandidate, setActiveCandidate] = useState<Candidate | null>(null);
  const [profileCandidate, setProfileCandidate] = useState<CandidateFull | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const router = useRouter();

  // Form fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [positionApplied, setPositionApplied] = useState('');
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [expectedSalary, setExpectedSalary] = useState('');
  const [notes, setNotes] = useState('');

  // Edit fields
  const [status, setStatus] = useState<'applied' | 'shortlisted' | 'interviewed' | 'selected' | 'rejected' | 'hired'>('applied');
  const [interviewDate, setInterviewDate] = useState('');
  const [interviewTime, setInterviewTime] = useState('');
  const [interviewNotes, setInterviewNotes] = useState('');
  const [selectedInterviewers, setSelectedInterviewers] = useState<number[]>([]);
  const [joiningDate, setJoiningDate] = useState('');
  const [offeredSalary, setOfferedSalary] = useState('');

  // Convert to employee fields
  const [convertDepartmentId, setConvertDepartmentId] = useState('');
  const [convertDesignationId, setConvertDesignationId] = useState('');
  const [convertBranchId, setConvertBranchId] = useState('');
  const [convertBasicSalary, setConvertBasicSalary] = useState('');
  const [convertCommission, setConvertCommission] = useState('');
  const [convertCommissionBase, setConvertCommissionBase] = useState<'company_profit' | 'own_business' | ''>('');
  const [convertJoinDate, setConvertJoinDate] = useState('');

  // Documents state
  const [documents, setDocuments] = useState<CandidateDocument[]>([]);
  const [docType, setDocType] = useState('cv');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docNotes, setDocNotes] = useState('');

  // Education state
  const [educations, setEducations] = useState<CandidateEducation[]>([]);
  const [eduInstitution, setEduInstitution] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');
  const [eduStart, setEduStart] = useState('');
  const [eduEnd, setEduEnd] = useState('');
  const [eduGrade, setEduGrade] = useState('');
  const [eduDescription, setEduDescription] = useState('');

  // Experience state
  const [experiences, setExperiences] = useState<CandidateExperience[]>([]);
  const [expCompany, setExpCompany] = useState('');
  const [expRole, setExpRole] = useState('');
  const [expStart, setExpStart] = useState('');
  const [expEnd, setExpEnd] = useState('');
  const [expCurrent, setExpCurrent] = useState(false);
  const [expResp, setExpResp] = useState('');
  const [expAch, setExpAch] = useState('');

  // Actions menu state
  const [openMenuFor, setOpenMenuFor] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Notification modal state
  const [showNotice, setShowNotice] = useState(false);
  const [noticeType, setNoticeType] = useState<'success' | 'error' | 'info'>('info');
  const [noticeTitle, setNoticeTitle] = useState<string>('');
  const [noticeMessage, setNoticeMessage] = useState<string>('');
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<string[]>([]);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);

  const showSuccess = (message: string, title = 'Success') => {
    setNoticeType('success');
    setNoticeTitle(title);
    setNoticeMessage(message);
    setShowNotice(true);
  };
  const showError = (message: string, title = 'Error') => {
    setNoticeType('error');
    setNoticeTitle(title);
    setNoticeMessage(message);
    setShowNotice(true);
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
    const handleClickOutside = (e: MouseEvent) => {
      if (openMenuFor && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuFor(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuFor(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuFor]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      setApiError(null);
      fetchCandidates(storedToken);
      fetchDepartments(storedToken);
      fetchDesignations(storedToken);
      fetchBranches(storedToken);
      fetchEmployees(storedToken);
      fetchUpcomingInterviews(storedToken);
      fetchWidgetPreferences(storedToken);
    }
  }, [router, fetchWidgetPreferences]);

  const fetchCandidates = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${apiBase}/hr/candidates`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setCandidates(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching candidates:', err?.response?.status, err?.response?.data || err?.message);
      setApiError(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        `Failed to fetch candidates (${err?.response?.status || 'network error'})`
      );
    }
  };

  const openProfile = async (candidate: Candidate) => {
    try {
      setProfileLoading(true);
      setShowProfileModal(true);
      const res = await axios.get(`${apiBase}/hr/candidates/${candidate.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setProfileCandidate(res.data as CandidateFull);
      setActiveCandidate(candidate);
    } catch (err: any) {
      console.error('Error loading candidate profile', err?.response?.data || err?.message);
      showError('Failed to load candidate profile');
      setShowProfileModal(false);
    } finally {
      setProfileLoading(false);
    }
  };

  const fetchUpcomingInterviews = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const res = await axios.get(`${apiBase}/hr/interviews/upcoming`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setUpcomingInterviews(res.data || []);
    } catch (err: any) {
      console.error('Failed to load upcoming interviews', err?.response?.data || err?.message);
    }
  };

  const fetchDepartments = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${apiBase}/hr/departments`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setDepartments(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching departments:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const fetchDesignations = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${apiBase}/hr/designations`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setDesignations(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching designations:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const fetchBranches = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${apiBase}/companies`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setBranches(response.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching branches:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const fetchEmployees = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${apiBase}/hr/employees`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const items = (response.data.data || response.data || []).map((e: any) => ({
        id: e.id,
        first_name: e.first_name,
        last_name: e.last_name,
        employee_code: e.employee_code,
      }));
      setEmployeesOptions(items);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching employees:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const openScheduleInterview = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setInterviewDate('');
    setInterviewTime('');
    setInterviewNotes('');
    // Optionally preselect existing candidate-level interviewers
    setSelectedInterviewers((candidate.interviewers || []).map(i => i.id));
    setShowInterviewModal(true);
  };

  const handleScheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;
    try {
      const payload = {
        interview_date: interviewDate,
        interview_time: interviewTime,
        interview_notes: interviewNotes || undefined,
        notes: interviewNotes || undefined,
        interviewer_ids: selectedInterviewers,
        interviewers: selectedInterviewers,
      };
      await axios.post(
        `${apiBase}/hr/candidates/${activeCandidate.id}/interviews`,
        payload,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' } }
      );
      setShowInterviewModal(false);
      fetchCandidates();
      if (profileCandidate && profileCandidate.id === activeCandidate.id) {
        // Refresh profile to show new interview
        openProfile(activeCandidate);
      }
      fetchUpcomingInterviews();
    } catch (err: any) {
      console.error('Schedule interview failed', err);
      console.error('Schedule interview error details:', err?.response?.status, err?.response?.data, err?.message);
      showError('Failed to schedule interview');
    }
  };

  const openDocs = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setShowDocsModal(true);
    try {
      const res = await axios.get(`${apiBase}/hr/candidates/${candidate.id}/documents`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setDocuments(res.data || []);
    } catch (err: any) {
      console.error('Error loading documents', err?.response?.data || err?.message);
    }
  };

  const uploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate || !docFile) return;
    try {
      const fd = new FormData();
      fd.append('type', docType);
      fd.append('file', docFile);
      if (docNotes) fd.append('notes', docNotes);
      await axios.post(`${apiBase}/hr/candidates/${activeCandidate.id}/documents`, fd, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
      });
      // refresh
      openDocs(activeCandidate);
      setDocFile(null);
      setDocNotes('');
    } catch (err: any) {
      console.error('Upload failed', err?.response?.data || err?.message);
      showError('Failed to upload document');
    }
  };

  const deleteDocument = async (doc: CandidateDocument) => {
    if (!activeCandidate) return;
    if (!confirm('Delete this document?')) return;
    try {
      await axios.delete(`${apiBase}/hr/candidates/${activeCandidate.id}/documents/${doc.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err: any) {
      console.error('Delete failed', err?.response?.data || err?.message);
    }
  };

  const downloadDocument = async (doc: CandidateDocument) => {
    if (!activeCandidate) return;
    try {
      const response = await axios.get(
        `${apiBase}/hr/candidates/${activeCandidate.id}/documents/${doc.id}/download`,
        { headers: { Authorization: `Bearer ${token}` }, responseType: 'blob' }
      );
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', doc.original_name || 'document');
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
    } catch (err: any) {
      console.error('Download failed', err?.response?.data || err?.message);
    }
  };

  const openEducations = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setShowEduModal(true);
    try {
      const res = await axios.get(`${apiBase}/hr/candidates/${candidate.id}/educations`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setEducations(res.data || []);
    } catch (err: any) {
      console.error('Error loading educations', err?.response?.data || err?.message);
    }
  };

  const addEducation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;
    try {
      const payload = {
        institution: eduInstitution,
        degree: eduDegree || undefined,
        field_of_study: eduField || undefined,
        start_date: eduStart || undefined,
        end_date: eduEnd || undefined,
        grade: eduGrade || undefined,
        description: eduDescription || undefined,
      };
      const res = await axios.post(`${apiBase}/hr/candidates/${activeCandidate.id}/educations`, payload, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setEducations((prev) => [res.data, ...prev]);
      setEduInstitution('');
      setEduDegree('');
      setEduField('');
      setEduStart('');
      setEduEnd('');
      setEduGrade('');
      setEduDescription('');
    } catch (err: any) {
      console.error('Add education failed', err?.response?.data || err?.message);
      showError('Failed to add education');
    }
  };

  const removeEducation = async (edu: CandidateEducation) => {
    if (!activeCandidate) return;
    if (!confirm('Remove this education?')) return;
    try {
      await axios.delete(`${apiBase}/hr/candidates/${activeCandidate.id}/educations/${edu.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setEducations((prev) => prev.filter((e) => e.id !== edu.id));
    } catch (err: any) {
      console.error('Remove education failed', err?.response?.data || err?.message);
    }
  };

  const openExperiences = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setShowExpModal(true);
    try {
      const res = await axios.get(`${apiBase}/hr/candidates/${candidate.id}/experiences`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setExperiences(res.data || []);
    } catch (err: any) {
      console.error('Error loading experiences', err?.response?.data || err?.message);
    }
  };

  const addExperience = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;
    try {
      const payload = {
        company: expCompany,
        role: expRole,
        start_date: expStart || undefined,
        end_date: expEnd || undefined,
        is_current: expCurrent,
        responsibilities: expResp || undefined,
        achievements: expAch || undefined,
      };
      const res = await axios.post(`${apiBase}/hr/candidates/${activeCandidate.id}/experiences`, payload, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setExperiences((prev) => [res.data, ...prev]);
      setExpCompany('');
      setExpRole('');
      setExpStart('');
      setExpEnd('');
      setExpCurrent(false);
      setExpResp('');
      setExpAch('');
    } catch (err: any) {
      console.error('Add experience failed', err?.response?.data || err?.message);
      showError('Failed to add experience');
    }
  };

  const removeExperience = async (exp: CandidateExperience) => {
    if (!activeCandidate) return;
    if (!confirm('Remove this experience?')) return;
    try {
      await axios.delete(`${apiBase}/hr/candidates/${activeCandidate.id}/experiences/${exp.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setExperiences((prev) => prev.filter((e) => e.id !== exp.id));
    } catch (err: any) {
      console.error('Remove experience failed', err?.response?.data || err?.message);
    }
  };

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setPositionApplied('');
    setCvFile(null);
    setPhotoFile(null);
    setExpectedSalary('');
    setNotes('');
    setEditingCandidate(null);
  };

  const resetEditForm = () => {
    setStatus('applied');
    setInterviewDate('');
    setInterviewTime('');
    setInterviewNotes('');
    setJoiningDate('');
    setOfferedSalary('');
  };

  const resetConvertForm = () => {
    setConvertDepartmentId('');
    setConvertDesignationId('');
    setConvertBranchId('');
    setConvertBasicSalary('');
    setConvertCommission('');
    setConvertCommissionBase('');
    setConvertJoinDate('');
    setConvertingCandidate(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const formData = new FormData();
    formData.append('first_name', firstName);
    formData.append('last_name', lastName);
    formData.append('email', email);
    formData.append('phone', phone);
    formData.append('address', address);
    formData.append('position_applied', positionApplied);
    if (cvFile) {
      formData.append('cv_file', cvFile);
    }
    if (photoFile) {
      formData.append('photo', photoFile);
    }
    if (expectedSalary) {
      formData.append('expected_salary', expectedSalary);
    }
    if (notes) {
      formData.append('notes', notes);
    }

    try {
      if (editingCandidate) {
        formData.append('_method', 'PUT');
        await axios.post(`${apiBase}/hr/candidates/${editingCandidate.id}`, formData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data',
          },
        });
      } else {
        await axios.post(`${apiBase}/hr/candidates`, formData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data',
          },
        });
      }
      fetchCandidates();
      setShowForm(false);
      resetForm();
    } catch (error) {
      console.error('Error saving candidate:', error);
      showError('Failed to save candidate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (candidate: Candidate) => {
    setEditingCandidate(candidate);
    setFirstName(candidate.first_name);
    setLastName(candidate.last_name);
    setEmail(candidate.email);
    setPhone(candidate.phone);
    setAddress(candidate.address);
    setPositionApplied(candidate.position_applied);
    setExpectedSalary(candidate.expected_salary ? candidate.expected_salary.toString() : '');
    setNotes(candidate.notes || '');
    setStatus(candidate.status);
    setInterviewDate(candidate.interview_date || '');
    setInterviewTime(candidate.interview_time || '');
    setInterviewNotes(candidate.interview_notes || '');
    setJoiningDate(candidate.joining_date || '');
    setOfferedSalary(candidate.offered_salary ? candidate.offered_salary.toString() : '');
    setShowForm(true);
  };

  const handleUpdateStatus = async (candidateId: number, newStatus: string) => {
    try {
      await axios.put(`${apiBase}/hr/candidates/${candidateId}`, {
        status: newStatus,
      }, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
    } catch (error) {
      const err: any = error;
      console.error('Error updating status:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to update status. Please try again.');
    }
  };

  const handleGenerateAppointmentLetter = async (candidate: Candidate) => {
    try {
      await axios.post(`${apiBase}/hr/candidates/${candidate.id}/generate-appointment-letter`, {}, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
      showSuccess('Appointment letter generated successfully!');
    } catch (error) {
      const err: any = error;
      console.error('Error generating appointment letter:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to generate appointment letter. Please try again.');
    }
  };

  const handleConvertToEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingCandidate) return;

    setLoading(true);

    const convertData = {
      department_id: parseInt(convertDepartmentId),
      designation_id: parseInt(convertDesignationId),
      branch_id: parseInt(convertBranchId),
      basic_salary: parseFloat(convertBasicSalary),
      commission: convertCommission ? parseFloat(convertCommission) : undefined,
      commission_base: convertCommissionBase || undefined,
      join_date: convertJoinDate,
    };

    try {
      await axios.post(`${apiBase}/hr/candidates/${convertingCandidate.id}/convert-to-employee`, convertData, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
      setShowConvertForm(false);
      resetConvertForm();
      showSuccess('Candidate successfully converted to employee!');
    } catch (error) {
      const err: any = error;
      console.error('Error converting candidate:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to convert candidate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Are you sure you want to delete this candidate?')) return;

    try {
      await axios.delete(`${apiBase}/hr/candidates/${id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
    } catch (error) {
      const err: any = error;
      console.error('Error deleting candidate:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to delete candidate. Please try again.');
    }
  };

  const downloadCv = async (candidate: Candidate) => {
    try {
      const response = await axios.get(`${apiBase}/hr/candidates/${candidate.id}/download-cv`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `CV_${candidate.candidate_code}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Error downloading CV:', error);
      showError('Failed to download CV. Please try again.');
    }
  };

  const downloadAppointmentLetter = async (candidate: Candidate) => {
    try {
      const response = await axios.get(`${apiBase}/hr/candidates/${candidate.id}/download-appointment-letter`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Appointment_Letter_${candidate.candidate_code}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Error downloading appointment letter:', error);
      showError('Failed to download appointment letter. Please try again.');
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'applied': return 'bg-gray-100 text-gray-800';
      case 'shortlisted': return 'bg-blue-100 text-blue-800';
      case 'interviewed': return 'bg-yellow-100 text-yellow-800';
      case 'selected': return 'bg-green-100 text-green-800';
      case 'hired': return 'bg-purple-100 text-purple-800';
      case 'rejected': return 'bg-red-100 text-red-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };
  const showCodeColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_code`);
  const showNameColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_name`);
  const showEmailColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_email`);
  const showPhoneColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_phone`);
  const showPositionColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_position`);
  const showStatusColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_status`);
  const showActionsColumn = !hiddenWidgetKeys.includes(`${widgetPrefix}col_actions`);
  const showAnyCandidateColumn =
    showCodeColumn ||
    showNameColumn ||
    showEmailColumn ||
    showPhoneColumn ||
    showPositionColumn ||
    showStatusColumn ||
    showActionsColumn;

  return (
    <div className="min-h-screen bg-slate-50 relative overflow-hidden">
      

      <HrmPageHeader
        title="Candidates"
        subtitle="Applicants, interviews and conversion to employees"
        actions={
          <>
            {!hiddenWidgetKeys.includes(`${widgetPrefix}btn_refresh`) && (
              <button type="button" onClick={() => fetchCandidates()} className={hrmSecondaryButton}>
                Refresh
              </button>
            )}
            {!hiddenWidgetKeys.includes(`${widgetPrefix}btn_add_candidate`) && (
              <button type="button" onClick={() => { resetForm(); resetEditForm(); setShowForm(true); }} className={hrmPrimaryButton}>
                Add candidate
              </button>
            )}
          </>
        }
      />

      <main className="w-full py-6 px-4 sm:px-6 lg:px-8">
        {widgetNotice && (
          <div className="mb-6 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 px-4 py-3">
            {widgetNotice}
          </div>
        )}
        {apiError && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 text-red-700 px-4 py-3">
            {apiError}
          </div>
        )}

        {/* Candidates Table */}
        {!hiddenWidgetKeys.includes(`${widgetPrefix}candidates_table`) && (
        <div className="bg-white rounded-lg shadow-sm border relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => hideWidget(`${widgetPrefix}candidates_table`)}
              className="absolute top-3 right-3 z-20 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
              aria-label="Hide candidates table widget"
              title="Hide widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          {showAnyCandidateColumn ? (
          <table className="min-w-full">
            <thead className="bg-gray-50">
              <tr>
                {showCodeColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Code</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_code`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
                {showNameColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Name</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_name`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
                {showEmailColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Email</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_email`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
                {showPhoneColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Phone</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_phone`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
                {showPositionColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Position</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_position`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
                {showStatusColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Status</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_status`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
                {showActionsColumn && (
                  <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600">
                    <div className="flex items-center gap-2">
                      <span>Actions</span>
                      <WidgetCloseGate><button type="button" onClick={() => hideWidget(`${widgetPrefix}col_actions`)} className="h-5 w-5 rounded-full border border-gray-200 bg-white text-gray-500 hover:text-rose-600 hover:border-rose-300">×</button></WidgetCloseGate>
                    </div>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {candidates.map((candidate) => (
                <tr key={candidate.id} className="border-t">
                  {showCodeColumn && <td className="px-6 py-4 text-sm text-gray-700">{candidate.candidate_code}</td>}
                  {showNameColumn && <td className="px-6 py-4 text-sm text-gray-900">{candidate.first_name} {candidate.last_name}</td>}
                  {showEmailColumn && <td className="px-6 py-4 text-sm text-gray-700">{candidate.email}</td>}
                  {showPhoneColumn && <td className="px-6 py-4 text-sm text-gray-700">{candidate.phone}</td>}
                  {showPositionColumn && <td className="px-6 py-4 text-sm text-gray-700">{candidate.position_applied}</td>}
                  {showStatusColumn && (
                    <td className="px-6 py-4 text-sm">
                      <span className={`px-2 py-1 rounded-full text-xs ${getStatusColor(candidate.status)}`}>{candidate.status}</span>
                    </td>
                  )}
                  {showActionsColumn && (
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                    <div className="relative inline-block" ref={openMenuFor === candidate.id ? menuRef : undefined}>
                      <button
                        aria-haspopup="menu"
                        aria-expanded={openMenuFor === candidate.id}
                        aria-controls={`row-menu-${candidate.id}`}
                        onClick={() => setOpenMenuFor(openMenuFor === candidate.id ? null : candidate.id)}
                        className="p-2 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-cyan-600"
                        title="More actions"
                      >
                        <svg className="w-5 h-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                          <path d="M6 10a2 2 0 11-4 0 2 2 0 014 0zm6 0a2 2 0 11-4 0 2 2 0 014 0zm6 0a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                      </button>
                      {openMenuFor === candidate.id && (
                        <div
                          id={`row-menu-${candidate.id}`}
                          role="menu"
                          tabIndex={-1}
                          className="absolute right-0 mt-2 w-56 bg-white border border-gray-200 rounded-lg shadow-sm py-1 z-20"
                        >
                          <button role="menuitem" onClick={() => { openProfile(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                            <Eye className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>View</span>
                          </button>
                          <button role="menuitem" onClick={() => { handleEdit(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                            <Pencil className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Edit</span>
                          </button>
                          <button role="menuitem" onClick={() => { openScheduleInterview(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                            <CalendarClock className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Interview</span>
                          </button>
                          <button role="menuitem" onClick={() => { openDocs(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                            <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Documents</span>
                          </button>
                          <button role="menuitem" onClick={() => { openEducations(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                            <GraduationCap className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Education</span>
                          </button>
                          <button role="menuitem" onClick={() => { openExperiences(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                            <Briefcase className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Career</span>
                          </button>
                          {candidate.cv_path && (
                            <button role="menuitem" onClick={() => { downloadCv(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                              <Download className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Download CV</span>
                            </button>
                          )}
                          {candidate.status === 'selected' && (
                            <button role="menuitem" onClick={() => { handleGenerateAppointmentLetter(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                              <FileSignature className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Generate Letter</span>
                            </button>
                          )}
                          {candidate.appointment_letter_path && (
                            <button role="menuitem" onClick={() => { downloadAppointmentLetter(candidate); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                              <Download className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Download Letter</span>
                            </button>
                          )}
                          {(candidate.status === 'selected' || candidate.status === 'hired') && (
                            <button role="menuitem" onClick={() => { setConvertingCandidate(candidate); setShowConvertForm(true); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50">
                              <UserCheck className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Convert to Employee</span>
                            </button>
                          )}
                          <div className="my-1 h-px bg-gray-200" />
                          <div className="px-3 py-2">
                            <label className="block text-xs text-gray-500 mb-1">Status</label>
                            <select
                              value={candidate.status}
                              onChange={(e) => { handleUpdateStatus(candidate.id, e.target.value); setOpenMenuFor(null); }}
                              className="w-full px-2 py-1.5 rounded-md border border-gray-300 text-gray-700 bg-white text-xs hover:bg-gray-50"
                            >
                              <option value="applied">Applied</option>
                              <option value="shortlisted">Shortlisted</option>
                              <option value="interviewed">Interviewed</option>
                              <option value="selected">Selected</option>
                              <option value="rejected">Rejected</option>
                              <option value="hired">Hired</option>
                            </select>
                          </div>
                          <div className="my-1 h-px bg-gray-200" />
                          <button role="menuitem" onClick={() => { handleDelete(candidate.id); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50">
                            <Trash2 className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          ) : (
            <div className="py-12 text-center text-sm text-gray-500">All candidate table columns are hidden.</div>
          )}
        </div>
        )}
      </main>

      {/* Notification Modal */}
      {showNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowNotice(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <div className="flex items-start gap-3">
              <div className={
                noticeType === 'success' ? 'w-10 h-10 rounded-lg bg-green-100 text-green-700 flex items-center justify-center' :
                noticeType === 'error' ? 'w-10 h-10 rounded-lg bg-red-100 text-red-700 flex items-center justify-center' :
                'w-10 h-10 rounded-lg bg-blue-100 text-cyan-700 flex items-center justify-center'
              }>
                {noticeType === 'success' ? '✓' : noticeType === 'error' ? '!' : 'i'}
              </div>
              <div className="flex-1">
                <h4 className="text-lg font-semibold text-gray-900">{noticeTitle}</h4>
                <p className="mt-1 text-sm text-gray-700">{noticeMessage}</p>
              </div>
              <button onClick={() => setShowNotice(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>
            <div className="mt-4 flex justify-end">
              <button onClick={() => setShowNotice(false)} className="px-4 py-2 rounded-lg bg-gray-900 text-white hover:bg-black">OK</button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Candidate Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-slate-50 shadow-xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {editingCandidate ? 'Edit Candidate' : 'Add New Candidate'}
                  </h3>
                  <p className="text-sm text-slate-500">
                    {editingCandidate
                      ? `${editingCandidate.candidate_code ? `${editingCandidate.candidate_code} · ` : ''}Update the candidate and hiring progress`
                      : 'Fill in the sections below. Fields marked * are required.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                  resetEditForm();
                }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close form"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-5 overflow-y-auto p-6">
                {/* 1. Personal details */}
                <CandidateFormSection
                  icon={<UserRound className="h-4 w-4" aria-hidden="true" />}
                  title="Personal Details"
                  description="Who the candidate is and how to contact them."
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <CandidateFieldLabel required>First Name</CandidateFieldLabel>
                      <input
                        type="text"
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        className={candidateInputClass}
                        required
                      />
                    </div>
                    <div>
                      <CandidateFieldLabel required>Last Name</CandidateFieldLabel>
                      <input
                        type="text"
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        className={candidateInputClass}
                        required
                      />
                    </div>
                    <div>
                      <CandidateFieldLabel required>Email</CandidateFieldLabel>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={candidateInputClass}
                        required
                        autoComplete="off"
                        placeholder="name@example.com"
                      />
                    </div>
                    <div>
                      <CandidateFieldLabel required>Phone</CandidateFieldLabel>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className={candidateInputClass}
                        required
                        placeholder="e.g., 0771234567"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <CandidateFieldLabel>Address</CandidateFieldLabel>
                      <textarea
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        rows={2}
                        className={candidateInputClass}
                        placeholder="House no, street, city"
                      />
                    </div>
                  </div>
                </CandidateFormSection>

                {/* 2. Application */}
                <CandidateFormSection
                  icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
                  title="Application"
                  description="The job applied for and the expected salary."
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <CandidateFieldLabel required>Position Applied</CandidateFieldLabel>
                      <input
                        type="text"
                        list="candidate-position-options"
                        value={positionApplied}
                        onChange={(e) => setPositionApplied(e.target.value)}
                        className={candidateInputClass}
                        required
                        autoComplete="off"
                        placeholder="Type or pick a designation"
                      />
                      <datalist id="candidate-position-options">
                        {designations
                          .filter((designation) => Number(designation.id) > 0 && designation.name)
                          .map((designation) => (
                            <option key={designation.id} value={designation.name} />
                          ))}
                      </datalist>
                    </div>
                    <div>
                      <CandidateFieldLabel>Expected Salary (LKR / month)</CandidateFieldLabel>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={expectedSalary}
                        onChange={(e) => setExpectedSalary(e.target.value)}
                        className={candidateInputClass}
                        placeholder="e.g., 50000.00"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <CandidateFieldLabel>Notes</CandidateFieldLabel>
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        rows={3}
                        className={candidateInputClass}
                        placeholder="Source of the application, skills, remarks…"
                      />
                    </div>
                  </div>
                </CandidateFormSection>

                {/* 3. Documents */}
                <CandidateFormSection
                  icon={<FileText className="h-4 w-4" aria-hidden="true" />}
                  title="CV & Photo"
                  description="Upload the CV and a profile photo. More documents can be added later from the list."
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <CandidateFieldLabel>CV File</CandidateFieldLabel>
                      <CandidateFilePicker
                        accept=".pdf,.doc,.docx"
                        file={cvFile}
                        onChange={setCvFile}
                        emptyTitle="Choose CV file"
                        emptyHint="PDF, DOC or DOCX"
                        currentNote={editingCandidate?.cv_path ? 'A CV is already saved. Choose a file only to replace it.' : ''}
                      />
                    </div>
                    <div>
                      <CandidateFieldLabel>Profile Photo</CandidateFieldLabel>
                      <CandidateFilePicker
                        accept="image/*"
                        file={photoFile}
                        onChange={setPhotoFile}
                        emptyTitle="Choose photo"
                        emptyHint="JPG or PNG"
                        currentNote={editingCandidate?.photo_path || editingCandidate?.photo_url ? 'A photo is already saved. Choose a file only to replace it.' : ''}
                      />
                    </div>
                  </div>
                </CandidateFormSection>

                {/* 4. Hiring progress (edit only) */}
                {editingCandidate && (
                  <CandidateFormSection
                    icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
                    title="Hiring Progress"
                    description="Status, interview and offer details."
                  >
                    <CandidateFieldLabel>Status</CandidateFieldLabel>
                    <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      {CANDIDATE_STATUS_OPTIONS.map((option) => {
                        const selected = status === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => setStatus(option.value)}
                            className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                              selected ? option.selectedClass : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                            aria-pressed={selected}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <CandidateFieldLabel>Interview Date</CandidateFieldLabel>
                        <input
                          type="date"
                          value={interviewDate}
                          onChange={(e) => setInterviewDate(e.target.value)}
                          className={candidateInputClass}
                        />
                      </div>
                      <div>
                        <CandidateFieldLabel>Interview Time</CandidateFieldLabel>
                        <input
                          type="time"
                          value={interviewTime}
                          onChange={(e) => setInterviewTime(e.target.value)}
                          className={candidateInputClass}
                        />
                      </div>
                      <div>
                        <CandidateFieldLabel>Joining Date</CandidateFieldLabel>
                        <input
                          type="date"
                          value={joiningDate}
                          onChange={(e) => setJoiningDate(e.target.value)}
                          className={candidateInputClass}
                        />
                      </div>
                      <div>
                        <CandidateFieldLabel>Offered Salary (LKR)</CandidateFieldLabel>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={offeredSalary}
                          onChange={(e) => setOfferedSalary(e.target.value)}
                          className={candidateInputClass}
                          placeholder="0.00"
                        />
                      </div>
                      <div className="md:col-span-2 lg:col-span-4">
                        <CandidateFieldLabel>Interview Notes</CandidateFieldLabel>
                        <textarea
                          value={interviewNotes}
                          onChange={(e) => setInterviewNotes(e.target.value)}
                          rows={3}
                          className={candidateInputClass}
                          placeholder="Interview feedback and remarks"
                        />
                      </div>
                    </div>
                  </CandidateFormSection>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-slate-200 bg-white px-6 py-4">
                <p className="hidden text-xs text-slate-500 sm:block">
                  <span className="text-rose-600">*</span> Required fields
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForm(false);
                      resetForm();
                      resetEditForm();
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="rounded-lg bg-cyan-700 px-5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loading ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></span>
                        <span>Saving...</span>
                      </span>
                    ) : (
                      <span>{editingCandidate ? 'Update Candidate' : 'Create Candidate'}</span>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Convert to Employee Modal */}
      {showConvertForm && convertingCandidate && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="border-b border-slate-200 bg-white px-6 py-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
                    <UserCheck className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Convert to Employee
                    </h3>
                    <p className="text-sm text-slate-500">
                      Transform candidate into employee
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setShowConvertForm(false);
                    resetConvertForm();
                  }}
                  className="w-10 h-10 bg-slate-100 rounded-lg flex items-center justify-center text-slate-900 hover:bg-slate-200 transition-colors"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="p-6">
              <form onSubmit={handleConvertToEmployee} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Department *
                  </label>
                  <select
                    value={convertDepartmentId}
                    onChange={(e) => setConvertDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900 bg-white"
                    required
                  >
                    <option value="">Select Department</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Designation *
                  </label>
                  <select
                    value={convertDesignationId}
                    onChange={(e) => setConvertDesignationId(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900 bg-white"
                    required
                  >
                    <option value="">Select Designation</option>
                    {designations.map((desig) => (
                      <option key={desig.id} value={desig.id}>
                        {desig.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Branch *
                  </label>
                  <select
                    value={convertBranchId}
                    onChange={(e) => setConvertBranchId(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900 bg-white"
                    required
                  >
                    <option value="">Select Branch</option>
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Basic Salary *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={convertBasicSalary}
                    onChange={(e) => setConvertBasicSalary(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900 placeholder-gray-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Commission (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={convertCommission}
                    onChange={(e) => setConvertCommission(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900 placeholder-gray-500"
                    placeholder="e.g., 5.50 for 5.5%"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Commission Base
                  </label>
                  <select
                    value={convertCommissionBase}
                    onChange={(e) => setConvertCommissionBase(e.target.value as 'company_profit' | 'own_business' | '')}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900 bg-white"
                  >
                    <option value="">Select Commission Base</option>
                    <option value="company_profit">Company Profit</option>
                    <option value="own_business">Own Business</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Join Date *
                  </label>
                  <input
                    type="date"
                    value={convertJoinDate}
                    onChange={(e) => setConvertJoinDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-600 focus:border-transparent transition-colors text-gray-900"
                    required
                  />
                </div>

                <div className="flex justify-end space-x-3 pt-6 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowConvertForm(false);
                      resetConvertForm();
                    }}
                    className="px-4 py-2 text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-lg font-medium transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading ? (
                      <div className="flex items-center space-x-2">
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                        <span>Converting...</span>
                      </div>
                    ) : (
                      <span>Convert to Employee</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Full Profile Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowProfileModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-5xl p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="text-xl font-semibold text-gray-900 flex items-center gap-3">
                  {(profileCandidate?.photo_url || profileCandidate?.photo_path) ? (
                    <img
                      src={profileCandidate?.photo_url || `${backendOrigin}/storage/${profileCandidate?.photo_path}`}
                      alt="avatar"
                      className="w-10 h-10 rounded-full object-cover border border-gray-200"
                    />
                  ) : (
                    <span className="inline-flex w-10 h-10 items-center justify-center rounded-full bg-cyan-700 text-white font-bold">
                      {profileCandidate?.first_name?.charAt(0)}{profileCandidate?.last_name?.charAt(0)}
                    </span>
                  )}
                  {profileCandidate ? `${profileCandidate.first_name} ${profileCandidate.last_name}` : 'Loading...'}
                </h3>
                {profileCandidate && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-mono">{profileCandidate.candidate_code}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${getStatusColor(profileCandidate.status)}`}>{profileCandidate.status}</span>
                    <span className="text-gray-500">{profileCandidate.position_applied}</span>
                  </div>
                )}
              </div>
              <button onClick={() => setShowProfileModal(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>

            {profileLoading && (
              <div className="py-16 text-center text-gray-500">Loading profile…</div>
            )}

            {!profileLoading && profileCandidate && (
              <div className="space-y-6 max-h-[70vh] overflow-y-auto">
                {/* Overview */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="border rounded-lg p-4">
                    <div className="text-xs uppercase text-gray-500">Contact</div>
                    <div className="mt-2 text-sm text-gray-900">{profileCandidate.email}</div>
                    <div className="text-sm text-gray-700">{profileCandidate.phone}</div>
                    {profileCandidate.address && <div className="text-sm text-gray-700 mt-1">{profileCandidate.address}</div>}
                  </div>
                  <div className="border rounded-lg p-4">
                    <div className="text-xs uppercase text-gray-500">Interviews</div>
                    <div className="mt-2 text-sm text-gray-900">
                      {(profileCandidate.interviews?.length || 0) === 0 ? (
                        'No interviews yet'
                      ) : (
                        <>
                          <span>Total: {profileCandidate.interviews?.length}</span>
                          {(() => {
                            const latest = [...(profileCandidate.interviews || [])].sort((a,b)=>`${a.interview_date} ${a.interview_time}`.localeCompare(`${b.interview_date} ${b.interview_time}`)).slice(-1)[0];
                            return latest ? (
                              <div className="text-xs text-gray-600">Last: {latest.interview_date} {latest.interview_time} · Result: {latest.result || 'pending'}</div>
                            ) : null;
                          })()}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="border rounded-lg p-4">
                    <div className="text-xs uppercase text-gray-500">Offer</div>
                    <div className="mt-2 text-sm text-gray-900">Expected: {profileCandidate.expected_salary ?? '—'}</div>
                    <div className="text-sm text-gray-900">Offered: {profileCandidate.offered_salary ?? '—'}</div>
                    <div className="text-sm text-gray-700">Joining: {profileCandidate.joining_date || '—'}</div>
                  </div>
                </div>

                {/* Documents */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-gray-900">Documents ({profileCandidate.documents?.length || 0})</div>
                  </div>
                  <div className="p-4 overflow-auto max-h-64">
                    {(profileCandidate.documents?.length || 0) === 0 ? (
                      <div className="text-sm text-gray-500">No documents uploaded.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Type</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Name</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.documents?.map((d) => (
                            <tr className="border-t" key={d.id}>
                              <td className="px-3 py-2 text-sm text-gray-700">{d.type}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">{d.original_name || d.file_path}</td>
                              <td className="px-3 py-2 text-sm">
                                <button onClick={() => downloadDocument(d)} className="text-indigo-600 hover:underline">Download</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Education */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-gray-900">Education ({profileCandidate.educations?.length || 0})</div>
                  </div>
                  <div className="p-4 overflow-auto max-h-64">
                    {(profileCandidate.educations?.length || 0) === 0 ? (
                      <div className="text-sm text-gray-500">No education records.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Institution</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Degree</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Period</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.educations?.map((e) => (
                            <tr className="border-t" key={e.id}>
                              <td className="px-3 py-2 text-sm text-gray-700">{e.institution}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">{e.degree || '-'} {e.field_of_study ? `(${e.field_of_study})` : ''}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">{e.start_date || '-'} → {e.end_date || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Career */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-gray-900">Career History ({profileCandidate.experiences?.length || 0})</div>
                  </div>
                  <div className="p-4 overflow-auto max-h-64">
                    {(profileCandidate.experiences?.length || 0) === 0 ? (
                      <div className="text-sm text-gray-500">No experience records.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Company</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Role</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Period</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.experiences?.map((x) => (
                            <tr className="border-t" key={x.id}>
                              <td className="px-3 py-2 text-sm text-gray-700">{x.company}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">{x.role}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">{x.start_date || '-'} → {x.is_current ? 'Present' : (x.end_date || '-')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Interviews list */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-gray-900">Interviews ({profileCandidate.interviews?.length || 0})</div>
                  </div>

                  {/* Scheduled Interviews (global) */}
                  <div className="border rounded-lg mt-6">
                    <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
                      <div className="text-sm font-semibold text-gray-900">Scheduled Interviews ({upcomingInterviews.length})</div>
                      <button className="text-indigo-600 text-sm" onClick={() => fetchUpcomingInterviews()}>Refresh</button>
                    </div>
                    <div className="p-4 overflow-auto max-h-72">
                      {upcomingInterviews.length === 0 ? (
                        <div className="text-sm text-gray-500">No upcoming interviews.</div>
                      ) : (
                        <table className="min-w-full">
                          <thead className="bg-gray-50">
                            <tr>
                              <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Date</th>
                              <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Time</th>
                              <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Candidate</th>
                              <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Interviewers</th>
                              <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Result</th>
                            </tr>
                          </thead>
                          <tbody>
                            {upcomingInterviews.map(iv => (
                              <tr key={iv.id} className="border-t">
                                <td className="px-3 py-2 text-sm text-gray-700">{iv.interview_date}</td>
                                <td className="px-3 py-2 text-sm text-gray-700">{iv.interview_time}</td>
                                <td className="px-3 py-2 text-sm text-gray-700">
                                  {/* Candidate name comes via interview->candidate in backend response */}
                                  {/* We typecast loosely here since Interview type doesn't include candidate; we rely on runtime */}
                                  {(iv as any).candidate ? `${(iv as any).candidate.first_name} ${(iv as any).candidate.last_name}` : '-'}
                                </td>
                                <td className="px-3 py-2 text-sm text-gray-700">
                                  <div className="flex flex-wrap gap-1">
                                    {(iv.interviewers || []).map(p => (
                                      <span key={p.id} className="inline-flex px-2 py-0.5 text-xs rounded-md bg-yellow-100 text-yellow-800">{p.first_name} {p.last_name}</span>
                                    ))}
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-sm text-gray-700">{iv.result || 'pending'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                  <div className="p-4 overflow-auto max-h-72">
                    {(profileCandidate.interviews?.length || 0) === 0 ? (
                      <div className="text-sm text-gray-500">No interviews scheduled.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Date</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Time</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Interviewers</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Score</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Result</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Notes</th>
                            <th className="text-left text-xs font-semibold text-gray-600 px-3 py-2">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.interviews?.map((iv) => (
                            <tr key={iv.id} className="border-t">
                              <td className="px-3 py-2 text-sm text-gray-700">{iv.interview_date}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">{iv.interview_time}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">
                                <div className="flex flex-wrap gap-1">
                                  {(iv.interviewers || []).map(p => (
                                    <span key={p.id} className="inline-flex px-2 py-0.5 text-xs rounded-md bg-yellow-100 text-yellow-800">{p.first_name} {p.last_name}</span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-sm text-gray-700">
                                <input
                                  type="number"
                                  step="0.01"
                                  defaultValue={iv.score ?? ''}
                                  onBlur={async (e) => {
                                    try {
                                      await axios.put(`${apiBase}/hr/candidates/${profileCandidate.id}/interviews/${iv.id}`, { score: e.target.value === '' ? null : parseFloat(e.target.value) }, {
                                        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                                      });
                                    } catch (err: any) {
                                      console.error('Failed to update score', err?.response?.data || err?.message);
                                      showError('Failed to update score');
                                    }
                                  }}
                                  className="w-24 px-2 py-1 border rounded"
                                />
                              </td>
                              <td className="px-3 py-2 text-sm text-gray-700">
                                <select
                                  defaultValue={iv.result || 'pending'}
                                  onChange={async (e) => {
                                    try {
                                      await axios.put(`${apiBase}/hr/candidates/${profileCandidate.id}/interviews/${iv.id}`, { result: e.target.value }, {
                                        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                                      });
                                    } catch (err: any) {
                                      console.error('Failed to update result', err?.response?.data || err?.message);
                                      showError('Failed to update result');
                                    }
                                  }}
                                  className="px-2 py-1 border rounded"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="pass">Pass</option>
                                  <option value="fail">Fail</option>
                                </select>
                              </td>
                              <td className="px-3 py-2 text-sm text-gray-700">{iv.interview_notes || '-'}</td>
                              <td className="px-3 py-2 text-sm text-gray-700">
                                <button
                                  className="text-indigo-600 hover:underline"
                                  onClick={async () => {
                                    try {
                                      const res = await axios.get(`${apiBase}/hr/candidates/${profileCandidate.id}`, {
                                        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                                      });
                                      setProfileCandidate(res.data as CandidateFull);
                                    } catch (err: any) {
                                      console.error('Failed to refresh interviews', err?.response?.data || err?.message);
                                    }
                                  }}
                                >Refresh</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Schedule Interview Modal */}
      {showInterviewModal && activeCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowInterviewModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Schedule Interview - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              <button onClick={() => setShowInterviewModal(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>
            <form onSubmit={handleScheduleInterview} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Date *</label>
                  <input type="date" value={interviewDate} onChange={(e)=>setInterviewDate(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-black" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Time *</label>
                  <input type="time" value={interviewTime} onChange={(e)=>setInterviewTime(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-black" required />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Notes</label>
                <textarea value={interviewNotes} onChange={(e)=>setInterviewNotes(e.target.value)} rows={3} className="w-full px-3 py-2 border rounded-lg text-black" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Assign Interviewers</label>
                <div className="max-h-40 overflow-auto border rounded-lg p-2">
                  {employeesOptions.length === 0 ? (
                    <div className="text-sm text-gray-500">No employees found</div>
                  ) : (
                    employeesOptions.map(emp => (
                      <label key={emp.id} className="flex items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={selectedInterviewers.includes(emp.id)}
                          onChange={(e)=>{
                            setSelectedInterviewers(prev => e.target.checked ? [...prev, emp.id] : prev.filter(id=>id!==emp.id));
                          }}
                        />
                        <span className="text-sm text-black">{emp.first_name} {emp.last_name} {emp.employee_code ? `(${emp.employee_code})` : ''}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={()=>setShowInterviewModal(false)} className="px-4 py-2 border rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-yellow-600 text-white hover:bg-yellow-700">Schedule</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Documents Modal */}
      {showDocsModal && activeCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowDocsModal(false)} />
          <div className="relative bg-white rounded-lg shadow-sm w-full max-w-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Documents - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              <button onClick={() => setShowDocsModal(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>
            <form onSubmit={uploadDocument} className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
              <select value={docType} onChange={(e) => setDocType(e.target.value)} className="border rounded-lg p-2 md:col-span-1">
                <option value="cv">CV</option>
                <option value="birth_certificate">Birth Certificate</option>
                <option value="police_report">Police Report</option>
                <option value="certificate">Certificate</option>
                <option value="other">Other</option>
              </select>
              <input type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="border rounded-lg p-2 md:col-span-2" />
              <button type="submit" className="bg-teal-600 text-white rounded-lg px-4 py-2 hover:bg-teal-700">Upload</button>
              <input placeholder="Notes (optional)" value={docNotes} onChange={(e)=>setDocNotes(e.target.value)} className="border rounded-lg p-2 md:col-span-4" />
            </form>
            <div className="max-h-72 overflow-auto border rounded-lg">
              <table className="min-w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Type</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Name</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((d) => (
                    <tr key={d.id} className="border-t">
                      <td className="px-4 py-2 text-sm text-gray-700">{d.type}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{d.original_name || d.file_path}</td>
                      <td className="px-4 py-2 text-sm">
                        <button onClick={() => downloadDocument(d)} className="text-indigo-600 hover:underline mr-3">Download</button>
                        <button onClick={() => deleteDocument(d)} className="text-red-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Education Modal */}
      {showEduModal && activeCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowEduModal(false)} />
          <div className="relative bg-white rounded-lg shadow-sm w-full max-w-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Education - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              <button onClick={() => setShowEduModal(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>
            <form onSubmit={addEducation} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-4">
              <input value={eduInstitution} onChange={(e)=>setEduInstitution(e.target.value)} placeholder="Institution *" className="border rounded-lg p-2 md:col-span-2 text-gray-900" required />
              <input value={eduDegree} onChange={(e)=>setEduDegree(e.target.value)} placeholder="Degree" className="border rounded-lg p-2 md:col-span-2 text-gray-900" />
              <input value={eduField} onChange={(e)=>setEduField(e.target.value)} placeholder="Field of Study" className="border rounded-lg p-2 md:col-span-2 text-gray-900" />
              <input type="date" value={eduStart} onChange={(e)=>setEduStart(e.target.value)} className="border rounded-lg p-2 md:col-span-2 text-gray-900" />
              <input type="date" value={eduEnd} onChange={(e)=>setEduEnd(e.target.value)} className="border rounded-lg p-2 md:col-span-2 text-gray-900" />
              <input value={eduGrade} onChange={(e)=>setEduGrade(e.target.value)} placeholder="Grade" className="border rounded-lg p-2 md:col-span-2 text-gray-900" />
              <input value={eduDescription} onChange={(e)=>setEduDescription(e.target.value)} placeholder="Description" className="border rounded-lg p-2 md:col-span-6 text-gray-900" />
              <button type="submit" className="bg-sky-600 text-white rounded-lg px-4 py-2 hover:bg-sky-700 md:col-span-1">Add</button>
            </form>
            <div className="max-h-72 overflow-auto border rounded-lg">
              <table className="min-w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Institution</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Degree</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Period</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {educations.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="px-4 py-2 text-sm text-gray-700">{e.institution}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{e.degree || '-'} {e.field_of_study ? `(${e.field_of_study})` : ''}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{e.start_date || '-'} → {e.end_date || '-'}</td>
                      <td className="px-4 py-2 text-sm">
                        <button onClick={() => removeEducation(e)} className="text-red-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Experience Modal */}
      {showExpModal && activeCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowExpModal(false)} />
          <div className="relative bg-white rounded-lg shadow-sm w-full max-w-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Career History - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              <button onClick={() => setShowExpModal(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>
            <form onSubmit={addExperience} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-4">
              <input value={expCompany} onChange={(e)=>setExpCompany(e.target.value)} placeholder="Company *" className="border rounded-lg p-2 md:col-span-2 text-gray-900" required />
              <input value={expRole} onChange={(e)=>setExpRole(e.target.value)} placeholder="Role *" className="border rounded-lg p-2 md:col-span-2 text-gray-900" required />
              <input type="date" value={expStart} onChange={(e)=>setExpStart(e.target.value)} className="border rounded-lg p-2 md:col-span-1 text-gray-900" />
              <input type="date" value={expEnd} onChange={(e)=>setExpEnd(e.target.value)} className="border rounded-lg p-2 md:col-span-1 text-gray-900" />
              <label className="flex items-center gap-2 md:col-span-2 text-sm text-gray-700">
                <input type="checkbox" checked={expCurrent} onChange={(e)=>setExpCurrent(e.target.checked)} /> Current Role
              </label>
              <input value={expResp} onChange={(e)=>setExpResp(e.target.value)} placeholder="Responsibilities" className="border rounded-lg p-2 md:col-span-3 text-gray-900" />
              <input value={expAch} onChange={(e)=>setExpAch(e.target.value)} placeholder="Achievements" className="border rounded-lg p-2 md:col-span-3 text-gray-900" />
              <button type="submit" className="bg-fuchsia-600 text-white rounded-lg px-4 py-2 hover:bg-fuchsia-700 md:col-span-1">Add</button>
            </form>
            <div className="max-h-72 overflow-auto border rounded-lg">
              <table className="min-w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Company</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Role</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Period</th>
                    <th className="text-left text-xs font-semibold text-gray-600 px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {experiences.map((x) => (
                    <tr key={x.id} className="border-t">
                      <td className="px-4 py-2 text-sm text-gray-700">{x.company}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{x.role}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{x.start_date || '-'} → {x.is_current ? 'Present' : (x.end_date || '-')}</td>
                      <td className="px-4 py-2 text-sm">
                        <button onClick={() => removeExperience(x)} className="text-red-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}