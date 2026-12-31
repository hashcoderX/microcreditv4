'use client';

import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { BellRing, CheckCircle2, FileText, MessageSquare, Printer, RefreshCw, Save, Search, XCircle } from 'lucide-react';

/**
 * Company settings → Arrears reminders (admins only, checked on the server).
 * Lists active loans in arrears, then sends SMS (needs the SMS gateway) or prints letters
 * (needs a reminder / arrears letter template for the branch). Nothing here changes a loan.
 */

type ReminderModule = 'microfinance' | 'finance' | 'speed_draft' | 'mortgage';
type LetterKind = 'reminder' | 'final';

type Settings = {
  min_installments_late: number;
  min_arrears_amount: number;
  resend_after_days: number;
  pay_within_days: number;
  sms_template: string;
};

type LetterStatus = {
  type: string;
  label: string;
  uploaded: boolean;
  template_label: string | null;
  file_name: string | null;
  analysis_status: string | null;
  analysis_message: string | null;
};

type SettingsResponse = {
  settings: Settings;
  default_sms_template: string;
  placeholders: string[];
  status: {
    sms: { enabled: boolean; provider: string };
    letters: Record<ReminderModule, Record<LetterKind, LetterStatus>>;
    today: string;
  };
};

type ReminderRow = {
  id: number;
  reference: string;
  customer_name: string;
  customer_code: string;
  phone: string;
  phone_ok: boolean;
  product: string;
  officer: string;
  branch_id: number;
  branch: string;
  loan_amount: number;
  installment_amount: number;
  arrears: number;
  installments_late: number;
  outstanding: number | null;
  next_due_date: string | null;
  last_payment_date: string | null;
  last_sms_at: string | null;
  last_letter_at: string | null;
  sms_wait_until: string | null;
  sms_text: string;
};

type ListResponse = {
  rows: ReminderRow[];
  summary: { loans: number; arrears: number; with_phone: number; sms_due: number };
  filters: { min_installments_late: number; min_arrears_amount: number };
};

type SmsResult = { id: number; reference: string; result: 'sent' | 'failed' | 'skipped'; message: string };

const MODULES: { key: ReminderModule; label: string }[] = [
  { key: 'microfinance', label: 'Microfinance' },
  { key: 'finance', label: 'Finance leasing' },
  { key: 'speed_draft', label: 'Speed Draft' },
  { key: 'mortgage', label: 'Mortgage' },
];

const SMS_BATCH = 50;
const MAX_LETTERS = 100;

const money = (value: number | null | undefined) =>
  value === null || value === undefined ? '-' : Number(value).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const late = (value: number) => (Math.abs(value - Math.round(value)) < 0.005 ? String(Math.round(value)) : value.toFixed(1));
const errorText = (err: unknown, fallback: string) =>
  axios.isAxiosError(err) && typeof err.response?.data?.message === 'string' ? err.response.data.message : fallback;

/** Error text from a failed file download (the body is a Blob). */
async function blobErrorText(err: unknown, fallback: string): Promise<string> {
  if (axios.isAxiosError(err) && err.response?.data instanceof Blob) {
    try {
      const parsed = JSON.parse(await err.response.data.text());
      if (typeof parsed?.message === 'string') return parsed.message;
    } catch {
      /* not JSON */
    }
  }
  return errorText(err, fallback);
}

export default function ArrearsRemindersPanel({ token, companies }: { token: string; companies: Array<{ id: number; name: string }> }) {
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}`, Accept: 'application/json' }), [token]);
  const [module, setModule] = useState<ReminderModule>('microfinance');
  const [branchId, setBranchId] = useState<number>(0);

  // Settings + what is ready
  const [config, setConfig] = useState<SettingsResponse | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Loans list
  const [minInstallments, setMinInstallments] = useState<string>('');
  const [minAmount, setMinAmount] = useState<string>('');
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState<{ minInstallments: string; minAmount: string }>({ minInstallments: '', minAmount: '' });
  const [listVersion, setListVersion] = useState(0);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [listResult, setListResult] = useState<{ key: string; data: ListResponse | null; error: string | null } | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<number, boolean>>({});

  // Actions
  const [confirmSms, setConfirmSms] = useState(false);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const [smsResults, setSmsResults] = useState<SmsResult[] | null>(null);
  const [printing, setPrinting] = useState<LetterKind | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    axios
      .get('/api/arrears-reminders/settings', { headers, params: { branch_id: branchId || undefined } })
      .then((res) => {
        const data = res.data as SettingsResponse;
        setConfig(data);
        setForm((current) => current ?? data.settings);
        setSettingsError(null);
      })
      .catch((err) => setSettingsError(errorText(err, 'Could not load the reminder settings.')));
  }, [token, headers, branchId, settingsVersion]);

  // Loans list: reloads when the module, branch, applied minimums or listVersion change.
  const listKey = JSON.stringify([module, branchId, applied.minInstallments, applied.minAmount, listVersion]);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get('/api/arrears-reminders', {
        headers,
        signal: controller.signal,
        params: {
          module,
          branch_id: branchId || undefined,
          min_installments_late: applied.minInstallments === '' ? undefined : applied.minInstallments,
          min_arrears_amount: applied.minAmount === '' ? undefined : applied.minAmount,
        },
      })
      .then((res) => setListResult({ key: listKey, data: res.data as ListResponse, error: null }))
      .catch((err) => {
        if (axios.isCancel(err)) return;
        setListResult({ key: listKey, data: null, error: errorText(err, 'Could not load the loans in arrears.') });
      });
    return () => controller.abort();
  }, [token, headers, module, branchId, applied, listKey]);
  const loading = !!token && listResult?.key !== listKey;
  const list = listResult?.data ?? null;
  const error = settingsError || (loading ? null : listResult?.error ?? null);

  /** Clears ticks and messages, then loads the list again. */
  const reloadList = (keepMessages = false) => {
    setSelected({});
    setConfirmSms(false);
    if (!keepMessages) {
      setSmsResults(null);
      setNotice(null);
    }
    setListVersion((n) => n + 1);
  };
  const changeModule = (next: ReminderModule) => {
    setModule(next);
    reloadList();
  };
  const changeBranch = (next: number) => {
    setBranchId(next);
    reloadList();
  };

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const all = list?.rows ?? [];
    if (!term) return all;
    return all.filter((row) =>
      [row.reference, row.customer_name, row.customer_code, row.phone, row.officer, row.product, row.branch].some((value) => (value || '').toLowerCase().includes(term))
    );
  }, [list, search]);

  const selectedRows = (list?.rows ?? []).filter((row) => selected[row.id]);
  const smsReadyRows = selectedRows.filter((row) => row.phone_ok && !row.sms_wait_until);
  const allShownSelected = rows.length > 0 && rows.every((row) => selected[row.id]);
  const smsEnabled = !!config?.status.sms.enabled;
  const letters = config?.status.letters[module];

  const toggleAllShown = () => {
    const next = { ...selected };
    rows.forEach((row) => {
      next[row.id] = !allShownSelected;
    });
    setSelected(next);
  };

  const selectSmsDue = () => {
    const next: Record<number, boolean> = {};
    rows.forEach((row) => {
      if (row.phone_ok && !row.sms_wait_until) next[row.id] = true;
    });
    setSelected(next);
  };

  const saveSettings = async () => {
    if (!form) return;
    setSavingSettings(true);
    setSettingsNotice(null);
    try {
      const res = await axios.post('/api/arrears-reminders/settings', form, { headers });
      setForm(res.data.settings);
      setSettingsNotice({ ok: true, text: 'Saved. Click "Show loans" to use the new minimums.' });
      setMinInstallments('');
      setMinAmount('');
      setSettingsVersion((n) => n + 1);
    } catch (err) {
      setSettingsNotice({ ok: false, text: errorText(err, 'Could not save the settings.') });
    } finally {
      setSavingSettings(false);
    }
  };

  const sendSms = async () => {
    if (!list || smsReadyRows.length === 0) return;
    const ids = smsReadyRows.map((row) => row.id);
    const results: SmsResult[] = [];
    setConfirmSms(false);
    setNotice(null);
    setSending({ done: 0, total: ids.length });
    try {
      for (let start = 0; start < ids.length; start += SMS_BATCH) {
        const res = await axios.post(
          '/api/arrears-reminders/sms',
          {
            module,
            branch_id: branchId || undefined,
            ids: ids.slice(start, start + SMS_BATCH),
            min_installments_late: list.filters.min_installments_late,
            min_arrears_amount: list.filters.min_arrears_amount,
          },
          { headers }
        );
        results.push(...((res.data?.results ?? []) as SmsResult[]));
        setSending({ done: Math.min(start + SMS_BATCH, ids.length), total: ids.length });
      }
      setNotice({ ok: true, text: `SMS finished: ${results.filter((r) => r.result === 'sent').length} sent, ${results.filter((r) => r.result === 'failed').length} failed, ${results.filter((r) => r.result === 'skipped').length} skipped.` });
    } catch (err) {
      setNotice({ ok: false, text: errorText(err, 'Sending stopped. Check the results below and the SMS report.') });
    } finally {
      setSmsResults(results);
      setSending(null);
      reloadList(true);
    }
  };

  const printLetters = async (kind: LetterKind) => {
    if (selectedRows.length === 0) return;
    if (selectedRows.length > MAX_LETTERS) {
      setNotice({ ok: false, text: `Pick ${MAX_LETTERS} loans or fewer for one print.` });
      return;
    }
    setPrinting(kind);
    setNotice(null);
    try {
      const res = await axios.post(
        '/api/arrears-reminders/letters',
        { module, kind, branch_id: branchId || undefined, ids: selectedRows.map((row) => row.id) },
        { headers: { ...headers, Accept: 'application/pdf, application/json' }, responseType: 'blob' }
      );
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const opened = window.open(url, '_blank');
      if (!opened) {
        const link = document.createElement('a');
        link.href = url;
        link.download = `arrears-letters-${module}.pdf`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setNotice({ ok: true, text: `${res.headers['x-letters-count'] || selectedRows.length} letter(s) ready to print (one per page).` });
      reloadList(true);
    } catch (err) {
      setNotice({ ok: false, text: await blobErrorText(err, 'Could not create the letters.') });
    } finally {
      setPrinting(null);
    }
  };

  const letterReady = (kind: LetterKind) => {
    const item = letters?.[kind];
    return !!item?.uploaded && item.analysis_status !== 'unsupported' && item.analysis_status !== 'failed';
  };
  const previewRow = rows[0] ?? list?.rows[0];
  const inputClass = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-black';

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-900 flex gap-3">
        <BellRing className="h-5 w-5 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Arrears reminders</p>
          <p>
            Lists active loans that are behind on their installments. Tick loans, then send an SMS (when the SMS gateway is on) or
            print letters (when a letter template is uploaded in Document templates). Nothing here changes a loan. Every SMS and
            letter is saved, so the list shows when each customer was last reminded.
          </p>
        </div>
      </div>

      {/* What is ready */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className={`rounded-xl border px-4 py-3 ${smsEnabled ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
          <p className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <MessageSquare className="h-4 w-4" /> SMS gateway
          </p>
          <p className="mt-1 text-xs text-slate-700">
            {config ? (smsEnabled ? `On${config.status.sms.provider ? ` (${config.status.sms.provider})` : ''}. SMS can be sent.` : 'Off. Set it up in the "SMS gateway" tab to send SMS.') : 'Checking…'}
          </p>
        </div>
        {(['reminder', 'final'] as LetterKind[]).map((kind) => {
          const item = letters?.[kind];
          const ready = letterReady(kind);
          return (
            <div key={kind} className={`rounded-xl border px-4 py-3 ${ready ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
              <p className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <FileText className="h-4 w-4" /> {kind === 'reminder' ? 'Reminder letter' : 'Final / legal letter'}
              </p>
              <p className="mt-1 text-xs text-slate-700">
                {!item
                  ? 'Checking…'
                  : item.uploaded
                    ? `${item.template_label}${item.file_name ? ` – ${item.file_name}` : ''}${item.analysis_status === 'failed' || item.analysis_status === 'unsupported' ? ` (cannot be filled: ${item.analysis_message || 'check the template'})` : ''}`
                    : `No "${item.label}" template for this branch. Upload one in the "Document templates" tab.`}
              </p>
            </div>
          );
        })}
      </div>

      {/* Settings */}
      {form && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <p className="text-sm font-bold text-slate-800">Reminder settings</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="text-xs font-semibold text-slate-600">
              Remind when installments late ≥
              <input type="number" min={0} step="0.5" value={form.min_installments_late} onChange={(e) => setForm({ ...form, min_installments_late: Number(e.target.value) })} className={inputClass} />
              <span className="font-normal text-slate-500">Arrears ÷ installment. 0 = any late amount.</span>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              And arrears at least (LKR)
              <input type="number" min={0} step="100" value={form.min_arrears_amount} onChange={(e) => setForm({ ...form, min_arrears_amount: Number(e.target.value) })} className={inputClass} />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Do not SMS the same loan again for (days)
              <input type="number" min={0} step="1" value={form.resend_after_days} onChange={(e) => setForm({ ...form, resend_after_days: Number(e.target.value) })} className={inputClass} />
              <span className="font-normal text-slate-500">0 = no wait.</span>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Customer must pay within (days)
              <input type="number" min={0} step="1" value={form.pay_within_days} onChange={(e) => setForm({ ...form, pay_within_days: Number(e.target.value) })} className={inputClass} />
              <span className="font-normal text-slate-500">Used for the &quot;pay by&quot; date in SMS and letters.</span>
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-600">
            SMS text
            <textarea value={form.sms_template} onChange={(e) => setForm({ ...form, sms_template: e.target.value })} rows={3} maxLength={640} className={inputClass} />
          </label>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500">Add:</span>
            {(config?.placeholders ?? []).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setForm({ ...form, sms_template: `${form.sms_template}${form.sms_template.endsWith(' ') ? '' : ' '}{{${key}}}` })}
                className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-slate-700 hover:bg-slate-100"
              >
                {`{{${key}}}`}
              </button>
            ))}
            <button type="button" onClick={() => config && setForm({ ...form, sms_template: config.default_sms_template })} className="ml-1 font-semibold text-cyan-700 hover:underline">
              Use default text
            </button>
            <span className="ml-auto text-slate-500">{form.sms_template.length} characters (about {Math.max(1, Math.ceil(form.sms_template.length / 160))} SMS before names are filled in)</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={saveSettings} disabled={savingSettings} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-900 disabled:opacity-60">
              <Save className="h-3.5 w-3.5" /> {savingSettings ? 'Saving…' : 'Save settings'}
            </button>
            {settingsNotice && <span className={`text-xs font-semibold ${settingsNotice.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{settingsNotice.text}</span>}
          </div>
        </div>
      )}

      {/* Run reminder */}
      <div className="flex flex-wrap items-end gap-2">
        {MODULES.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => changeModule(item.key)}
            className={`rounded-full px-3.5 py-2 text-xs font-bold transition ${module === item.key ? 'bg-slate-700 text-white shadow-md' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
          >
            {item.label}
          </button>
        ))}
        <label className="ml-auto text-xs font-semibold text-slate-600">
          Branch
          <select value={branchId} onChange={(e) => changeBranch(Number(e.target.value) || 0)} className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-black">
            <option value={0}>All branches</option>
            {companies.map((company) => (
              <option key={company.id} value={company.id}>{company.name}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Installments late ≥
          <input type="number" min={0} step="0.5" value={minInstallments} placeholder={String(config?.settings.min_installments_late ?? '')} onChange={(e) => setMinInstallments(e.target.value)} className="mt-1 block w-28 rounded-lg border border-slate-200 px-3 py-2 text-sm text-black" />
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Arrears ≥ (LKR)
          <input type="number" min={0} step="100" value={minAmount} placeholder={String(config?.settings.min_arrears_amount ?? '')} onChange={(e) => setMinAmount(e.target.value)} className="mt-1 block w-32 rounded-lg border border-slate-200 px-3 py-2 text-sm text-black" />
        </label>
        <button type="button" onClick={() => { setApplied({ minInstallments, minAmount }); reloadList(); }} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-cyan-700 disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Loading…' : 'Show loans'}
        </button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</div>}
      {notice && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-semibold ${notice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>{notice.text}</div>
      )}

      {list && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Loans to remind', value: String(list.summary.loans), sub: `Installments late ≥ ${late(list.filters.min_installments_late)}, arrears ≥ ${money(list.filters.min_arrears_amount)}` },
            { label: 'Arrears of these loans', value: money(list.summary.arrears), sub: 'Stored arrears (active loans)' },
            { label: 'With a phone number', value: String(list.summary.with_phone), sub: `${list.summary.loans - list.summary.with_phone} without` },
            { label: 'SMS can be sent now', value: String(list.summary.sms_due), sub: `Others got an SMS in the last ${config?.settings.resend_after_days ?? '-'} days` },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{card.label}</p>
              <p className="mt-1 text-lg font-extrabold text-slate-800 tabular-nums">{card.value}</p>
              <p className="text-xs text-slate-500">{card.sub}</p>
            </div>
          ))}
        </div>
      )}

      {previewRow && form && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          <span className="font-bold text-slate-800">SMS example ({previewRow.reference}):</span> {previewRow.sms_text}
          <span className="block text-slate-500 mt-0.5">Uses the saved SMS text. Save the settings first if you changed it.</span>
        </div>
      )}

      {list && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-800">{selectedRows.length} selected</span>
            <button type="button" onClick={selectSmsDue} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Tick all that can get an SMS</button>
            <button type="button" onClick={() => setSelected({})} disabled={selectedRows.length === 0} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Clear</button>
            <div className="ml-auto flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setConfirmSms(true)}
                disabled={!smsEnabled || smsReadyRows.length === 0 || !!sending}
                title={!smsEnabled ? 'Turn on the SMS gateway first' : undefined}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {sending ? `Sending ${sending.done}/${sending.total}…` : `Send SMS (${smsReadyRows.length})`}
              </button>
              {(['reminder', 'final'] as LetterKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => void printLetters(kind)}
                  disabled={!letterReady(kind) || selectedRows.length === 0 || printing !== null}
                  title={!letterReady(kind) ? 'Upload this letter template in Document templates first' : undefined}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {printing === kind ? 'Creating PDF…' : `${kind === 'reminder' ? 'Print reminder letters' : 'Print final letters'} (${selectedRows.length})`}
                </button>
              ))}
            </div>
          </div>
          {selectedRows.length > smsReadyRows.length && smsEnabled && (
            <p className="text-[11px] text-slate-500">
              {selectedRows.length - smsReadyRows.length} selected loan(s) will not get an SMS (no valid phone, or SMS sent recently). They can still get a letter.
            </p>
          )}
          {confirmSms && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2">
              <span className="text-xs font-bold text-emerald-900">
                Send a reminder SMS to {smsReadyRows.length} customer(s) now? This sends real messages and uses SMS credit.
              </span>
              <button type="button" onClick={() => void sendSms()} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700">Yes, send now</button>
              <button type="button" onClick={() => setConfirmSms(false)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700">Cancel</button>
            </div>
          )}
        </div>
      )}

      {smsResults && smsResults.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-sm font-bold text-slate-800">SMS results</p>
          <ul className="mt-2 max-h-48 overflow-y-auto space-y-0.5 text-xs">
            {smsResults.map((item) => (
              <li key={`${item.id}-${item.result}`} className="flex items-start gap-1.5">
                {item.result === 'sent' ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5" /> : <XCircle className={`h-3.5 w-3.5 mt-0.5 ${item.result === 'failed' ? 'text-rose-600' : 'text-slate-400'}`} />}
                <span><span className="font-semibold">{item.reference}</span>: {item.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {list && (
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
            <Search className="h-4 w-4 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search loan, customer, phone, officer…" className="w-full bg-transparent text-sm text-black placeholder:text-slate-500 outline-none" />
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs text-black">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left"><input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} disabled={rows.length === 0} title="Tick all shown" /></th>
                  <th className="px-3 py-2 text-left">Loan</th>
                  <th className="px-3 py-2 text-left">Customer</th>
                  <th className="px-3 py-2 text-left">Phone</th>
                  <th className="px-3 py-2 text-right">Installments late</th>
                  <th className="px-3 py-2 text-right">Arrears</th>
                  <th className="px-3 py-2 text-right">Still owed</th>
                  <th className="px-3 py-2 text-left">Last paid</th>
                  <th className="px-3 py-2 text-left">Last SMS</th>
                  <th className="px-3 py-2 text-left">Last letter</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-10 text-center text-sm text-slate-500">
                      {loading ? 'Loading…' : 'No loans meet the reminder minimums.'}
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={!!selected[row.id]} onChange={(e) => setSelected((prev) => ({ ...prev, [row.id]: e.target.checked }))} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-bold text-slate-800 whitespace-nowrap">{row.reference}</div>
                      <div className="text-[11px] text-slate-500">{[row.product, row.branch].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div>{row.customer_name || '-'}</div>
                      <div className="text-[11px] text-slate-500">{[row.customer_code, row.officer].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.phone_ok ? row.phone : <span className="font-semibold text-rose-600">{row.phone || 'No phone'}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{late(row.installments_late)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-bold text-rose-700">{money(row.arrears)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(row.outstanding)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.last_payment_date || 'Never'}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.last_sms_at ? row.last_sms_at.slice(0, 10) : '-'}
                      {row.sms_wait_until && <div className="text-[11px] text-amber-700">next after {row.sms_wait_until}</div>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.last_letter_at ? row.last_letter_at.slice(0, 10) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
