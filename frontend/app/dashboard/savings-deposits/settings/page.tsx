'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { ArrowLeft, Save, ShieldCheck, SlidersHorizontal, Zap } from 'lucide-react';
import {
  SAVINGS_ACCOUNT_TYPES,
  SAVINGS_INTEREST_TYPES,
  formatAccountTypeLabel,
  formatInterestTypeLabel,
  type SavingsAccountType,
  type SavingsInterestType,
} from '@/lib/savingsAccountConfig';

type SavingsSettingsApiConfig = {
  minimum_hold_amount: number;
  minimum_opening_deposit: number;
  maximum_daily_withdrawal_amount: number;
  withdrawal_requires_reference: boolean;
  auto_apply_default_interest: boolean;
  allow_early_fixed_deposit_withdrawal: boolean;
  fixed_deposit_lock_months: number;
  interest_posting_frequency: 'monthly' | 'quarterly' | 'semi_annual' | 'annual' | 'maturity';
  default_interest_rates: Record<SavingsAccountType, number>;
  default_interest_types: Record<SavingsAccountType, SavingsInterestType>;
};

type SavingsSettingsFormState = {
  minimum_hold_amount: string;
  minimum_opening_deposit: string;
  maximum_daily_withdrawal_amount: string;
  withdrawal_requires_reference: boolean;
  auto_apply_default_interest: boolean;
  allow_early_fixed_deposit_withdrawal: boolean;
  fixed_deposit_lock_months: string;
  interest_posting_frequency: 'monthly' | 'quarterly' | 'semi_annual' | 'annual' | 'maturity';
  default_interest_rates: Record<SavingsAccountType, string>;
  default_interest_types: Record<SavingsAccountType, SavingsInterestType>;
};

const DEFAULT_FORM: SavingsSettingsFormState = {
  minimum_hold_amount: '0',
  minimum_opening_deposit: '0',
  maximum_daily_withdrawal_amount: '0',
  withdrawal_requires_reference: false,
  auto_apply_default_interest: true,
  allow_early_fixed_deposit_withdrawal: true,
  fixed_deposit_lock_months: '12',
  interest_posting_frequency: 'monthly',
  default_interest_rates: {
    savings: '4.5',
    current: '0',
    fixed_deposit: '10.5',
    investment: '12',
  },
  default_interest_types: {
    savings: 'simple_interest',
    current: 'simple_interest',
    fixed_deposit: 'maturity_payout',
    investment: 'compound_interest',
  },
};

const inputClass =
  'w-full rounded-xl border border-amber-200/80 bg-white px-3.5 py-2.5 text-sm text-black shadow-sm transition focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200/80 [color-scheme:light]';

const ACCOUNT_TYPES = SAVINGS_ACCOUNT_TYPES.map((row) => row.value as SavingsAccountType);
const INTEREST_TYPE_VALUES = new Set(SAVINGS_INTEREST_TYPES.map((row) => row.value as SavingsInterestType));

function toNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return parsed;
}

function mapApiToForm(config: SavingsSettingsApiConfig): SavingsSettingsFormState {
  return {
    minimum_hold_amount: String(config.minimum_hold_amount ?? 0),
    minimum_opening_deposit: String(config.minimum_opening_deposit ?? 0),
    maximum_daily_withdrawal_amount: String(config.maximum_daily_withdrawal_amount ?? 0),
    withdrawal_requires_reference: Boolean(config.withdrawal_requires_reference),
    auto_apply_default_interest: Boolean(config.auto_apply_default_interest),
    allow_early_fixed_deposit_withdrawal: Boolean(config.allow_early_fixed_deposit_withdrawal),
    fixed_deposit_lock_months: String(config.fixed_deposit_lock_months ?? 0),
    interest_posting_frequency: config.interest_posting_frequency || 'monthly',
    default_interest_rates: {
      savings: String(config.default_interest_rates?.savings ?? 0),
      current: String(config.default_interest_rates?.current ?? 0),
      fixed_deposit: String(config.default_interest_rates?.fixed_deposit ?? 0),
      investment: String(config.default_interest_rates?.investment ?? 0),
    },
    default_interest_types: {
      savings: (config.default_interest_types?.savings || 'simple_interest') as SavingsInterestType,
      current: (config.default_interest_types?.current || 'simple_interest') as SavingsInterestType,
      fixed_deposit: (config.default_interest_types?.fixed_deposit || 'maturity_payout') as SavingsInterestType,
      investment: (config.default_interest_types?.investment || 'compound_interest') as SavingsInterestType,
    },
  };
}

export default function SavingsSettingsPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applyingInterest, setApplyingInterest] = useState(false);
  const [form, setForm] = useState<SavingsSettingsFormState>(DEFAULT_FORM);
  // Sri Lanka business date (toISOString gives the UTC date, which is yesterday before 05:30).
  const [manualInterestDate, setManualInterestDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  );
  const [confirmInterestOpen, setConfirmInterestOpen] = useState(false);
  const [manualApplySavings, setManualApplySavings] = useState(true);
  const [manualApplyInvestment, setManualApplyInvestment] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const t = localStorage.getItem('token');
    if (!t) {
      router.push('/');
      return;
    }

    setToken(t);
  }, [router]);

  useEffect(() => {
    if (!token) return;

    const loadSettings = async () => {
      setLoading(true);
      setNotice(null);
      try {
        const response = await axios.get('/api/system/savings-deposits-settings', {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });

        const config = response.data?.config;
        if (config && typeof config === 'object') {
          setForm(mapApiToForm(config as SavingsSettingsApiConfig));
        } else {
          setForm(DEFAULT_FORM);
        }
      } catch (error: any) {
        setNotice({
          type: 'error',
          text: error?.response?.data?.message || 'Failed to load savings settings.',
        });
      } finally {
        setLoading(false);
      }
    };

    void loadSettings();
  }, [token]);

  const frequencyLabel = useMemo(() => {
    if (form.interest_posting_frequency === 'semi_annual') return 'Semi Annual';
    return form.interest_posting_frequency.charAt(0).toUpperCase() + form.interest_posting_frequency.slice(1);
  }, [form.interest_posting_frequency]);

  const updateRate = (accountType: SavingsAccountType, value: string) => {
    setForm((prev) => ({
      ...prev,
      default_interest_rates: {
        ...prev.default_interest_rates,
        [accountType]: value,
      },
    }));
  };

  const updateType = (accountType: SavingsAccountType, value: string) => {
    const normalized = value as SavingsInterestType;
    if (!INTEREST_TYPE_VALUES.has(normalized)) return;

    setForm((prev) => ({
      ...prev,
      default_interest_types: {
        ...prev.default_interest_types,
        [accountType]: normalized,
      },
    }));
  };

  const saveSettings = async () => {
    if (!token) return;

    setSaving(true);
    setNotice(null);

    const payload = {
      minimum_hold_amount: Math.max(toNumber(form.minimum_hold_amount), 0),
      minimum_opening_deposit: Math.max(toNumber(form.minimum_opening_deposit), 0),
      maximum_daily_withdrawal_amount: Math.max(toNumber(form.maximum_daily_withdrawal_amount), 0),
      withdrawal_requires_reference: Boolean(form.withdrawal_requires_reference),
      auto_apply_default_interest: Boolean(form.auto_apply_default_interest),
      allow_early_fixed_deposit_withdrawal: Boolean(form.allow_early_fixed_deposit_withdrawal),
      fixed_deposit_lock_months: Math.max(Math.round(toNumber(form.fixed_deposit_lock_months)), 0),
      interest_posting_frequency: form.interest_posting_frequency,
      default_interest_rates: {
        savings: Math.max(toNumber(form.default_interest_rates.savings), 0),
        current: Math.max(toNumber(form.default_interest_rates.current), 0),
        fixed_deposit: Math.max(toNumber(form.default_interest_rates.fixed_deposit), 0),
        investment: Math.max(toNumber(form.default_interest_rates.investment), 0),
      },
      default_interest_types: {
        savings: form.default_interest_types.savings,
        current: form.default_interest_types.current,
        fixed_deposit: form.default_interest_types.fixed_deposit,
        investment: form.default_interest_types.investment,
      },
    };

    try {
      const response = await axios.post('/api/system/savings-deposits-settings', payload, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });

      const config = response.data?.config;
      if (config && typeof config === 'object') {
        setForm(mapApiToForm(config as SavingsSettingsApiConfig));
      }

      setNotice({ type: 'success', text: response.data?.message || 'Savings settings saved.' });
    } catch (error: any) {
      setNotice({
        type: 'error',
        text: error?.response?.data?.message || 'Failed to save savings settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  // First call opens a confirmation (this credits real money to customer accounts).
  const applyInterestManual = async (confirmed = false) => {
    if (!token || applyingInterest) return;

    const accountTypes: string[] = [];
    if (manualApplySavings) accountTypes.push('savings');
    if (manualApplyInvestment) accountTypes.push('investment');

    if (accountTypes.length === 0) {
      setNotice({ type: 'error', text: 'Select at least one account type (Savings or Investment).' });
      return;
    }

    if (!confirmed) {
      setConfirmInterestOpen(true);
      return;
    }
    setConfirmInterestOpen(false);

    setApplyingInterest(true);
    setNotice(null);

    try {
      const response = await axios.post(
        '/api/system/savings-deposits-settings/apply-interest-manual',
        {
          date: manualInterestDate || undefined,
          account_types: accountTypes,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }
      );

      const baseMessage = String(response.data?.message || 'Manual interest posting completed.');
      const runDate = String(response.data?.run_date || manualInterestDate || '').trim();
      const types = Array.isArray(response.data?.account_types)
        ? (response.data.account_types as string[]).join(', ')
        : accountTypes.join(', ');

      // The server output says how many accounts got interest and how many were skipped
      // (already credited for that month, zero balance, or 0% rate).
      const output = String(response.data?.output || '');
      const counts = output.match(/Credited:\s*(\d+),\s*Skipped:\s*(\d+)/i);
      const countText = counts ? ` Credited: ${counts[1]} account(s). Skipped: ${counts[2]}.` : '';

      setNotice({
        type: 'success',
        text: `${baseMessage}${runDate ? ` Date: ${runDate}.` : ''} Types: ${types}.${countText}`,
      });
    } catch (error: any) {
      setNotice({
        type: 'error',
        text: error?.response?.data?.message || 'Failed to run manual interest posting.',
      });
    } finally {
      setApplyingInterest(false);
    }
  };

  if (!token || loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-yellow-50 via-orange-50 to-amber-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-yellow-50 via-orange-50 to-amber-50 p-6 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 opacity-45">
        <div className="absolute -top-20 left-14 h-72 w-72 rounded-full bg-yellow-300 blur-3xl"></div>
        <div className="absolute top-20 right-8 h-80 w-80 rounded-full bg-orange-300 blur-3xl"></div>
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-amber-300 blur-3xl"></div>
      </div>

      <div className="relative z-10 max-w-none mx-auto space-y-6">
        <div className="rounded-3xl border border-white/80 bg-white/90 shadow-lg p-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-700">Bank Operations</p>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-1">Savings Settings</h1>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Control hold amount, default interest rates, withdrawal policy, and fixed deposit lock rules from one place.
            </p>
          </div>

          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => router.push('/dashboard/savings-deposits')}
              className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-amber-800 text-sm font-semibold inline-flex items-center gap-2"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => void saveSettings()}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-70"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>

        {notice ? (
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {notice.text}
          </div>
        ) : null}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <section className="rounded-2xl border border-amber-100 bg-white/90 p-5">
            <h2 className="text-lg font-bold text-slate-900 inline-flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-amber-600" />
              Withdrawal Controls
            </h2>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">Minimum Hold Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.minimum_hold_amount}
                  onChange={(e) => setForm((prev) => ({ ...prev, minimum_hold_amount: e.target.value }))}
                  className={inputClass}
                />
                <p className="text-[11px] text-slate-500 mt-1">Every account must keep at least this amount. A withdrawal that would go below it is blocked.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">Maximum Daily Withdrawal Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.maximum_daily_withdrawal_amount}
                  onChange={(e) => setForm((prev) => ({ ...prev, maximum_daily_withdrawal_amount: e.target.value }))}
                  className={inputClass}
                />
                <p className="text-[11px] text-slate-500 mt-1">Set 0 for no daily limit.</p>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2">
                <span className="text-sm font-medium text-slate-800">Withdrawal requires reference number</span>
                <input
                  type="checkbox"
                  checked={form.withdrawal_requires_reference}
                  onChange={(e) => setForm((prev) => ({ ...prev, withdrawal_requires_reference: e.target.checked }))}
                  className="h-4 w-4"
                />
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-amber-100 bg-white/90 p-5">
            <h2 className="text-lg font-bold text-slate-900 inline-flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-amber-600" />
              Account Opening Rules
            </h2>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">Minimum Opening Deposit</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.minimum_opening_deposit}
                  onChange={(e) => setForm((prev) => ({ ...prev, minimum_opening_deposit: e.target.value }))}
                  className={inputClass}
                />
                <p className="text-[11px] text-slate-500 mt-1">Smallest first deposit allowed when a new account is opened.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">Fixed Deposit Lock Months</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.fixed_deposit_lock_months}
                  onChange={(e) => setForm((prev) => ({ ...prev, fixed_deposit_lock_months: e.target.value }))}
                  className={inputClass}
                />
                <p className="text-[11px] text-slate-500 mt-1">A fixed deposit cannot be withdrawn for this many months, unless early withdrawal is allowed below.</p>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2">
                <span className="text-sm font-medium text-slate-800">Allow early fixed deposit withdrawal</span>
                <input
                  type="checkbox"
                  checked={form.allow_early_fixed_deposit_withdrawal}
                  onChange={(e) => setForm((prev) => ({ ...prev, allow_early_fixed_deposit_withdrawal: e.target.checked }))}
                  className="h-4 w-4"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2">
                <span className="text-sm font-medium text-slate-800">Fill in the default interest rate when an account is opened without a rate</span>
                <input
                  type="checkbox"
                  checked={form.auto_apply_default_interest}
                  onChange={(e) => setForm((prev) => ({ ...prev, auto_apply_default_interest: e.target.checked }))}
                  className="h-4 w-4"
                />
              </label>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">Interest Posting Frequency</label>
                <select
                  value={form.interest_posting_frequency}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      interest_posting_frequency: e.target.value as SavingsSettingsFormState['interest_posting_frequency'],
                    }))
                  }
                  className={inputClass}
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="semi_annual">Semi Annual</option>
                  <option value="annual">Annual</option>
                  <option value="maturity">On Maturity</option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1">Current: {frequencyLabel}. Note: the system currently posts interest every month (last day of the month), whatever is chosen here.</p>
              </div>
            </div>
          </section>
        </div>

        <section className="rounded-2xl border border-amber-100 bg-white/90 p-5">
          <h2 className="text-lg font-bold text-slate-900">Default Interest Rates</h2>
          <p className="mt-1 mb-4 text-sm text-amber-800">Important: monthly interest posting uses <span className="font-semibold">these rates for every account of that type</span>. The rate typed on each individual account is not used for posting.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ACCOUNT_TYPES.map((accountType) => (
              <div key={accountType} className="rounded-xl border border-amber-100 bg-amber-50/40 p-4">
                <p className="text-sm font-bold text-slate-900">{formatAccountTypeLabel(accountType)}</p>

                <div className="mt-3 space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">Default Interest Rate (%)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={form.default_interest_rates[accountType]}
                      onChange={(e) => updateRate(accountType, e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">Default Interest Type</label>
                    <select
                      value={form.default_interest_types[accountType]}
                      onChange={(e) => updateType(accountType, e.target.value)}
                      className={inputClass}
                    >
                      {SAVINGS_INTEREST_TYPES.map((interestType) => (
                        <option key={`${accountType}-${interestType.value}`} value={interestType.value}>
                          {formatInterestTypeLabel(interestType.value)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-amber-100 bg-white/90 p-5">
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center gap-2">
            <Zap className="h-5 w-5 text-amber-600" />
            Manual Interest Posting
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Credits one month of interest (balance × yearly rate ÷ 12) to every active account of the chosen types, for the month of the run date. Use it only when the automatic month-end run did not happen. An account is never credited twice for the same month.
          </p>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">Run Date</label>
              <input
                type="date"
                value={manualInterestDate}
                onChange={(e) => setManualInterestDate(e.target.value)}
                className={inputClass}
              />
            </div>

            <label className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2">
              <span className="text-sm font-medium text-slate-800">Apply for Savings</span>
              <input
                type="checkbox"
                checked={manualApplySavings}
                onChange={(e) => setManualApplySavings(e.target.checked)}
                className="h-4 w-4"
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2">
              <span className="text-sm font-medium text-slate-800">Apply for Investment</span>
              <input
                type="checkbox"
                checked={manualApplyInvestment}
                onChange={(e) => setManualApplyInvestment(e.target.checked)}
                className="h-4 w-4"
              />
            </label>
          </div>

          <div className="mt-4">
            <button
              type="button"
              onClick={() => void applyInterestManual(false)}
              disabled={applyingInterest}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-70"
            >
              <Zap className="h-4 w-4" />
              {applyingInterest ? 'Applying Interest...' : 'Apply Interest Now'}
            </button>
          </div>
        </section>
      </div>
      {confirmInterestOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4" role="dialog" aria-modal="true" aria-label="Confirm interest posting">
          <div className="w-full max-w-md rounded-2xl border border-amber-100 bg-white p-5 shadow-2xl">
            <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">This adds money to customer accounts</p>
            <h3 className="mt-1 text-lg font-extrabold text-slate-900">Post interest for {(() => {
              const d = new Date(`${manualInterestDate}T00:00:00`);
              return Number.isNaN(d.getTime()) ? manualInterestDate : d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
            })()}?</h3>
            <ul className="mt-3 space-y-1.5 rounded-xl border border-slate-200 p-3 text-sm text-slate-700">
              {manualApplySavings ? <li>Savings accounts at <span className="font-semibold">{form.default_interest_rates.savings}% a year</span></li> : null}
              {manualApplyInvestment ? <li>Investment accounts at <span className="font-semibold">{form.default_interest_rates.investment}% a year</span></li> : null}
            </ul>
            <p className="mt-3 text-xs text-slate-600">
              Each active account with a balance gets one month of interest at the rate above (the rate saved on each account is not used).
              Accounts already credited for this month are skipped. Rates shown are from this page; save the page first if you changed them.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmInterestOpen(false)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applyingInterest}
                onClick={() => void applyInterestManual(true)}
                className="flex-1 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                Yes, post interest
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
