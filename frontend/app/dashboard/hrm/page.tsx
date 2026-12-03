'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import {
  BarChart3,
  Banknote,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export default function HRM() {
  const [token, setToken] = useState('');
  const widgetPrefix = 'hrm_dashboard_widget_';
  const [activeEmployees, setActiveEmployees] = useState(0);
  const [departmentsCount, setDepartmentsCount] = useState(0);
  const [designationsCount, setDesignationsCount] = useState(0);
  const [totalEmployees, setTotalEmployees] = useState(0);
  const [todayAttendance, setTodayAttendance] = useState(0);
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [totalPayrolls, setTotalPayrolls] = useState(0);
  const [pendingPayrolls, setPendingPayrolls] = useState(0);
  const [processedPayrolls, setProcessedPayrolls] = useState(0);
  const [loading, setLoading] = useState(true);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<string[]>([]);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);
  const router = useRouter();
  const apiBase = getApiBaseUrl();

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
    }
  }, [router]);

  const fetchWidgetPreferences = useCallback(async () => {
    if (!token) return;

    try {
      const response = await axios.get(`${apiBase}/dashboard/widgets`, {
        headers: {
          Authorization: `Bearer ${token}`,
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
  }, [apiBase, token, widgetPrefix]);

  const saveWidgetPreference = useCallback(
    async (widgetKey: string, isVisible: boolean) => {
      if (!token) return false;

      const normalizedKey = widgetKey.trim();
      if (!normalizedKey || normalizedKey.length > 120) {
        setWidgetNotice('Invalid widget key. Please refresh the page and try again.');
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
    if (!token) return;
    fetchDashboardData();
    fetchWidgetPreferences();
  }, [token, fetchWidgetPreferences]);

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      
      // Fetch all employees
      const employeesResponse = await axios.get(`${apiBase}/hr/employees`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all employees
      });
      const employeesData = employeesResponse.data.data || employeesResponse.data;
      const totalEmployeesCount = Array.isArray(employeesData) ? employeesData.length : 0;
      const activeEmployeesCount = Array.isArray(employeesData) 
        ? employeesData.filter((emp: any) => emp.status === 'active').length
        : 0;
      setTotalEmployees(totalEmployeesCount);
      setActiveEmployees(activeEmployeesCount);

      // Fetch departments count
      const departmentsResponse = await axios.get(`${apiBase}/hr/departments`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all departments
      });
      const departmentsCount = departmentsResponse.data.total || 
                               (departmentsResponse.data.data ? departmentsResponse.data.data.length : 0);
      setDepartmentsCount(departmentsCount);

      // Fetch designations count
      const designationsResponse = await axios.get(`${apiBase}/hr/designations`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all designations
      });
      const designationsCount = designationsResponse.data.total || 
                                 (designationsResponse.data.data ? designationsResponse.data.data.length : 0);
      setDesignationsCount(designationsCount);

      // Fetch today's attendance (business date in Sri Lanka, not UTC)
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
      const attendanceResponse = await axios.get(`${apiBase}/hr/attendance`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { date: today, per_page: 1000 }
      });

      const attendanceData = attendanceResponse.data.data || attendanceResponse.data;
      const todayAttendanceCount = Array.isArray(attendanceData) ? attendanceData.length : 0;
      setTodayAttendance(todayAttendanceCount);

      // Fetch pending leaves
      const leavesResponse = await axios.get(`${apiBase}/hr/leaves`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { status: 'pending', per_page: 1000 } // Get all pending leaves
      });
      const leavesData = leavesResponse.data.data || leavesResponse.data;
      const pendingLeavesCount = Array.isArray(leavesData) ? leavesData.length : 0;
      setPendingLeaves(pendingLeavesCount);

      // Fetch payroll statistics
      const payrollsResponse = await axios.get(`${apiBase}/hr/payrolls`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all payrolls
      });
      const payrollsData = payrollsResponse.data.data || payrollsResponse.data;
      const totalPayrollsCount = Array.isArray(payrollsData) ? payrollsData.length : 0;
      const pendingPayrollsCount = Array.isArray(payrollsData) 
        ? payrollsData.filter((payroll: any) => payroll.status === 'pending').length
        : 0;
      const processedPayrollsCount = Array.isArray(payrollsData) 
        ? payrollsData.filter((payroll: any) => payroll.status === 'processed').length
        : 0;
      setTotalPayrolls(totalPayrollsCount);
      setPendingPayrolls(pendingPayrollsCount);
      setProcessedPayrolls(processedPayrollsCount);
      
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
      // Set default values if API fails
      setActiveEmployees(0);
      setDepartmentsCount(0);
      setDesignationsCount(0);
      setTotalEmployees(0);
      setTodayAttendance(0);
      setPendingLeaves(0);
      setTotalPayrolls(0);
      setPendingPayrolls(0);
      setProcessedPayrolls(0);
    } finally {
      setLoading(false);
    }
  };

  type HrmModule = {
    key: string;
    name: string;
    icon: LucideIcon;
    path: string;
    description: string;
    count: number | null;
    countLabel: string;
    highlight?: boolean;
  };

  const hrmModules: HrmModule[] = [
    {
      key: 'module_employees',
      name: 'Employees',
      icon: Users,
      path: '/dashboard/hrm/employees',
      description: 'Staff records and profiles',
      count: activeEmployees,
      countLabel: `active of ${totalEmployees}`,
    },
    {
      key: 'module_departments',
      name: 'Departments',
      icon: Building2,
      path: '/dashboard/hrm/departments',
      description: 'Company departments',
      count: departmentsCount,
      countLabel: 'departments',
    },
    {
      key: 'module_designations',
      name: 'Designations',
      icon: Briefcase,
      path: '/dashboard/hrm/designations',
      description: 'Job positions',
      count: designationsCount,
      countLabel: 'positions',
    },
    {
      key: 'module_attendance',
      name: 'Attendance',
      icon: CalendarCheck,
      path: '/dashboard/hrm/attendance',
      description: 'Daily check-in records',
      count: todayAttendance,
      countLabel: 'marked today',
    },
    {
      key: 'module_leaves',
      name: 'Leaves',
      icon: CalendarClock,
      path: '/dashboard/hrm/leaves',
      description: 'Leave requests and approvals',
      count: pendingLeaves,
      countLabel: 'waiting for approval',
      highlight: pendingLeaves > 0,
    },
    {
      key: 'module_roles',
      name: 'Roles & Privileges',
      icon: ShieldCheck,
      path: '/dashboard/hrm/roles',
      description: 'User roles and permissions',
      count: null,
      countLabel: 'Access control',
    },
    {
      key: 'module_payroll',
      name: 'Payroll',
      icon: Wallet,
      path: '/dashboard/hrm/payroll',
      description: 'Salaries and payslips',
      count: pendingPayrolls,
      countLabel: 'pending',
      highlight: pendingPayrolls > 0,
    },
  ];

  const visibleHrmModules = hrmModules.filter(
    (module) => !hiddenWidgetKeys.includes(`${widgetPrefix}${module.key}`)
  );

  const quickActions: { key: string; icon: LucideIcon; title: string; desc: string; path: string }[] = [
    {
      key: 'quick_action_add_employee',
      icon: UserPlus,
      title: 'Add employee',
      desc: 'Register a new staff member',
      path: '/dashboard/hrm/employees',
    },
    {
      key: 'quick_action_mark_attendance',
      icon: CalendarCheck,
      title: 'Mark attendance',
      desc: "Record today's check-in",
      path: '/dashboard/hrm/attendance',
    },
    {
      key: 'quick_action_process_payroll',
      icon: Banknote,
      title: 'Process payroll',
      desc: 'Monthly salary run',
      path: '/dashboard/hrm/payroll',
    },
    {
      key: 'quick_action_view_reports',
      icon: BarChart3,
      title: 'Payroll reports',
      desc: 'Past salary runs',
      path: '/dashboard/hrm/payroll',
    },
  ];

  const visibleQuickActions = quickActions.filter(
    (action) => !hiddenWidgetKeys.includes(`${widgetPrefix}${action.key}`)
  );

  const handleLogout = () => {
    localStorage.removeItem('token');
    router.push('/');
  };

  if (!token) {
    return (
      <PageSkeleton />
    );
  }

  const closeButtonClass =
    'absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600';

  return (
    <div className="min-h-screen bg-slate-50">
      <nav className="border-b border-slate-200 bg-white">
        <div className="w-full px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href="/dashboard"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                aria-label="Back to dashboard"
                title="Back to dashboard"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Link>
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">Human Resources</h1>
                <p className="text-xs text-slate-500">Staff, attendance, leave and payroll</p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="inline-flex w-full items-center justify-center rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:w-auto"
            >
              Logout
            </button>
          </div>
        </div>
      </nav>

      <main className="w-full px-4 py-6 sm:px-6 lg:px-8">
        {widgetNotice && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{widgetNotice}</div>
        )}

        {!hiddenWidgetKeys.includes(`${widgetPrefix}modules_section`) && (
          <section className="relative mb-8">
            <div className="mb-3 flex items-center justify-between gap-3 pr-8">
              <h2 className="text-sm font-semibold text-slate-900">HR sections</h2>
            </div>
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => hideWidget(`${widgetPrefix}modules_section`)}
                className="absolute right-0 top-0 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide HR sections"
                title="Hide widget"
              >
                ×
              </button>
            </WidgetCloseGate>

            {visibleHrmModules.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {visibleHrmModules.map((module, index) => {
                  const Icon = module.icon;
                  return (
                    <Link
                      key={module.key}
                      href={module.path}
                      style={{ animationDelay: `${index * 40}ms` }}
                      className="dash-fade-in dash-card-bg group relative rounded-lg border border-slate-200 p-5 transition duration-200 hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 motion-reduce:hover:translate-y-0"
                    >
                      <WidgetCloseGate>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void hideWidget(`${widgetPrefix}${module.key}`);
                          }}
                          className={closeButtonClass}
                          aria-label={`Hide ${module.name} widget`}
                          title="Hide widget"
                        >
                          ×
                        </button>
                      </WidgetCloseGate>
                      <div className="flex h-10 w-10 items-center justify-center rounded-md bg-cyan-50 text-cyan-700 transition-colors group-hover:bg-cyan-100">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="mt-4 text-sm font-semibold text-slate-900">{module.name}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">{module.description}</p>
                      <div className="mt-4 flex items-end justify-between gap-2 border-t border-slate-100 pt-3">
                        {loading ? (
                          <span className="h-5 w-24 animate-pulse rounded bg-slate-200" aria-hidden="true" />
                        ) : (
                          <p className="text-xs text-slate-500">
                            {module.count !== null && (
                              <span className={`mr-1 text-lg font-semibold ${module.highlight ? 'text-amber-700' : 'text-slate-900'}`}>
                                {module.count}
                              </span>
                            )}
                            {module.countLabel}
                          </p>
                        )}
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-cyan-700"
                          aria-hidden="true"
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 bg-white px-5 py-4 text-sm text-slate-600">
                All section cards are hidden. Use <span className="font-medium">Restore Hidden Widgets</span> on the main dashboard to bring them back.
              </div>
            )}
          </section>
        )}

        {!hiddenWidgetKeys.includes(`${widgetPrefix}quick_actions_section`) && (
          <section className="relative rounded-lg border border-slate-200 bg-white">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => hideWidget(`${widgetPrefix}quick_actions_section`)}
                className={closeButtonClass}
                aria-label="Hide quick actions section widget"
                title="Hide widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="border-b border-slate-200 px-5 py-3 pr-12">
              <h2 className="text-sm font-semibold text-slate-900">Quick actions</h2>
              <p className="text-xs text-slate-500">Common HR tasks</p>
            </div>

            {visibleQuickActions.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
                {visibleQuickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <Link
                      key={action.key}
                      href={action.path}
                      className="group relative flex items-center gap-3 rounded-md border border-slate-200 px-3 py-3 pr-9 transition-colors hover:border-cyan-300 hover:bg-cyan-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600"
                    >
                      <WidgetCloseGate>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void hideWidget(`${widgetPrefix}${action.key}`);
                          }}
                          className="absolute right-2 top-1/2 z-10 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                          aria-label={`Hide ${action.title} widget`}
                          title="Hide widget"
                        >
                          ×
                        </button>
                      </WidgetCloseGate>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600 transition-colors group-hover:bg-cyan-100 group-hover:text-cyan-700">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-900">{action.title}</span>
                        <span className="block truncate text-xs text-slate-500">{action.desc}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className="p-4 text-sm text-slate-600">All quick action widgets are hidden.</p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
