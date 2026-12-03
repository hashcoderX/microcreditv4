'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import axios from 'axios';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, RefreshCw } from 'lucide-react';
import {
  AccountingReportShell,
  ReportFilters,
  ReportTable,
  SummaryCards,
  amount,
  downloadCsv,
  monthStartIso,
  todayIso,
  toNumber,
  type CompanyOption,
} from '@/app/components/accounting/AccountingReportShell';

type JournalEntry = {
  date: string;
  voucher: string;
  description: string;
  debit: number;
  credit: number;
};

export default function JournalEntriesReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCompanyId = Number(searchParams.get('branch_id') || searchParams.get('company_id') || 0) || null;

  const [token, setToken] = useState('');
  const [loadingCompanies, setLoadingCompanies] = useState(true);
  const [loading, setLoading] = useState(true);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | null>(initialCompanyId);
  const [currency, setCurrency] = useState('LKR');
  const [error, setError] = useState('');
  const [fromDate, setFromDate] = useState(monthStartIso());
  const [toDate, setToDate] = useState(todayIso());
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [summary, setSummary] = useState({ entries_count: 0, total_debit: 0, total_credit: 0 });

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const fetchCompanies = async (authToken: string) => {
    setLoadingCompanies(true);
    try {
      const response = await axios.get('/api/companies', { headers: { Authorization: `Bearer ${authToken}` } });
      const rows = Array.isArray(response.data) ? response.data : Array.isArray(response.data?.data) ? response.data.data : [];
      setCompanies(rows);
      if (rows.length > 0) {
        setSelectedCompanyId((current) => (current && rows.some((row: CompanyOption) => row.id === current) ? current : Number(rows[0].id)));
      }
    } catch {
      setCompanies([]);
    } finally {
      setLoadingCompanies(false);
    }
  };

  const fetchReport = async (overrides?: { from_date?: string; to_date?: string }) => {
    if (!token || !selectedCompanyId) return;
    setLoading(true);
    setError('');
    try {
      const response = await axios.get('/api/finances/reports/journal-entries', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: {
          branch_id: selectedCompanyId,
          company_id: selectedCompanyId,
          from_date: overrides?.from_date ?? fromDate,
          to_date: overrides?.to_date ?? toDate,
        },
      });
      const payload = response.data || {};
      setEntries(Array.isArray(payload.entries) ? payload.entries : []);
      setSummary({
        entries_count: Number(payload.summary?.entries_count || 0),
        total_debit: toNumber(payload.summary?.total_debit),
        total_credit: toNumber(payload.summary?.total_credit),
      });
      setCurrency(payload.company?.currency || 'LKR');
    } catch (fetchError: any) {
      setEntries([]);
      setError(fetchError?.response?.data?.message || 'Failed to load journal entries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) fetchCompanies(token);
  }, [token]);

  useEffect(() => {
    if (!token || loadingCompanies || !selectedCompanyId) return;
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selectedCompanyId, loadingCompanies]);

  const selectedCompany = useMemo(() => companies.find((c) => c.id === selectedCompanyId) || null, [companies, selectedCompanyId]);

  const exportCsv = () => {
    downloadCsv(
      `journal-entries-${selectedCompanyId}.csv`,
      ['Date', 'Voucher', 'Description', 'Debit', 'Credit'],
      entries.map((entry) => [entry.date, entry.voucher, entry.description, amount(entry.debit), amount(entry.credit)])
    );
  };

  if (!token) {
    return (
      <PageSkeleton />
    );
  }

  return (
    <AccountingReportShell
      badge="Accounting"
      title="Journal Entries Report"
      description="Audit trail of account movements with debit and credit verification."
      error={error}
      actions={
        <>
          <button type="button" onClick={exportCsv} disabled={entries.length === 0} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-50">
            <Download className="h-4 w-4" /> Export CSV
          </button>
          <button type="button" onClick={() => fetchReport()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button type="button" onClick={() => router.push('/dashboard/reports')} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20">
            <ArrowLeft className="h-4 w-4" /> Reports Hub
          </button>
        </>
      }
    >
      {selectedCompany ? <p className="text-xs text-black font-semibold">{selectedCompany.name} · {currency}</p> : null}

      <SummaryCards
        items={[
          { label: 'Entries', value: String(summary.entries_count) },
          { label: 'Total Debit', value: `${currency} ${amount(summary.total_debit)}`, valueClass: 'text-emerald-700' },
          { label: 'Total Credit', value: `${currency} ${amount(summary.total_credit)}`, valueClass: 'text-rose-700' },
          { label: 'Balanced', value: Math.abs(summary.total_debit - summary.total_credit) < 0.01 ? 'Yes' : 'No', valueClass: 'text-violet-700' },
        ]}
      />

      <ReportFilters
        companies={companies}
        selectedCompanyId={selectedCompanyId}
        onCompanyChange={setSelectedCompanyId}
        fromDate={fromDate}
        toDate={toDate}
        onFromDateChange={setFromDate}
        onToDateChange={setToDate}
        onApply={() => fetchReport()}
        onReset={() => {
          const nextFrom = monthStartIso();
          const nextTo = todayIso();
          setFromDate(nextFrom);
          setToDate(nextTo);
          fetchReport({ from_date: nextFrom, to_date: nextTo });
        }}
        loadingCompanies={loadingCompanies}
      />

      <ReportTable title="Journal Entries" subtitle="Period account movements for accountant verification." countLabel={`${entries.length} entries`} loading={loading} hasData={entries.length > 0} emptyTitle="No journal entries">
        <div className="overflow-x-auto rounded-xl border border-violet-100">
          <table className="min-w-full text-xs text-black">
            <thead className="bg-violet-50/70 text-[10px] font-bold uppercase tracking-wider">
              <tr>
                <th className="px-3 py-3 text-left">Date</th>
                <th className="px-3 py-3 text-left">Voucher</th>
                <th className="px-3 py-3 text-left">Description</th>
                <th className="px-3 py-3 text-right">Debit</th>
                <th className="px-3 py-3 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-violet-50 bg-white">
              {entries.map((entry, index) => (
                <tr key={`${entry.voucher}-${index}`} className="hover:bg-violet-50/40">
                  <td className="px-3 py-2.5 whitespace-nowrap">{entry.date}</td>
                  <td className="px-3 py-2.5 font-semibold">{entry.voucher}</td>
                  <td className="px-3 py-2.5">{entry.description}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{entry.debit > 0 ? amount(entry.debit) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">{entry.credit > 0 ? amount(entry.credit) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportTable>
    </AccountingReportShell>
  );
}
