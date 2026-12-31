'use client';

import PageSkeleton, { InlineSkeleton } from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  FileText,
  Globe,
  ListChecks,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Power,
  RefreshCw,
  Save,
  Settings,
  Trash2,
  Upload,
  Wallet,
  X,
  Scale,
  BellRing,
  Printer,
} from 'lucide-react';
import CompanyAccountingPanel from '@/app/components/accounting/CompanyAccountingPanel';
import { refreshCompanyLogo } from '@/app/components/CompanyLogo';
import { resolveStorageAssetUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import ArrearsCheckerPanel from '@/app/components/settings/ArrearsCheckerPanel';
import ArrearsRemindersPanel from '@/app/components/settings/ArrearsRemindersPanel';
import DeviceConnectPanel from '@/app/components/settings/DeviceConnectPanel';
import { isSuperAdminUser, readStoredAuthUser } from '@/lib/superAdmin';

type SettingsSection = 'profile' | 'accounting' | 'templates' | 'holidays' | 'penalty' | 'transfer_loans' | 'system' | 'sms' | 'whatsapp' | 'arrears_checker' | 'arrears_reminders' | 'connect_device';

const inputClass =
  'w-full rounded-xl border border-cyan-200/80 bg-white px-3.5 py-2.5 text-sm text-black shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-200/80 placeholder:text-slate-400 [color-scheme:light]';

const labelClass = 'block text-xs font-bold text-slate-700 mb-1.5';

const COUNTRY_OPTIONS = [
  'Afghanistan',
  'Albania',
  'Algeria',
  'Andorra',
  'Angola',
  'Antigua and Barbuda',
  'Argentina',
  'Armenia',
  'Australia',
  'Austria',
  'Azerbaijan',
  'Bahamas',
  'Bahrain',
  'Bangladesh',
  'Barbados',
  'Belarus',
  'Belgium',
  'Belize',
  'Benin',
  'Bhutan',
  'Bolivia',
  'Bosnia and Herzegovina',
  'Botswana',
  'Brazil',
  'Brunei',
  'Bulgaria',
  'Burkina Faso',
  'Burundi',
  'Cabo Verde',
  'Cambodia',
  'Cameroon',
  'Canada',
  'Central African Republic',
  'Chad',
  'Chile',
  'China',
  'Colombia',
  'Comoros',
  'Congo',
  'Costa Rica',
  'Cote d\'Ivoire',
  'Croatia',
  'Cuba',
  'Cyprus',
  'Czech Republic',
  'Democratic Republic of the Congo',
  'Denmark',
  'Djibouti',
  'Dominica',
  'Dominican Republic',
  'Ecuador',
  'Egypt',
  'El Salvador',
  'Equatorial Guinea',
  'Eritrea',
  'Estonia',
  'Eswatini',
  'Ethiopia',
  'Fiji',
  'Finland',
  'France',
  'Gabon',
  'Gambia',
  'Georgia',
  'Germany',
  'Ghana',
  'Greece',
  'Grenada',
  'Guatemala',
  'Guinea',
  'Guinea-Bissau',
  'Guyana',
  'Haiti',
  'Honduras',
  'Hungary',
  'Iceland',
  'India',
  'Indonesia',
  'Iran',
  'Iraq',
  'Ireland',
  'Israel',
  'Italy',
  'Jamaica',
  'Japan',
  'Jordan',
  'Kazakhstan',
  'Kenya',
  'Kiribati',
  'Kuwait',
  'Kyrgyzstan',
  'Laos',
  'Latvia',
  'Lebanon',
  'Lesotho',
  'Liberia',
  'Libya',
  'Liechtenstein',
  'Lithuania',
  'Luxembourg',
  'Madagascar',
  'Malawi',
  'Malaysia',
  'Maldives',
  'Mali',
  'Malta',
  'Marshall Islands',
  'Mauritania',
  'Mauritius',
  'Mexico',
  'Micronesia',
  'Moldova',
  'Monaco',
  'Mongolia',
  'Montenegro',
  'Morocco',
  'Mozambique',
  'Myanmar',
  'Namibia',
  'Nauru',
  'Nepal',
  'Netherlands',
  'New Zealand',
  'Nicaragua',
  'Niger',
  'Nigeria',
  'North Korea',
  'North Macedonia',
  'Norway',
  'Oman',
  'Pakistan',
  'Palau',
  'Panama',
  'Papua New Guinea',
  'Paraguay',
  'Peru',
  'Philippines',
  'Poland',
  'Portugal',
  'Qatar',
  'Romania',
  'Russia',
  'Rwanda',
  'Saint Kitts and Nevis',
  'Saint Lucia',
  'Saint Vincent and the Grenadines',
  'Samoa',
  'San Marino',
  'Sao Tome and Principe',
  'Saudi Arabia',
  'Senegal',
  'Serbia',
  'Seychelles',
  'Sierra Leone',
  'Singapore',
  'Slovakia',
  'Slovenia',
  'Solomon Islands',
  'Somalia',
  'South Africa',
  'South Korea',
  'South Sudan',
  'Spain',
  'Sri Lanka',
  'Sudan',
  'Suriname',
  'Sweden',
  'Switzerland',
  'Syria',
  'Taiwan',
  'Tajikistan',
  'Tanzania',
  'Thailand',
  'Timor-Leste',
  'Togo',
  'Tonga',
  'Trinidad and Tobago',
  'Tunisia',
  'Turkey',
  'Turkmenistan',
  'Tuvalu',
  'Uganda',
  'Ukraine',
  'United Arab Emirates',
  'United Kingdom',
  'United States',
  'Uruguay',
  'Uzbekistan',
  'Vanuatu',
  'Vatican City',
  'Venezuela',
  'Vietnam',
  'Yemen',
  'Zambia',
  'Zimbabwe',
].sort((a, b) => a.localeCompare(b));

const CURRENCY_OPTIONS = [
  { code: 'AED', name: 'UAE Dirham' },
  { code: 'AFN', name: 'Afghan Afghani' },
  { code: 'ALL', name: 'Albanian Lek' },
  { code: 'AMD', name: 'Armenian Dram' },
  { code: 'ANG', name: 'Netherlands Antillean Guilder' },
  { code: 'AOA', name: 'Angolan Kwanza' },
  { code: 'ARS', name: 'Argentine Peso' },
  { code: 'AUD', name: 'Australian Dollar' },
  { code: 'AWG', name: 'Aruban Florin' },
  { code: 'AZN', name: 'Azerbaijani Manat' },
  { code: 'BAM', name: 'Bosnia and Herzegovina Convertible Mark' },
  { code: 'BBD', name: 'Barbadian Dollar' },
  { code: 'BDT', name: 'Bangladeshi Taka' },
  { code: 'BGN', name: 'Bulgarian Lev' },
  { code: 'BHD', name: 'Bahraini Dinar' },
  { code: 'BIF', name: 'Burundian Franc' },
  { code: 'BMD', name: 'Bermudian Dollar' },
  { code: 'BND', name: 'Brunei Dollar' },
  { code: 'BOB', name: 'Bolivian Boliviano' },
  { code: 'BRL', name: 'Brazilian Real' },
  { code: 'BSD', name: 'Bahamian Dollar' },
  { code: 'BTN', name: 'Bhutanese Ngultrum' },
  { code: 'BWP', name: 'Botswana Pula' },
  { code: 'BYN', name: 'Belarusian Ruble' },
  { code: 'BZD', name: 'Belize Dollar' },
  { code: 'CAD', name: 'Canadian Dollar' },
  { code: 'CDF', name: 'Congolese Franc' },
  { code: 'CHF', name: 'Swiss Franc' },
  { code: 'CLP', name: 'Chilean Peso' },
  { code: 'CNY', name: 'Chinese Yuan' },
  { code: 'COP', name: 'Colombian Peso' },
  { code: 'CRC', name: 'Costa Rican Colon' },
  { code: 'CUP', name: 'Cuban Peso' },
  { code: 'CVE', name: 'Cape Verdean Escudo' },
  { code: 'CZK', name: 'Czech Koruna' },
  { code: 'DJF', name: 'Djiboutian Franc' },
  { code: 'DKK', name: 'Danish Krone' },
  { code: 'DOP', name: 'Dominican Peso' },
  { code: 'DZD', name: 'Algerian Dinar' },
  { code: 'EGP', name: 'Egyptian Pound' },
  { code: 'ERN', name: 'Eritrean Nakfa' },
  { code: 'ETB', name: 'Ethiopian Birr' },
  { code: 'EUR', name: 'Euro' },
  { code: 'FJD', name: 'Fijian Dollar' },
  { code: 'FKP', name: 'Falkland Islands Pound' },
  { code: 'FOK', name: 'Faroese Krona' },
  { code: 'GBP', name: 'Pound Sterling' },
  { code: 'GEL', name: 'Georgian Lari' },
  { code: 'GGP', name: 'Guernsey Pound' },
  { code: 'GHS', name: 'Ghanaian Cedi' },
  { code: 'GIP', name: 'Gibraltar Pound' },
  { code: 'GMD', name: 'Gambian Dalasi' },
  { code: 'GNF', name: 'Guinean Franc' },
  { code: 'GTQ', name: 'Guatemalan Quetzal' },
  { code: 'GYD', name: 'Guyanese Dollar' },
  { code: 'HKD', name: 'Hong Kong Dollar' },
  { code: 'HNL', name: 'Honduran Lempira' },
  { code: 'HRK', name: 'Croatian Kuna' },
  { code: 'HTG', name: 'Haitian Gourde' },
  { code: 'HUF', name: 'Hungarian Forint' },
  { code: 'IDR', name: 'Indonesian Rupiah' },
  { code: 'ILS', name: 'Israeli New Shekel' },
  { code: 'IMP', name: 'Isle of Man Pound' },
  { code: 'INR', name: 'Indian Rupee' },
  { code: 'IQD', name: 'Iraqi Dinar' },
  { code: 'IRR', name: 'Iranian Rial' },
  { code: 'ISK', name: 'Icelandic Krona' },
  { code: 'JEP', name: 'Jersey Pound' },
  { code: 'JMD', name: 'Jamaican Dollar' },
  { code: 'JOD', name: 'Jordanian Dinar' },
  { code: 'JPY', name: 'Japanese Yen' },
  { code: 'KES', name: 'Kenyan Shilling' },
  { code: 'KGS', name: 'Kyrgyzstani Som' },
  { code: 'KHR', name: 'Cambodian Riel' },
  { code: 'KID', name: 'Kiribati Dollar' },
  { code: 'KMF', name: 'Comorian Franc' },
  { code: 'KPW', name: 'North Korean Won' },
  { code: 'KRW', name: 'South Korean Won' },
  { code: 'KWD', name: 'Kuwaiti Dinar' },
  { code: 'KYD', name: 'Cayman Islands Dollar' },
  { code: 'KZT', name: 'Kazakhstani Tenge' },
  { code: 'LAK', name: 'Lao Kip' },
  { code: 'LBP', name: 'Lebanese Pound' },
  { code: 'LKR', name: 'Sri Lankan Rupee' },
  { code: 'LRD', name: 'Liberian Dollar' },
  { code: 'LSL', name: 'Lesotho Loti' },
  { code: 'LYD', name: 'Libyan Dinar' },
  { code: 'MAD', name: 'Moroccan Dirham' },
  { code: 'MDL', name: 'Moldovan Leu' },
  { code: 'MGA', name: 'Malagasy Ariary' },
  { code: 'MKD', name: 'Macedonian Denar' },
  { code: 'MMK', name: 'Myanmar Kyat' },
  { code: 'MNT', name: 'Mongolian Tugrik' },
  { code: 'MOP', name: 'Macanese Pataca' },
  { code: 'MRU', name: 'Mauritanian Ouguiya' },
  { code: 'MUR', name: 'Mauritian Rupee' },
  { code: 'MVR', name: 'Maldivian Rufiyaa' },
  { code: 'MWK', name: 'Malawian Kwacha' },
  { code: 'MXN', name: 'Mexican Peso' },
  { code: 'MYR', name: 'Malaysian Ringgit' },
  { code: 'MZN', name: 'Mozambican Metical' },
  { code: 'NAD', name: 'Namibian Dollar' },
  { code: 'NGN', name: 'Nigerian Naira' },
  { code: 'NIO', name: 'Nicaraguan Cordoba' },
  { code: 'NOK', name: 'Norwegian Krone' },
  { code: 'NPR', name: 'Nepalese Rupee' },
  { code: 'NZD', name: 'New Zealand Dollar' },
  { code: 'OMR', name: 'Omani Rial' },
  { code: 'PAB', name: 'Panamanian Balboa' },
  { code: 'PEN', name: 'Peruvian Sol' },
  { code: 'PGK', name: 'Papua New Guinean Kina' },
  { code: 'PHP', name: 'Philippine Peso' },
  { code: 'PKR', name: 'Pakistani Rupee' },
  { code: 'PLN', name: 'Polish Zloty' },
  { code: 'PYG', name: 'Paraguayan Guarani' },
  { code: 'QAR', name: 'Qatari Riyal' },
  { code: 'RON', name: 'Romanian Leu' },
  { code: 'RSD', name: 'Serbian Dinar' },
  { code: 'RUB', name: 'Russian Ruble' },
  { code: 'RWF', name: 'Rwandan Franc' },
  { code: 'SAR', name: 'Saudi Riyal' },
  { code: 'SBD', name: 'Solomon Islands Dollar' },
  { code: 'SCR', name: 'Seychellois Rupee' },
  { code: 'SDG', name: 'Sudanese Pound' },
  { code: 'SEK', name: 'Swedish Krona' },
  { code: 'SGD', name: 'Singapore Dollar' },
  { code: 'SHP', name: 'Saint Helena Pound' },
  { code: 'SLE', name: 'Sierra Leonean Leone' },
  { code: 'SLL', name: 'Sierra Leonean Leone (old)' },
  { code: 'SOS', name: 'Somali Shilling' },
  { code: 'SRD', name: 'Surinamese Dollar' },
  { code: 'SSP', name: 'South Sudanese Pound' },
  { code: 'STN', name: 'Sao Tome and Principe Dobra' },
  { code: 'SYP', name: 'Syrian Pound' },
  { code: 'SZL', name: 'Eswatini Lilangeni' },
  { code: 'THB', name: 'Thai Baht' },
  { code: 'TJS', name: 'Tajikistani Somoni' },
  { code: 'TMT', name: 'Turkmenistani Manat' },
  { code: 'TND', name: 'Tunisian Dinar' },
  { code: 'TOP', name: 'Tongan Pa\'anga' },
  { code: 'TRY', name: 'Turkish Lira' },
  { code: 'TTD', name: 'Trinidad and Tobago Dollar' },
  { code: 'TVD', name: 'Tuvaluan Dollar' },
  { code: 'TWD', name: 'New Taiwan Dollar' },
  { code: 'TZS', name: 'Tanzanian Shilling' },
  { code: 'UAH', name: 'Ukrainian Hryvnia' },
  { code: 'UGX', name: 'Ugandan Shilling' },
  { code: 'USD', name: 'US Dollar' },
  { code: 'UYU', name: 'Uruguayan Peso' },
  { code: 'UZS', name: 'Uzbekistani Som' },
  { code: 'VES', name: 'Venezuelan Bolivar' },
  { code: 'VND', name: 'Vietnamese Dong' },
  { code: 'VUV', name: 'Vanuatu Vatu' },
  { code: 'WST', name: 'Samoan Tala' },
  { code: 'XAF', name: 'Central African CFA Franc' },
  { code: 'XCD', name: 'East Caribbean Dollar' },
  { code: 'XOF', name: 'West African CFA Franc' },
  { code: 'XPF', name: 'CFP Franc' },
  { code: 'YER', name: 'Yemeni Rial' },
  { code: 'ZAR', name: 'South African Rand' },
  { code: 'ZMW', name: 'Zambian Kwacha' },
  { code: 'ZWL', name: 'Zimbabwean Dollar' },
].sort((a, b) => a.name.localeCompare(b.name));

const SECTION_TABS: { key: SettingsSection; label: string; icon: typeof Building2 }[] = [
  { key: 'profile', label: 'Company profile', icon: Building2 },
  { key: 'accounting', label: 'Company accounting', icon: Wallet },
  { key: 'templates', label: 'Document templates', icon: FileText },
  { key: 'holidays', label: 'Global holidays', icon: CalendarDays },
  { key: 'penalty', label: 'Panelty settings', icon: AlertTriangle },
  { key: 'transfer_loans', label: 'Transfer loans', icon: RefreshCw },
  { key: 'system', label: 'System admin', icon: Settings },
  { key: 'sms', label: 'SMS gateway', icon: MessageSquare },
  { key: 'whatsapp', label: 'WhatsApp gateway', icon: MessageCircle },
  { key: 'arrears_checker', label: 'Arrears checker', icon: Scale },
  { key: 'arrears_reminders', label: 'Arrears reminders', icon: BellRing },
  { key: 'connect_device', label: 'Connect device', icon: Printer },
];

type PenaltyApplicableFor = 'microfinance' | 'finance' | 'mortgage';
type PenaltyType = 'fixed_daily' | 'daily_percentage' | 'fixed_weekly' | 'weekly_percentage' | 'one_time' | 'monthly_percentage';
type PenaltyBase = 'installment_amount' | 'arrears_amount' | 'loan_amount';

type PenaltyRule = {
  id: string;
  identification: string;
  applicable_for: PenaltyApplicableFor;
  penalty_type: PenaltyType;
  value_mode: 'amount' | 'percentage';
  amount_or_rate: number;
  penalty_base: PenaltyBase;
  is_active: boolean;
};

type PenaltyForm = {
  id: string;
  identification: string;
  applicable_for: PenaltyApplicableFor;
  penalty_type: PenaltyType;
  value_mode: 'amount' | 'percentage';
  amount_or_rate: string;
  penalty_base: PenaltyBase;
  is_active: boolean;
};

const PENALTY_TYPE_OPTIONS: Array<{ value: PenaltyType; label: string; mode: 'amount' | 'rate' }> = [
  { value: 'fixed_daily', label: 'Fixed Daily Penalty', mode: 'amount' },
  { value: 'daily_percentage', label: 'Daily Percentage', mode: 'rate' },
  { value: 'fixed_weekly', label: 'Fixed Weekly Penalty', mode: 'amount' },
  { value: 'weekly_percentage', label: 'Weekly Percentage', mode: 'rate' },
  { value: 'one_time', label: 'One-time Penalty', mode: 'amount' },
  { value: 'monthly_percentage', label: 'Monthly Percentage Penalty', mode: 'rate' },
];

type Company = {
  id: number;
  name: string;
  email: string;
  address?: string | null;
  phone?: string | null;
  secondary_phone?: string | null;
  whatsapp_no?: string | null;
  website?: string | null;
  country?: string | null;
  currency?: string | null;
  logo_path?: string | null;
  logo_url?: string | null;
};

type CompanyTemplate = {
  id: number;
  /** Key from GET /api/document-template-types (e.g. finance_agreement, mf_loan_agreement). */
  template_type: string;
  original_name: string;
  is_active: boolean;
  created_at?: string;
  file_url?: string;
  /** pending | ready | unsupported | failed – set when the template is analysed on upload. */
  analysis_status?: 'pending' | 'ready' | 'unsupported' | 'failed';
  /** claude | basic */
  analysis_source?: string | null;
  analysis_message?: string | null;
  analyzed_at?: string | null;
  fields_count?: number;
  mapped_fields_count?: number;
};

/** One saved fill-in spot of a template (Word position + data field). */
type TemplateFieldRow = {
  id: number;
  slot_no: number;
  kind: 'table_cell' | 'line';
  label: string;
  position: string;
  field_key: string;
  mapped_by: string;
};

/** A night arrears job and its On / Off switch (server: App\Services\System\NightJobSettings). */
type NightJobRow = {
  key: string;
  label: string;
  time: string;
  description: string;
  enabled: boolean;
  is_default: boolean;
  last_log_at: string | null;
};

/** Template types grouped by module (one source of truth on the server: DocumentTemplateTypes). */
type TemplateTypeGroup = {
  key: string;
  label: string;
  types: { key: string; label: string; description: string; auto_fill: boolean }[];
};

type TemplateFieldsModal = {
  template: CompanyTemplate;
  fields: TemplateFieldRow[];
  options: { key: string; description: string }[];
};

type MFHoliday = {
  id: number;
  holiday_date: string;
  name: string;
  note?: string | null;
  is_active: boolean;
};

type LoanTransferOfficer = {
  id: number;
  employee_code: string;
  name: string;
  status: string;
  designation: string;
  branch: string;
};

type LoanTransferBreakdownRow = {
  key: string;
  label: string;
  count?: number;
  updated_count?: number;
};

type OptimizeCommandResult = {
  command: string;
  ok: boolean;
  exit_code: number;
  output: string;
};

/**
 * A card that the user can close with an X (saved as a hidden widget for that user).
 * The X sits on the outside corner so it never covers the card's own buttons.
 */
function HideableCard({
  visible,
  onHide,
  label,
  className = '',
  children,
}: {
  visible: boolean;
  onHide: () => void;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (!visible) return null;
  return (
    <div className={`relative [&>*:first-child]:h-full ${className}`}>
      {children}
      <WidgetCloseGate>
        <button
          type="button"
          onClick={onHide}
          className="absolute -right-2 -top-2 z-20 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
          aria-label={`Hide ${label} card`}
          title={`Hide ${label} card`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </WidgetCloseGate>
    </div>
  );
}

export default function CompanySettingsPage() {
  const router = useRouter();

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [superAdminPassword, setSuperAdminPassword] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [whatsappNo, setWhatsappNo] = useState('');
  const [website, setWebsite] = useState('');
  const [country, setCountry] = useState('');
  const [currency, setCurrency] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const [templates, setTemplates] = useState<CompanyTemplate[]>([]);
  const [templateType, setTemplateType] = useState<string>('finance_agreement');
  const [templateTypeGroups, setTemplateTypeGroups] = useState<TemplateTypeGroup[]>([]);
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [uploadingTemplate, setUploadingTemplate] = useState(false);
  const [deletingTemplateId, setDeletingTemplateId] = useState<number | null>(null);
  const [fieldsModal, setFieldsModal] = useState<TemplateFieldsModal | null>(null);
  const [fieldsLoadingId, setFieldsLoadingId] = useState<number | null>(null);
  const [analysingTemplate, setAnalysingTemplate] = useState(false);
  const [savingFieldId, setSavingFieldId] = useState<number | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [backingUpDatabase, setBackingUpDatabase] = useState(false);
  const [dbBackupProgressPercent, setDbBackupProgressPercent] = useState(0);
  const [dbBackupProgressLoaded, setDbBackupProgressLoaded] = useState(0);
  const [dbBackupProgressTotal, setDbBackupProgressTotal] = useState(0);
  const [dbBackupProgressPhase, setDbBackupProgressPhase] = useState<'idle' | 'preparing' | 'downloading' | 'done'>('idle');
  const [systemOnline, setSystemOnline] = useState(true);
  const [nightJobs, setNightJobs] = useState<NightJobRow[]>([]);
  const [nightJobsLoading, setNightJobsLoading] = useState(false);
  const [savingNightJob, setSavingNightJob] = useState<string | null>(null);
  const [systemStatusLoading, setSystemStatusLoading] = useState(false);
  const [updatingSystemStatus, setUpdatingSystemStatus] = useState(false);
  const [optimizingSystem, setOptimizingSystem] = useState(false);
  const [optimizeResults, setOptimizeResults] = useState<OptimizeCommandResult[]>([]);
  const [optimizeLastRunAt, setOptimizeLastRunAt] = useState('');
  const [storageLinkLoading, setStorageLinkLoading] = useState(false);
  const [storageLinkCreating, setStorageLinkCreating] = useState(false);
  const [storageLinkReady, setStorageLinkReady] = useState(false);
  const [storageLinkPublicPath, setStorageLinkPublicPath] = useState('');
  const [storageLinkSourcePath, setStorageLinkSourcePath] = useState('');
  const [profileCompletionThreshold, setProfileCompletionThreshold] = useState(30);
  const [profileCompletionLoading, setProfileCompletionLoading] = useState(false);
  const [profileCompletionSaving, setProfileCompletionSaving] = useState(false);
  const [smsConfigLoading, setSmsConfigLoading] = useState(false);
  const [smsConfigSaving, setSmsConfigSaving] = useState(false);
  const [smsTesting, setSmsTesting] = useState(false);
  const [smsConfig, setSmsConfig] = useState({
    enabled: false,
    provider_code: 'generic',
    provider_name: '',
    endpoint_url: '',
    http_method: 'POST',
    auth_type: 'none',
    username: '',
    password: '',
    auth_token: '',
    api_key_header: 'X-API-Key',
    api_key_value: '',
    sender_id: '',
    smslenz_user_id: '',
    smslenz_api_key: '',
    timeout_seconds: 10,
    message_template: '',
    loan_release_template: '',
    mortgage_approval_template: '',
    birthday_template: '',
    otp_template: '',
    deposit_template: '',
    withdrawal_template: '',
  });
  const [smsTestPhone, setSmsTestPhone] = useState('');
  const [smsTestMessage, setSmsTestMessage] = useState('');
  const [whatsappConfigLoading, setWhatsappConfigLoading] = useState(false);
  const [whatsappConfigSaving, setWhatsappConfigSaving] = useState(false);
  const [whatsappTesting, setWhatsappTesting] = useState(false);
  const [whatsappConfig, setWhatsappConfig] = useState({
    enabled: false,
    provider_name: '',
    endpoint_url: '',
    http_method: 'POST',
    auth_type: 'none',
    username: '',
    password: '',
    auth_token: '',
    api_key_header: 'X-API-Key',
    api_key_value: '',
    sender_id: '',
    timeout_seconds: 10,
    message_template: '',
  });
  const [whatsappTestPhone, setWhatsappTestPhone] = useState('');
  const [whatsappTestMessage, setWhatsappTestMessage] = useState('');
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false);
  const [showFullResetConfirmModal, setShowFullResetConfirmModal] = useState(false);
  const [showResetCredentialsModal, setShowResetCredentialsModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [fullResetConfirmText, setFullResetConfirmText] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [fullResetPassword, setFullResetPassword] = useState('');
  const [resettingSystem, setResettingSystem] = useState(false);
  const [fullResettingSystem, setFullResettingSystem] = useState(false);
  const [resetCredentials, setResetCredentials] = useState<{ email: string; password: string } | null>(null);
  const [deleteTemplateModal, setDeleteTemplateModal] = useState<{ open: boolean; id: number | null; name: string }>({
    open: false,
    id: null,
    name: '',
  });
  const [holidays, setHolidays] = useState<MFHoliday[]>([]);
  const [holidayForm, setHolidayForm] = useState({ id: 0, holiday_date: '', name: '', note: '', is_active: true });
  const [holidaySaving, setHolidaySaving] = useState(false);
  const [penaltyLoading, setPenaltyLoading] = useState(false);
  const [penaltySaving, setPenaltySaving] = useState(false);
  const [penaltyRules, setPenaltyRules] = useState<PenaltyRule[]>([]);
  const [editingPenaltyId, setEditingPenaltyId] = useState<string | null>(null);
  const [penaltyForm, setPenaltyForm] = useState<PenaltyForm>({
    id: '',
    identification: '',
    applicable_for: 'microfinance',
    penalty_type: 'fixed_daily',
    value_mode: 'amount',
    amount_or_rate: '',
    penalty_base: 'installment_amount',
    is_active: true,
  });
  const [bulkPenaltyProduct, setBulkPenaltyProduct] = useState<PenaltyApplicableFor>('microfinance');
  const [bulkPenaltyScheme, setBulkPenaltyScheme] = useState('');
  const [bulkPenaltyApplying, setBulkPenaltyApplying] = useState(false);
  const [bulkPenaltyProgressVisible, setBulkPenaltyProgressVisible] = useState(false);
  const [bulkPenaltyProgress, setBulkPenaltyProgress] = useState(0);
  const [bulkPenaltyProgressState, setBulkPenaltyProgressState] = useState<'idle' | 'running' | 'success' | 'error'>('idle');
  const [loanTransferOfficers, setLoanTransferOfficers] = useState<LoanTransferOfficer[]>([]);
  const [loanTransferLoadingOfficers, setLoanTransferLoadingOfficers] = useState(false);
  const [loanTransferFromEmployeeId, setLoanTransferFromEmployeeId] = useState<number | null>(null);
  const [loanTransferToEmployeeId, setLoanTransferToEmployeeId] = useState<number | null>(null);
  const [loanTransferPreviewLoading, setLoanTransferPreviewLoading] = useState(false);
  const [loanTransferApplying, setLoanTransferApplying] = useState(false);
  const [loanTransferPreviewTotal, setLoanTransferPreviewTotal] = useState(0);
  const [loanTransferPreviewBreakdown, setLoanTransferPreviewBreakdown] = useState<LoanTransferBreakdownRow[]>([]);
  const [loanTransferResultTotal, setLoanTransferResultTotal] = useState(0);
  const [loanTransferResultBreakdown, setLoanTransferResultBreakdown] = useState<LoanTransferBreakdownRow[]>([]);
  const [loanTransferProgressVisible, setLoanTransferProgressVisible] = useState(false);
  const [loanTransferProgress, setLoanTransferProgress] = useState(0);
  const [loanTransferProgressState, setLoanTransferProgressState] = useState<'idle' | 'running' | 'success' | 'error'>('idle');
  const [selectedSection, setActiveSection] = useState<SettingsSection>('profile');
  // Arrears checker tab: Super Admin only (the server checks every request too).
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  useEffect(() => {
    setIsSuperAdmin(isSuperAdminUser(readStoredAuthUser()));
  }, []);

  // Page widgets (hero, KPI cards and every tab) can be hidden, same as the other dashboard pages.
  // "Restore hidden widgets" lives on its own page (/dashboard/widget-controls), so it is always reachable.
  const widgetPrefix = 'company_settings_widget_';
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<string[]>([]);
  const [widgetNotice, setWidgetNotice] = useState('');

  useEffect(() => {
    if (!token) return;
    let active = true;
    axios
      .get('/api/dashboard/widgets', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      .then((response) => {
        if (!active) return;
        const widgets = Array.isArray(response.data?.data)
          ? response.data.data
          : Array.isArray(response.data?.widgets)
            ? response.data.widgets
            : [];
        const hidden = widgets
          .filter(
            (item: { widget_key?: unknown; is_visible?: unknown }) =>
              typeof item.widget_key === 'string' &&
              item.widget_key.startsWith(widgetPrefix) &&
              (item.is_visible === false || Number(item.is_visible) === 0)
          )
          .map((item: { widget_key: string }) => item.widget_key);
        setHiddenWidgetKeys(hidden);
      })
      .catch(() => {
        if (active) setWidgetNotice('Failed to load widget preferences.');
      });
    return () => {
      active = false;
    };
  }, [token]);

  const hideWidget = useCallback(
    async (widgetKey: string) => {
      if (!token) return;
      setHiddenWidgetKeys((prev) => (prev.includes(widgetKey) ? prev : [...prev, widgetKey]));
      try {
        await axios.patch(
          '/api/dashboard/widgets',
          { widget_key: widgetKey, is_visible: false },
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        );
        setWidgetNotice('');
      } catch {
        setWidgetNotice('Failed to save widget preference.');
      }
    },
    [token]
  );

  const isWidgetVisible = (key: string) => !hiddenWidgetKeys.includes(`${widgetPrefix}${key}`);
  // Props for a closable card inside a settings tab: key "company_settings_widget_card_<name>".
  const hideableCard = (name: string, label: string) => ({
    visible: isWidgetVisible(`card_${name}`),
    onHide: () => void hideWidget(`${widgetPrefix}card_${name}`),
    label,
  });

  // Tabs can be hidden too (restore them on the Widget Controls page).
  const visibleSectionTabs = SECTION_TABS.filter(
    (tab) =>
      (tab.key !== 'arrears_checker' || isSuperAdmin) &&
      !hiddenWidgetKeys.includes(`${widgetPrefix}tab_${tab.key}`)
  );
  const allTabsHidden = visibleSectionTabs.length === 0;
  // If the chosen tab is hidden, open the first tab that is still shown.
  // With every tab hidden nothing is shown (see allTabsHidden in the page body).
  const activeSection: SettingsSection | null = visibleSectionTabs.some((tab) => tab.key === selectedSection)
    ? selectedSection
    : visibleSectionTabs[0]?.key ?? null;
  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const selectedCompany = useMemo(
    () => companies.find((company) => company.id === selectedCompanyId) || null,
    [companies, selectedCompanyId]
  );

  const activeTemplates = useMemo(
    () => templates.filter((item) => item.is_active).length,
    [templates]
  );

  const activeHolidays = useMemo(
    () => holidays.filter((item) => item.is_active).length,
    [holidays]
  );

  const bulkPenaltySchemeOptions = useMemo(() => {
    return penaltyRules
      .filter((rule) => rule.is_active && rule.applicable_for === bulkPenaltyProduct)
      .map((rule) => {
        const rawId = String(rule.id || '').trim();
        let value = '';
        if (/^\d+$/.test(rawId)) {
          value = `rule_${rawId}`;
        } else if (/^rule_\d+$/i.test(rawId)) {
          value = rawId.toLowerCase();
        }

        if (!value) return null;

        const penaltyTypeLabelText =
          PENALTY_TYPE_OPTIONS.find((item) => item.value === rule.penalty_type)?.label || rule.penalty_type;
        const unit = rule.value_mode === 'percentage' ? '%' : '';
        const valueText = `${rule.amount_or_rate.toLocaleString(undefined, { maximumFractionDigits: 4 })}${unit}`;
        return {
          value,
          label: `${rule.identification} (${penaltyTypeLabelText} - ${valueText})`,
        };
      })
      .filter((item): item is { value: string; label: string } => Boolean(item));
  }, [penaltyRules, bulkPenaltyProduct]);

  useEffect(() => {
    setBulkPenaltyScheme((prev) =>
      bulkPenaltySchemeOptions.some((option) => option.value === prev)
        ? prev
        : (bulkPenaltySchemeOptions[0]?.value ?? '')
    );
  }, [bulkPenaltySchemeOptions]);

  const countrySelectOptions = useMemo(() => {
    const trimmed = country.trim();
    if (!trimmed || COUNTRY_OPTIONS.includes(trimmed)) {
      return COUNTRY_OPTIONS;
    }
    return [...COUNTRY_OPTIONS, trimmed].sort((a, b) => a.localeCompare(b));
  }, [country]);

  const currencySelectOptions = useMemo(() => {
    const trimmed = currency.trim();
    if (!trimmed || CURRENCY_OPTIONS.some((item) => item.code === trimmed)) {
      return CURRENCY_OPTIONS;
    }
    return [...CURRENCY_OPTIONS, { code: trimmed, name: `${trimmed} (Current value)` }].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }, [currency]);

  const resolveCompanyLogoUrl = (company: Company | null): string => {
    const direct = String(company?.logo_url || '').trim();
    if (direct) {
      const normalized = resolveStorageAssetUrl(direct);
      return normalized;
    }

    const path = String(company?.logo_path || '').trim();
    if (!path) return '';
    const normalized = resolveStorageAssetUrl(path);
    return normalized;
  };

  const loadFormFromCompany = (company: Company | null) => {
    setName(company?.name || '');
    setEmail(company?.email || '');
    setSuperAdminPassword('');
    setAddress(company?.address || '');
    setPhone(company?.phone || '');
    setSecondaryPhone(company?.secondary_phone || '');
    setWhatsappNo(company?.whatsapp_no || '');
    setWebsite(company?.website || '');
    setCountry(company?.country || '');
    setCurrency(company?.currency || '');
    setLogoPreview(resolveCompanyLogoUrl(company));
    setLogoFile(null);
  };

  const templateTypeInfo = useMemo(() => {
    const map: Record<string, { label: string; group: string; description: string; autoFill: boolean }> = {};
    templateTypeGroups.forEach((group) => {
      group.types.forEach((type) => {
        map[type.key] = { label: type.label, group: group.label, description: type.description, autoFill: type.auto_fill };
      });
    });
    return map;
  }, [templateTypeGroups]);

  /** "Leasing / Hire Purchase Agreement" (module name added when the label alone is not clear). */
  const templateLabel = (type: string) => {
    const info = templateTypeInfo[type];
    if (!info) return type.replace(/_/g, ' ');
    const groupName = info.group.split(' (')[0];
    return info.label.includes(groupName) || info.group.startsWith('Shared') ? info.label : `${groupName} – ${info.label}`;
  };

  const fetchTemplateTypes = async (authToken: string) => {
    try {
      const response = await axios.get('/api/document-template-types', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setTemplateTypeGroups(Array.isArray(response.data?.groups) ? response.data.groups : []);
    } catch {
      setTemplateTypeGroups([]);
    }
  };

  const formatDate = (value?: string | null) => {
    const raw = String(value || '').slice(0, 10);
    if (!raw) return '-';
    const parsed = new Date(`${raw}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return raw;
    return new Intl.DateTimeFormat('en-LK', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }).format(parsed);
  };

  const resetHolidayForm = () => setHolidayForm({ id: 0, holiday_date: '', name: '', note: '', is_active: true });

  const resetPenaltyForm = () => {
    setEditingPenaltyId(null);
    setPenaltyForm({
      id: '',
      identification: '',
      applicable_for: 'microfinance',
      penalty_type: 'fixed_daily',
      value_mode: 'amount',
      amount_or_rate: '',
      penalty_base: 'installment_amount',
      is_active: true,
    });
  };

  const defaultValueModeForPenaltyType = (type: PenaltyType): 'amount' | 'percentage' => {
    if (type === 'daily_percentage' || type === 'weekly_percentage' || type === 'monthly_percentage') return 'percentage';
    return 'amount';
  };

  const penaltyTypeLabel = (value: PenaltyType): string => {
    const found = PENALTY_TYPE_OPTIONS.find((item) => item.value === value);
    return found ? found.label : value;
  };

  const penaltyScopeLabel = (value: PenaltyApplicableFor): string => {
    if (value === 'microfinance') return 'Micro credit';
    if (value === 'finance') return 'Finance';
    return 'Mortgage';
  };

  const fetchTemplates = async (authToken: string, companyId: number) => {
    try {
      const response = await axios.get(`/api/companies/${companyId}/document-templates`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const rows = Array.isArray(response.data) ? response.data : [];
      setTemplates(rows);
    } catch {
      setTemplates([]);
    }
  };

  const fetchHolidays = async (authToken: string) => {
    try {
      const response = await axios.get(`/api/microfinance/settings/holidays`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const rows = Array.isArray(response.data) ? response.data : [];
      setHolidays(rows);
    } catch {
      setHolidays([]);
    }
  };

  const fetchPenaltySettings = async (authToken: string) => {
    setPenaltyLoading(true);
    try {
      const response = await axios.get(`/api/system/penalty-settings`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const incoming = Array.isArray(response.data?.config?.rules) ? response.data.config.rules : [];
      const normalized: PenaltyRule[] = incoming
        .filter((row: any) => row && typeof row === 'object')
        .map((row: any, index: number) => {
          const penaltyType = String(row.penalty_type || '').trim() as PenaltyType;
          const applicableFor = String(row.applicable_for || '').trim() as PenaltyApplicableFor;
          const amount = Number(row.amount_or_rate ?? 0);
          const idRaw = String(row.id || '').trim();
          const identification = String(row.identification || '').trim();

          return {
            id: idRaw || `rule_${Date.now()}_${index}`,
            identification: identification || `Rule ${index + 1}`,
            applicable_for: ['microfinance', 'finance', 'mortgage'].includes(applicableFor) ? applicableFor : 'microfinance',
            penalty_type: ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'].includes(penaltyType)
              ? penaltyType
              : 'fixed_daily',
            value_mode: ['amount', 'percentage'].includes(String(row.value_mode || '').trim())
              ? (String(row.value_mode || '').trim() as 'amount' | 'percentage')
              : defaultValueModeForPenaltyType(
                  ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'].includes(penaltyType)
                    ? (penaltyType as PenaltyType)
                    : 'fixed_daily'
                ),
            amount_or_rate: Number.isFinite(amount) ? Math.max(amount, 0) : 0,
            penalty_base: ['installment_amount', 'arrears_amount', 'loan_amount'].includes(String(row.penalty_base || '').trim())
              ? (String(row.penalty_base || '').trim() as PenaltyBase)
              : 'installment_amount',
            is_active: Boolean(row.is_active ?? true),
          };
        });

      setPenaltyRules(normalized);
    } catch {
      setPenaltyRules([]);
    } finally {
      setPenaltyLoading(false);
    }
  };

  const fetchCompanies = async (authToken: string) => {
    setLoading(true);
    setNotice(null);

    try {
      const response = await axios.get(`/api/companies`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const rows = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.data)
          ? response.data.data
          : [];

      setCompanies(rows);

      if (rows.length > 0) {
        const firstId = Number(rows[0].id);
        setSelectedCompanyId(firstId);
        loadFormFromCompany(rows[0]);
        await Promise.all([fetchTemplates(authToken, firstId), fetchTemplateTypes(authToken)]);
      } else {
        setSelectedCompanyId(null);
        loadFormFromCompany(null);
        setTemplates([]);
      }
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to load company settings.' });
      setCompanies([]);
      setSelectedCompanyId(null);
      loadFormFromCompany(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchCompanies(token);
    fetchHolidays(token);
    fetchPenaltySettings(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const fetchSystemStatus = async (authToken: string) => {
    setSystemStatusLoading(true);
    try {
      const response = await axios.get(`/api/system/status`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      setSystemOnline(Boolean(response.data?.is_online));
    } catch {
      // Ignore status fetch errors for non-admin users or unavailable endpoint.
    } finally {
      setSystemStatusLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchSystemStatus(token);
    fetchStorageLinkStatus(token);
    fetchCustomerProfileCompletionSetting(token);
    fetchNightJobs(token);
    fetchSmsGatewayConfig(token);
    fetchWhatsappGatewayConfig(token);
    fetchLoanTransferOfficers(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!token) return;
    if (activeSection !== 'transfer_loans') return;
    if (loanTransferLoadingOfficers) return;
    if (loanTransferOfficers.length > 0) return;
    fetchLoanTransferOfficers(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection, token, loanTransferOfficers.length, loanTransferLoadingOfficers]);

  const fetchStorageLinkStatus = async (authToken: string) => {
    setStorageLinkLoading(true);
    try {
      const response = await axios.get(`/api/system/storage-link`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      setStorageLinkReady(Boolean(response.data?.linked));
      setStorageLinkPublicPath(String(response.data?.public_path || ''));
      setStorageLinkSourcePath(String(response.data?.source_path || ''));
    } catch {
      // Ignore for non-admin users or unavailable endpoint.
    } finally {
      setStorageLinkLoading(false);
    }
  };

  const handleCreateStorageLink = async () => {
    if (!token) return;

    setStorageLinkCreating(true);
    setNotice(null);
    try {
      const response = await axios.post(
        `/api/system/storage-link`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setStorageLinkReady(Boolean(response.data?.linked));
      setStorageLinkPublicPath(String(response.data?.public_path || ''));
      setStorageLinkSourcePath(String(response.data?.source_path || ''));
      setNotice({ type: 'success', text: response.data?.message || 'Storage link created successfully.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to create storage link.' });
    } finally {
      setStorageLinkCreating(false);
    }
  };

  const handleOptimizeSystem = async () => {
    if (!token) return;

    setOptimizingSystem(true);
    setNotice(null);

    try {
      const response = await axios.post(
        `/api/system/optimize`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const rows = Array.isArray(response.data?.results) ? response.data.results : [];
      const normalized = rows
        .filter((row: any) => row && typeof row === 'object')
        .map((row: any) => ({
          command: String(row.command || '').trim(),
          ok: Boolean(row.ok),
          exit_code: Number(row.exit_code ?? 1),
          output: String(row.output || '').trim(),
        }))
        .filter((row: OptimizeCommandResult) => row.command !== '');

      setOptimizeResults(normalized);
      setOptimizeLastRunAt(new Date().toISOString());

      const successCount = Number(response.data?.success_count ?? 0);
      const failureCount = Number(response.data?.failure_count ?? 0);
      const durationMs = Number(response.data?.duration_ms ?? 0);

      setNotice({
        type: failureCount > 0 ? 'error' : 'success',
        text:
          response.data?.message ||
          `Optimization finished. Success: ${successCount}, Failed: ${failureCount}, Time: ${durationMs}ms.`,
      });
    } catch (error: any) {
      const rows = Array.isArray(error?.response?.data?.results) ? error.response.data.results : [];
      const normalized = rows
        .filter((row: any) => row && typeof row === 'object')
        .map((row: any) => ({
          command: String(row.command || '').trim(),
          ok: Boolean(row.ok),
          exit_code: Number(row.exit_code ?? 1),
          output: String(row.output || '').trim(),
        }))
        .filter((row: OptimizeCommandResult) => row.command !== '');

      if (normalized.length > 0) {
        setOptimizeResults(normalized);
        setOptimizeLastRunAt(new Date().toISOString());
      }

      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to run system optimization.' });
    } finally {
      setOptimizingSystem(false);
    }
  };

  const fetchNightJobs = async (authToken: string) => {
    setNightJobsLoading(true);
    try {
      const response = await axios.get(`/api/system/night-jobs`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setNightJobs(Array.isArray(response.data?.jobs) ? response.data.jobs : []);
    } catch {
      // Ignore for non-admin users or unavailable endpoint.
    } finally {
      setNightJobsLoading(false);
    }
  };

  /** Turns one night arrears job On or Off. Off = the scheduler skips it every night until turned On. */
  const handleSetNightJob = async (job: NightJobRow, enabled: boolean) => {
    if (!token || job.enabled === enabled) return;
    if (!enabled && !window.confirm(`Turn OFF "${job.label}"?\n\nArrears will not be added automatically until you turn it ON again.`)) {
      return;
    }
    setSavingNightJob(job.key);
    setNotice(null);
    try {
      const response = await axios.post(
        `/api/system/night-jobs`,
        { job: job.key, enabled },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setNightJobs(Array.isArray(response.data?.jobs) ? response.data.jobs : nightJobs);
      setNotice({ type: 'success', text: response.data?.message || 'Night job setting saved.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to save night job setting.' });
    } finally {
      setSavingNightJob(null);
    }
  };

  const fetchCustomerProfileCompletionSetting = async (authToken: string) => {
    setProfileCompletionLoading(true);
    try {
      const response = await axios.get(`/api/system/customer-profile-completion`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const value = Number(response.data?.min_completion_percent ?? 30);
      setProfileCompletionThreshold(Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 30);
    } catch {
      // Ignore for non-admin users or unavailable endpoint.
    } finally {
      setProfileCompletionLoading(false);
    }
  };

  const handleSaveCustomerProfileCompletionSetting = async () => {
    if (!token) return;

    const normalized = Math.max(0, Math.min(100, Math.round(Number(profileCompletionThreshold) || 0)));
    setProfileCompletionSaving(true);
    setNotice(null);

    try {
      const response = await axios.post(
        `/api/system/customer-profile-completion`,
        { min_completion_percent: normalized },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const saved = Number(response.data?.min_completion_percent ?? normalized);
      setProfileCompletionThreshold(Number.isFinite(saved) ? Math.max(0, Math.min(100, Math.round(saved))) : normalized);
      setNotice({ type: 'success', text: response.data?.message || 'Profile completion threshold saved.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to save profile completion threshold.' });
    } finally {
      setProfileCompletionSaving(false);
    }
  };

  useEffect(() => {
    if (!notice) {
      setShowNoticeModal(false);
      return;
    }

    setShowNoticeModal(true);
  }, [notice]);

  const fetchSmsGatewayConfig = async (authToken: string) => {
    setSmsConfigLoading(true);
    try {
      const response = await axios.get(`/api/system/sms-gateway`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const config = response.data?.config || {};
      const providerCodeRaw = String(config.provider_code || '').trim().toLowerCase();
      const providerNameRaw = String(config.provider_name || '').trim().toLowerCase();
      const endpointRaw = String(config.endpoint_url || '').trim().toLowerCase();
      const isSmsLenz =
        providerCodeRaw === 'smslenz' || providerNameRaw.includes('smslenz') || endpointRaw.includes('smslenz.lk');

      setSmsConfig({
        enabled: Boolean(config.enabled),
        provider_code: isSmsLenz ? 'smslenz' : 'generic',
        provider_name: String(config.provider_name || ''),
        endpoint_url: String(config.endpoint_url || ''),
        http_method: String(config.http_method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST',
        auth_type: ['none', 'bearer', 'basic', 'api_key'].includes(String(config.auth_type || 'none'))
          ? String(config.auth_type || 'none')
          : 'none',
        username: String(config.username || ''),
        password: String(config.password || ''),
        auth_token: String(config.auth_token || ''),
        api_key_header: String(config.api_key_header || 'X-API-Key'),
        api_key_value: String(config.api_key_value || ''),
        sender_id: String(config.sender_id || ''),
        smslenz_user_id: String(config.smslenz_user_id || config.username || ''),
        smslenz_api_key: String(config.smslenz_api_key || config.api_key_value || ''),
        timeout_seconds: Number(config.timeout_seconds || 10),
        message_template: String(config.message_template || ''),
        loan_release_template: String(config.loan_release_template || ''),
        mortgage_approval_template: String(config.mortgage_approval_template || ''),
        birthday_template: String(config.birthday_template || ''),
        otp_template: String(config.otp_template || ''),
        deposit_template: String(config.deposit_template || ''),
        withdrawal_template: String(config.withdrawal_template || ''),
      });
    } catch {
      // Ignore for non-admin users or unavailable endpoint.
    } finally {
      setSmsConfigLoading(false);
    }
  };

  const fetchWhatsappGatewayConfig = async (authToken: string) => {
    setWhatsappConfigLoading(true);
    try {
      const response = await axios.get(`/api/system/whatsapp-gateway`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const config = response.data?.config || {};
      setWhatsappConfig({
        enabled: Boolean(config.enabled),
        provider_name: String(config.provider_name || ''),
        endpoint_url: String(config.endpoint_url || ''),
        http_method: String(config.http_method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST',
        auth_type: ['none', 'bearer', 'basic', 'api_key'].includes(String(config.auth_type || 'none'))
          ? String(config.auth_type || 'none')
          : 'none',
        username: String(config.username || ''),
        password: String(config.password || ''),
        auth_token: String(config.auth_token || ''),
        api_key_header: String(config.api_key_header || 'X-API-Key'),
        api_key_value: String(config.api_key_value || ''),
        sender_id: String(config.sender_id || ''),
        timeout_seconds: Number(config.timeout_seconds || 10),
        message_template: String(config.message_template || ''),
      });
    } catch {
      // Ignore for non-admin users or unavailable endpoint.
    } finally {
      setWhatsappConfigLoading(false);
    }
  };

  const handleSaveSmsGateway = async () => {
    if (!token) return;
    setSmsConfigSaving(true);
    setNotice(null);
    try {
      const response = await axios.post(
        `/api/system/sms-gateway`,
        {
          enabled: smsConfig.enabled,
          provider_code: smsConfig.provider_code,
          provider_name: smsConfig.provider_name.trim(),
          endpoint_url: smsConfig.endpoint_url.trim(),
          http_method: smsConfig.http_method,
          auth_type: smsConfig.provider_code === 'smslenz' ? 'none' : smsConfig.auth_type,
          username: smsConfig.provider_code === 'smslenz' ? smsConfig.smslenz_user_id.trim() : smsConfig.username.trim(),
          password: smsConfig.password,
          auth_token: smsConfig.auth_token,
          api_key_header: smsConfig.api_key_header.trim(),
          api_key_value: smsConfig.provider_code === 'smslenz' ? smsConfig.smslenz_api_key : smsConfig.api_key_value,
          sender_id: smsConfig.sender_id.trim(),
          smslenz_user_id: smsConfig.smslenz_user_id.trim(),
          smslenz_api_key: smsConfig.smslenz_api_key,
          timeout_seconds: Number(smsConfig.timeout_seconds || 10),
          message_template: smsConfig.message_template.trim(),
          loan_release_template: smsConfig.loan_release_template.trim(),
          mortgage_approval_template: smsConfig.mortgage_approval_template.trim(),
          birthday_template: smsConfig.birthday_template.trim(),
          otp_template: smsConfig.otp_template.trim(),
          deposit_template: smsConfig.deposit_template.trim(),
          withdrawal_template: smsConfig.withdrawal_template.trim(),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const saved = response.data?.config || {};
      setSmsConfig((prev) => ({
        ...prev,
        enabled: Boolean(saved.enabled),
      }));
      setNotice({ type: 'success', text: response.data?.message || 'SMS gateway settings saved.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to save SMS gateway settings.' });
    } finally {
      setSmsConfigSaving(false);
    }
  };

  const handleTestSmsGateway = async () => {
    if (!token) return;
    if (!smsTestPhone.trim()) {
      setNotice({ type: 'error', text: 'Enter a phone number for SMS test.' });
      return;
    }

    if (smsConfig.provider_code === 'smslenz') {
      if (!smsConfig.smslenz_user_id.trim() || !smsConfig.smslenz_api_key.trim()) {
        setNotice({ type: 'error', text: 'SMSLenz User ID and API Key are required.' });
        return;
      }

      if (!smsConfig.sender_id.trim()) {
        setNotice({ type: 'error', text: 'Sender ID Mask is required for SMSLenz.' });
        return;
      }

      if (!smsConfig.endpoint_url.trim()) {
        setNotice({ type: 'error', text: 'SMSLenz endpoint URL is required.' });
        return;
      }
    }

    setSmsTesting(true);
    setNotice(null);
    try {
      const response = await axios.post(
        `/api/system/sms-gateway/test`,
        {
          phone: smsTestPhone.trim(),
          message: smsTestMessage.trim() || 'Test SMS from Global Capital system.',
          config: {
            enabled: true,
            provider_code: smsConfig.provider_code,
            provider_name: smsConfig.provider_name.trim(),
            endpoint_url: smsConfig.endpoint_url.trim(),
            http_method: smsConfig.http_method,
            auth_type: smsConfig.provider_code === 'smslenz' ? 'none' : smsConfig.auth_type,
            username: smsConfig.provider_code === 'smslenz' ? smsConfig.smslenz_user_id.trim() : smsConfig.username.trim(),
            password: smsConfig.password,
            auth_token: smsConfig.auth_token,
            api_key_header: smsConfig.api_key_header.trim(),
            api_key_value: smsConfig.provider_code === 'smslenz' ? smsConfig.smslenz_api_key : smsConfig.api_key_value,
            sender_id: smsConfig.sender_id.trim(),
            smslenz_user_id: smsConfig.smslenz_user_id.trim(),
            smslenz_api_key: smsConfig.smslenz_api_key,
            timeout_seconds: Number(smsConfig.timeout_seconds || 10),
          },
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setNotice({ type: 'success', text: response.data?.message || 'SMS test sent successfully.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to send SMS test.' });
    } finally {
      setSmsTesting(false);
    }
  };

  const handleSmsProviderCodeChange = (providerCode: 'generic' | 'smslenz') => {
    if (providerCode === 'smslenz') {
      setSmsConfig((prev) => ({
        ...prev,
        provider_code: 'smslenz',
        provider_name: prev.provider_name.trim() || 'SMSLenz.lk',
        endpoint_url: prev.endpoint_url.trim() || 'https://smslenz.lk/api/send-sms',
        http_method: 'POST',
        auth_type: 'none',
      }));
      return;
    }

    setSmsConfig((prev) => ({ ...prev, provider_code: 'generic' }));
  };

  const handleGenerateSmsTemplates = () => {
    const hasExistingContent = [
      smsConfig.message_template,
      smsConfig.loan_release_template,
      smsConfig.mortgage_approval_template,
      smsConfig.birthday_template,
      smsConfig.otp_template,
      smsConfig.deposit_template,
      smsConfig.withdrawal_template,
    ].some((value) => String(value || '').trim() !== '');

    if (hasExistingContent) {
      const confirmed = window.confirm('This will replace current SMS templates with generated defaults. Continue?');
      if (!confirmed) return;
    }

    setSmsConfig((prev) => ({
      ...prev,
      message_template:
        'Dear {{customer_name}}, we received your {{module}} payment of LKR {{amount}} on {{date}}. Ref: {{reference}}. Thank you.',
      loan_release_template:
        'Dear {{customer_name}}, your {{module}} loan has been released. Amount: LKR {{amount}} on {{date}}. Ref: {{reference}}.',
      mortgage_approval_template:
        'Dear {{customer_name}}, your mortgage request has been approved. Amount: LKR {{amount}} on {{date}}. Ref: {{reference}}.',
      birthday_template:
        'Happy Birthday {{customer_name}}! Wishing you health, happiness, and success. - {{app_name}}',
      otp_template:
        'Dear {{customer_name}}, your OTP is {{otp_code}}. It expires in {{expiry_minutes}} minutes. Do not share this code.',
      deposit_template:
        'Dear {{customer_name}}, we received your deposit of LKR {{amount}} on {{date}}. Ref: {{reference}}.',
      withdrawal_template:
        'Dear {{customer_name}}, your withdrawal of LKR {{amount}} was processed on {{date}}. Ref: {{reference}}.',
    }));

    setNotice({ type: 'success', text: 'SMS templates generated. Click Save SMS settings to apply.' });
  };

  const handleSaveWhatsappGateway = async () => {
    if (!token) return;
    setWhatsappConfigSaving(true);
    setNotice(null);
    try {
      const response = await axios.post(
        `/api/system/whatsapp-gateway`,
        {
          enabled: whatsappConfig.enabled,
          provider_name: whatsappConfig.provider_name.trim(),
          endpoint_url: whatsappConfig.endpoint_url.trim(),
          http_method: whatsappConfig.http_method,
          auth_type: whatsappConfig.auth_type,
          username: whatsappConfig.username.trim(),
          password: whatsappConfig.password,
          auth_token: whatsappConfig.auth_token,
          api_key_header: whatsappConfig.api_key_header.trim(),
          api_key_value: whatsappConfig.api_key_value,
          sender_id: whatsappConfig.sender_id.trim(),
          timeout_seconds: Number(whatsappConfig.timeout_seconds || 10),
          message_template: whatsappConfig.message_template.trim(),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const saved = response.data?.config || {};
      setWhatsappConfig((prev) => ({
        ...prev,
        enabled: Boolean(saved.enabled),
      }));
      setNotice({ type: 'success', text: response.data?.message || 'WhatsApp gateway settings saved.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to save WhatsApp gateway settings.' });
    } finally {
      setWhatsappConfigSaving(false);
    }
  };

  const handleTestWhatsappGateway = async () => {
    if (!token) return;
    if (!whatsappTestPhone.trim()) {
      setNotice({ type: 'error', text: 'Enter a phone number for WhatsApp test.' });
      return;
    }

    setWhatsappTesting(true);
    setNotice(null);
    try {
      const response = await axios.post(
        `/api/system/whatsapp-gateway/test`,
        {
          phone: whatsappTestPhone.trim(),
          message: whatsappTestMessage.trim() || 'Test WhatsApp message from Global Capital system.',
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setNotice({ type: 'success', text: response.data?.message || 'WhatsApp test sent successfully.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to send WhatsApp test.' });
    } finally {
      setWhatsappTesting(false);
    }
  };

  useEffect(() => {
    if (!logoFile) return;

    const objectUrl = URL.createObjectURL(logoFile);
    setLogoPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [logoFile]);

  const onCompanyChange = (companyId: number) => {
    setSelectedCompanyId(companyId);
    const company = companies.find((item) => item.id === companyId) || null;
    loadFormFromCompany(company);
    if (token && companyId) {
      fetchTemplates(token, companyId);
    } else {
      setTemplates([]);
    }
    setNotice(null);
  };

  const handleTemplateUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !selectedCompanyId || !templateFile) {
      setNotice({ type: 'error', text: 'Select company, template type, and .docx file first.' });
      return;
    }

    setUploadingTemplate(true);
    setNotice(null);

    const formData = new FormData();
    formData.append('template_type', templateType);
    formData.append('template', templateFile);

    try {
      const response = await axios.post(`/api/companies/${selectedCompanyId}/document-templates`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
        timeout: 180000,
      });

      await fetchTemplates(token, selectedCompanyId);
      setTemplateFile(null);
      const saved = response.data?.data as CompanyTemplate | undefined;
      const label = templateLabel(templateType);
      if (saved?.analysis_status === 'ready') {
        setNotice({
          type: 'success',
          text: `${label} template uploaded and analysed: ${saved.mapped_fields_count ?? 0} of ${saved.fields_count ?? 0} spots will be filled automatically.${saved.analysis_message ? ` ${saved.analysis_message}` : ''} Click "Fields" to check them.`,
        });
      } else if (saved?.analysis_status === 'failed') {
        setNotice({ type: 'error', text: `${label} template uploaded, but it could not be analysed: ${saved.analysis_message || 'unknown error'}` });
      } else {
        setNotice({ type: 'success', text: `${label} template uploaded successfully.${saved?.analysis_message ? ` ${saved.analysis_message}` : ''}` });
      }
    } catch (error: any) {
      const validationErrors = error?.response?.data?.errors;
      if (validationErrors) {
        const message = Object.values(validationErrors).flat().join(' ');
        setNotice({ type: 'error', text: message || 'Template upload failed.' });
      } else {
        setNotice({ type: 'error', text: error?.response?.data?.message || 'Template upload failed.' });
      }
    } finally {
      setUploadingTemplate(false);
    }
  };

  const handleTemplateView = async (templateId: number) => {
    if (!token || !selectedCompanyId) {
      setNotice({ type: 'error', text: 'Company or session is missing.' });
      return;
    }

    try {
      const response = await axios.get(
        `/api/companies/${selectedCompanyId}/document-templates/${templateId}/view`,
        {
          headers: { Authorization: `Bearer ${token}` },
          responseType: 'blob',
        }
      );

      const blob = new Blob([response.data], {
        type: response.headers['content-type'] || 'application/octet-stream',
      });
      const url = window.URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => window.URL.revokeObjectURL(url), 10000);
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Unable to open template file.' });
    }
  };

  const applyFieldsPayload = (data: any) => {
    const template = data?.template as CompanyTemplate | undefined;
    if (!template) return;
    setFieldsModal({
      template,
      fields: Array.isArray(data?.fields) ? (data.fields as TemplateFieldRow[]) : [],
      options: Array.isArray(data?.field_options) ? data.field_options : [],
    });
    setTemplates((current) => current.map((row) => (row.id === template.id ? { ...row, ...template } : row)));
  };

  /** Opens the saved fill-in spots of a template (analysed on upload). */
  const handleTemplateFields = async (templateId: number) => {
    if (!token || !selectedCompanyId) return;
    setFieldsLoadingId(templateId);
    try {
      const response = await axios.get(
        `/api/companies/${selectedCompanyId}/document-templates/${templateId}/fields`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      applyFieldsPayload(response.data);
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Unable to load template fields.' });
    } finally {
      setFieldsLoadingId(null);
    }
  };

  /** Runs the Claude analysis again. Replaces all saved spots, including manual changes. */
  const handleTemplateAnalyse = async () => {
    if (!token || !selectedCompanyId || !fieldsModal) return;
    const hasManual = fieldsModal.fields.some((field) => field.mapped_by === 'manual');
    if (hasManual && !window.confirm('Analyse again will replace your manual field changes. Continue?')) return;
    setAnalysingTemplate(true);
    try {
      const response = await axios.post(
        `/api/companies/${selectedCompanyId}/document-templates/${fieldsModal.template.id}/analyze`,
        {},
        { headers: { Authorization: `Bearer ${token}` }, timeout: 180000 }
      );
      applyFieldsPayload(response.data);
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Template analysis failed.' });
    } finally {
      setAnalysingTemplate(false);
    }
  };

  /** Staff correction: which data field goes in one spot ("none" = leave empty). */
  const handleTemplateFieldChange = async (fieldId: number, fieldKey: string) => {
    if (!token || !selectedCompanyId || !fieldsModal) return;
    setSavingFieldId(fieldId);
    try {
      const response = await axios.patch(
        `/api/companies/${selectedCompanyId}/document-templates/${fieldsModal.template.id}/fields/${fieldId}`,
        { field_key: fieldKey },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const saved = response.data?.field as TemplateFieldRow | undefined;
      if (saved) {
        const fields = fieldsModal.fields.map((field) => (field.id === saved.id ? saved : field));
        const mapped = fields.filter((field) => field.field_key !== 'none').length;
        const templateId = fieldsModal.template.id;
        setFieldsModal({ ...fieldsModal, fields, template: { ...fieldsModal.template, mapped_fields_count: mapped } });
        setTemplates((rows) => rows.map((row) => (row.id === templateId ? { ...row, mapped_fields_count: mapped } : row)));
      }
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Unable to save the field.' });
    } finally {
      setSavingFieldId(null);
    }
  };

  const handleTemplateDelete = async (templateId: number) => {
    if (!token || !selectedCompanyId) {
      setNotice({ type: 'error', text: 'Company or session is missing.' });
      return;
    }

    setDeletingTemplateId(templateId);
    try {
      await axios.delete(
        `/api/companies/${selectedCompanyId}/document-templates/${templateId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      await fetchTemplates(token, selectedCompanyId);
      setNotice({ type: 'success', text: 'Template deleted successfully.' });
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to delete template.' });
    } finally {
      setDeletingTemplateId(null);
      setDeleteTemplateModal({ open: false, id: null, name: '' });
    }
  };

  const handleGetBackup = async () => {
    if (!token || !selectedCompanyId) {
      setNotice({ type: 'error', text: 'Please select a company first.' });
      return;
    }

    setBackingUp(true);
    setNotice(null);

    try {
      const response = await axios.get(`/api/companies/${selectedCompanyId}/backup`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });

      const blob = new Blob([response.data], {
        type: response.headers['content-type'] || 'application/zip',
      });

      const contentDisposition = response.headers['content-disposition'] || '';
      const fileNameMatch = contentDisposition.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
      const serverFileName = decodeURIComponent(fileNameMatch?.[1] || fileNameMatch?.[2] || '');

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = serverFileName || `company_backup_${selectedCompanyId}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      setNotice({ type: 'success', text: 'Company backup downloaded successfully.' });
    } catch (error: any) {
      let message = 'Failed to download company backup.';
      const responseData = error?.response?.data;

      if (responseData instanceof Blob) {
        try {
          const text = await responseData.text();
          const parsed = JSON.parse(text);
          message = parsed?.message || message;
        } catch {
          // Keep default error
        }
      } else if (responseData?.message) {
        message = responseData.message;
      }

      setNotice({ type: 'error', text: message });
    } finally {
      setBackingUp(false);
    }
  };

  const handleGetDatabaseBackup = async () => {
    if (!token || !selectedCompanyId) {
      setNotice({ type: 'error', text: 'Please select a company first.' });
      return;
    }

    setBackingUpDatabase(true);
    setDbBackupProgressPhase('preparing');
    setDbBackupProgressPercent(5);
    setDbBackupProgressLoaded(0);
    setDbBackupProgressTotal(0);
    setNotice(null);

    try {
      const response = await axios.get(`/api/companies/${selectedCompanyId}/database-backup`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
        onDownloadProgress: (event) => {
          setDbBackupProgressPhase('downloading');
          const loaded = Number(event.loaded || 0);
          const total = Number(event.total || 0);
          setDbBackupProgressLoaded(loaded);
          setDbBackupProgressTotal(total);

          if (total > 0) {
            const percent = Math.min(99, Math.max(10, Math.round((loaded / total) * 100)));
            setDbBackupProgressPercent(percent);
          } else {
            setDbBackupProgressPercent((prev) => (prev < 90 ? prev + 3 : prev));
          }
        },
      });

      const blob = new Blob([response.data], {
        type: response.headers['content-type'] || 'application/sql',
      });

      const contentDisposition = response.headers['content-disposition'] || '';
      const fileNameMatch = contentDisposition.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
      const serverFileName = decodeURIComponent(fileNameMatch?.[1] || fileNameMatch?.[2] || '');

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = serverFileName || `database_backup_${selectedCompanyId}.sql`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      setDbBackupProgressPhase('done');
      setDbBackupProgressPercent(100);
      setNotice({ type: 'success', text: 'Database backup downloaded successfully.' });
    } catch (error: any) {
      let message = 'Failed to download database backup.';
      const responseData = error?.response?.data;

      if (responseData instanceof Blob) {
        try {
          const text = await responseData.text();
          const parsed = JSON.parse(text);
          message = parsed?.message || message;
        } catch {
          // Keep default error
        }
      } else if (responseData?.message) {
        message = responseData.message;
      }

      setNotice({ type: 'error', text: message });
    } finally {
      setBackingUpDatabase(false);
      setTimeout(() => {
        setDbBackupProgressPhase('idle');
        setDbBackupProgressPercent(0);
        setDbBackupProgressLoaded(0);
        setDbBackupProgressTotal(0);
      }, 1400);
    }
  };

  const handleSetSystemStatus = async (nextOnline: boolean) => {
    if (!token) {
      setNotice({ type: 'error', text: 'Session is missing. Please login again.' });
      return;
    }

    setUpdatingSystemStatus(true);
    setNotice(null);

    try {
      const response = await axios.post(
        `/api/system/status`,
        { is_online: nextOnline },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      setSystemOnline(Boolean(response.data?.is_online));
      setNotice({ type: 'success', text: response.data?.message || 'System status updated.' });
    } catch (error: any) {
      let message = 'Failed to update system status.';
      const responseData = error?.response?.data;
      if (responseData?.message) {
        message = responseData.message;
      }
      setNotice({ type: 'error', text: message });
    } finally {
      setUpdatingSystemStatus(false);
    }
  };

  const handleResetSystem = async () => {
    if (!token) {
      setNotice({ type: 'error', text: 'Session is missing. Please login again.' });
      return;
    }

    setResettingSystem(true);
    setNotice(null);

    try {
      const response = await axios.post(
        `/api/system/reset`,
        { password: resetPassword },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const superAdmin = response.data?.super_admin || {};
      const emailValue = String(superAdmin?.email || 'superadmin@softcodelk.com');
      const passwordValue = String(superAdmin?.password || '');

      setResetCredentials({ email: emailValue, password: passwordValue });
      setShowResetConfirmModal(false);
      setResetConfirmText('');
      setResetPassword('');
      setShowResetCredentialsModal(true);
      setNotice({ type: 'success', text: 'System reset completed. Please store the new Super Admin credentials.' });
    } catch (error: any) {
      let message = 'Failed to reset system.';
      const responseData = error?.response?.data;

      if (responseData instanceof Blob) {
        try {
          const text = await responseData.text();
          const parsed = JSON.parse(text);
          message = parsed?.message || message;
        } catch {
          // Keep default error
        }
      } else if (responseData?.message) {
        message = responseData.message;
      }

      setNotice({ type: 'error', text: message });
    } finally {
      setResettingSystem(false);
    }
  };

  const handleFullResetSystem = async () => {
    if (!token) {
      setNotice({ type: 'error', text: 'Session is missing. Please login again.' });
      return;
    }

    setFullResettingSystem(true);
    setNotice(null);

    try {
      const response = await axios.post(
        `/api/system/reset-full`,
        { password: fullResetPassword },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const superAdmin = response.data?.super_admin || {};
      const emailValue = String(superAdmin?.email || 'superadmin@softcodelk.com');
      const passwordValue = String(superAdmin?.password || '');

      setResetCredentials({ email: emailValue, password: passwordValue });
      setShowFullResetConfirmModal(false);
      setFullResetConfirmText('');
      setFullResetPassword('');
      setShowResetCredentialsModal(true);
      setNotice({ type: 'success', text: 'Full reset completed. Only Super Admin has been recreated.' });
    } catch (error: any) {
      let message = 'Failed to run full reset.';
      const responseData = error?.response?.data;

      if (responseData instanceof Blob) {
        try {
          const text = await responseData.text();
          const parsed = JSON.parse(text);
          message = parsed?.message || message;
        } catch {
          // Keep default error
        }
      } else if (responseData?.message) {
        message = responseData.message;
      }

      setNotice({ type: 'error', text: message });
    } finally {
      setFullResettingSystem(false);
    }
  };

  const copyResetCredential = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice({ type: 'success', text: `${label} copied to clipboard.` });
    } catch {
      setNotice({ type: 'error', text: `Failed to copy ${label.toLowerCase()}.` });
    }
  };

  const handleLogoChange = (file: File | null) => {
    if (!file) {
      setLogoFile(null);
      setLogoPreview(resolveCompanyLogoUrl(selectedCompany));
      return;
    }

    if (!file.type.startsWith('image/')) {
      setNotice({ type: 'error', text: 'Please choose an image file for the company logo.' });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'Logo file must be 5 MB or smaller.' });
      return;
    }

    setLogoFile(file);
    setNotice(null);
  };

  const handleLogoUpload = async () => {
    if (!token || !selectedCompany || !logoFile) {
      setNotice({ type: 'error', text: 'Select a company and logo file first.' });
      return;
    }

    setUploadingLogo(true);
    setNotice(null);

    const formData = new FormData();
    formData.append('logo', logoFile);

    try {
      const response = await axios.post(`/api/companies/${selectedCompany.id}/logo`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
      });

      const updated = response.data as Company;
      const nextCompanies = companies.map((company) => (company.id === updated.id ? { ...company, ...updated } : company));
      setCompanies(nextCompanies);
      const refreshed = nextCompanies.find((company) => company.id === updated.id) || null;
      loadFormFromCompany(refreshed);
      if (refreshed) {
        const nextLogo = resolveCompanyLogoUrl(refreshed);
        setLogoPreview(nextLogo ? `${nextLogo}${nextLogo.includes('?') ? '&' : '?'}t=${Date.now()}` : '');
      }
      refreshCompanyLogo();
      setNotice({ type: 'success', text: 'Company logo uploaded successfully.' });
    } catch (error: any) {
      const validationErrors = error?.response?.data?.errors;
      if (validationErrors) {
        const message = Object.values(validationErrors).flat().join(' ');
        setNotice({ type: 'error', text: message || 'Logo upload failed.' });
      } else {
        setNotice({ type: 'error', text: error?.response?.data?.message || 'Logo upload failed.' });
      }
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    if (!selectedCompany && superAdminPassword.trim().length < 8) {
      setNotice({ type: 'error', text: 'Super Admin password must be at least 8 characters.' });
      return;
    }

    setSaving(true);
    setNotice(null);

    const payload = {
      name: name.trim(),
      email: email.trim(),
      address: address.trim() || null,
      phone: phone.trim() || null,
      secondary_phone: secondaryPhone.trim() || null,
      whatsapp_no: whatsappNo.trim() || null,
      website: website.trim() || null,
      country: country.trim() || null,
      currency: currency.trim() || null,
    };

    try {
      if (selectedCompany) {
        const response = await axios.put(`/api/companies/${selectedCompany.id}`, payload, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const updated = response.data as Company;
        const nextCompanies = companies.map((company) => (company.id === updated.id ? { ...company, ...updated } : company));
        setCompanies(nextCompanies);
        const refreshed = nextCompanies.find((company) => company.id === updated.id) || null;
        loadFormFromCompany(refreshed);
        setNotice({ type: 'success', text: 'Company details updated successfully.' });
      } else {
        const response = await axios.post(`/api/companies`, {
          ...payload,
          super_admin_password: superAdminPassword,
        }, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const created = response.data as Company;
        const nextCompanies = [created, ...companies];
        setCompanies(nextCompanies);
        setSelectedCompanyId(created.id);
        loadFormFromCompany(created);
        setNotice({ type: 'success', text: 'Company created successfully with Super Admin account.' });
      }
    } catch (error: any) {
      const validationErrors = error?.response?.data?.errors;
      if (validationErrors) {
        const message = Object.values(validationErrors).flat().join(' ');
        setNotice({ type: 'error', text: message || 'Validation failed.' });
      } else {
        setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to save company details.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleHolidaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    setHolidaySaving(true);
    setNotice(null);

    try {
      const payload = {
        holiday_date: holidayForm.holiday_date,
        name: holidayForm.name,
        note: holidayForm.note || null,
        is_active: holidayForm.is_active,
      };

      let message = 'Holiday saved successfully.';
      if (holidayForm.id) {
        const response = await axios.put(
          `/api/microfinance/settings/holidays/${holidayForm.id}`,
          payload,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        message = response.data?.message || message;
      } else {
        const response = await axios.post(`/api/microfinance/settings/holidays`, payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
        message = response.data?.message || message;
      }

      await fetchHolidays(token);
      resetHolidayForm();
      setNotice({ type: 'success', text: message });
    } catch (error: any) {
      setNotice({
        type: 'error',
        text: error?.response?.data?.message || 'Failed to save holiday. Date may already be marked.',
      });
    } finally {
      setHolidaySaving(false);
    }
  };

  const handlePenaltyRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const identification = penaltyForm.identification.trim();
    if (!identification) {
      setNotice({ type: 'error', text: 'Identification is required.' });
      return;
    }

    const amount = Number(penaltyForm.amount_or_rate || 0);
    if (!Number.isFinite(amount) || amount < 0) {
      setNotice({ type: 'error', text: 'Penalty amount/rate must be zero or higher.' });
      return;
    }

    const nextRule: PenaltyRule = {
      id: penaltyForm.id || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      identification,
      applicable_for: penaltyForm.applicable_for,
      penalty_type: penaltyForm.penalty_type,
      value_mode: penaltyForm.value_mode,
      amount_or_rate: Number(amount.toFixed(4)),
      penalty_base: penaltyForm.penalty_base,
      is_active: penaltyForm.is_active,
    };

    if (editingPenaltyId) {
      setPenaltyRules((prev) => prev.map((item) => (item.id === editingPenaltyId ? nextRule : item)));
      setNotice({ type: 'success', text: 'Penalty rule updated in draft. Click Save Panelty Settings.' });
    } else {
      setPenaltyRules((prev) => [...prev, nextRule]);
      setNotice({ type: 'success', text: 'Penalty rule added in draft. Click Save Panelty Settings.' });
    }

    resetPenaltyForm();
  };

  const handlePenaltyEdit = (rule: PenaltyRule) => {
    setEditingPenaltyId(rule.id);
    setPenaltyForm({
      id: rule.id,
      identification: rule.identification,
      applicable_for: rule.applicable_for,
      penalty_type: rule.penalty_type,
      value_mode: rule.value_mode,
      amount_or_rate: String(rule.amount_or_rate),
      penalty_base: rule.penalty_base,
      is_active: rule.is_active,
    });
  };

  const handlePenaltyDelete = (id: string) => {
    setPenaltyRules((prev) => prev.filter((item) => item.id !== id));
    if (editingPenaltyId === id) {
      resetPenaltyForm();
    }
  };

  const handleSavePenaltySettings = async () => {
    if (!token) return;
    setPenaltySaving(true);
    setNotice(null);

    try {
      const response = await axios.post(
        `/api/system/penalty-settings`,
        {
          rules: penaltyRules.map((rule) => ({
            id: rule.id,
            identification: rule.identification,
            applicable_for: rule.applicable_for,
            penalty_type: rule.penalty_type,
            value_mode: rule.value_mode,
            amount_or_rate: rule.amount_or_rate,
            penalty_base: rule.penalty_base,
            is_active: rule.is_active,
          })),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const savedRules = Array.isArray(response.data?.config?.rules) ? response.data.config.rules : [];
      setPenaltyRules(savedRules as PenaltyRule[]);
      setNotice({ type: 'success', text: response.data?.message || 'Penalty settings saved.' });
    } catch (error: any) {
      const validationErrors = error?.response?.data?.errors;
      if (validationErrors) {
        const message = Object.values(validationErrors).flat().join(' ');
        setNotice({ type: 'error', text: message || 'Failed to save penalty settings.' });
      } else {
        setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to save penalty settings.' });
      }
    } finally {
      setPenaltySaving(false);
    }
  };

  const handleBulkPenaltySchemeUpdate = async () => {
    if (!token) return;
    if (!bulkPenaltyScheme) {
      setNotice({ type: 'error', text: 'Select an active penalty rule first.' });
      return;
    }

    setBulkPenaltyApplying(true);
    setBulkPenaltyProgressVisible(true);
    setBulkPenaltyProgressState('running');
    setBulkPenaltyProgress(8);
    setNotice(null);

    const progressTimer = window.setInterval(() => {
      setBulkPenaltyProgress((prev) => {
        if (prev >= 90) return prev;
        const delta = Math.max(2, Math.ceil((90 - prev) / 7));
        return Math.min(90, prev + delta);
      });
    }, 180);

    try {
      const response = await axios.post(
        `/api/system/penalty-settings/bulk-update`,
        {
          product: bulkPenaltyProduct,
          penalty_scheme: bulkPenaltyScheme,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const updatedCount = Number(response.data?.updated_count ?? 0);
      const message = response.data?.message || 'Penalty scheme updated for existing loans.';
      setBulkPenaltyProgress(100);
      setBulkPenaltyProgressState('success');
      setNotice({ type: 'success', text: `${message} Updated loans: ${updatedCount}.` });
    } catch (error: any) {
      const validationErrors = error?.response?.data?.errors;
      setBulkPenaltyProgress(100);
      setBulkPenaltyProgressState('error');
      if (validationErrors) {
        const message = Object.values(validationErrors).flat().join(' ');
        setNotice({ type: 'error', text: message || 'Failed to update existing loan penalty scheme.' });
      } else {
        setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to update existing loan penalty scheme.' });
      }
    } finally {
      window.clearInterval(progressTimer);
      setBulkPenaltyApplying(false);
      window.setTimeout(() => {
        setBulkPenaltyProgressVisible(false);
        setBulkPenaltyProgress(0);
        setBulkPenaltyProgressState('idle');
      }, 900);
    }
  };

  const fetchLoanTransferOfficers = async (authToken: string) => {
    setLoanTransferLoadingOfficers(true);
    let primaryErrorMessage = '';

    const normalizeOfficerRows = (rows: any[]): LoanTransferOfficer[] => {
      return rows
        .filter((row: any) => row && typeof row === 'object')
        .map((row: any) => {
          const firstName = String(row.first_name || '').trim();
          const lastName = String(row.last_name || '').trim();
          const joinedName = `${firstName} ${lastName}`.trim();
          const designationName =
            typeof row.designation === 'object'
              ? String(row.designation?.name || '').trim()
              : String(row.designation || '').trim();
          const branchName =
            typeof row.branch === 'object'
              ? String(row.branch?.name || '').trim()
              : String(row.branch || '').trim();

          return {
            id: Number(row.id || 0),
            employee_code: String(row.employee_code || '').trim(),
            name: String(row.name || joinedName).trim(),
            status: String(row.status || '').trim().toLowerCase(),
            designation: designationName,
            branch: branchName,
          };
        })
        .filter((row: LoanTransferOfficer) => row.id > 0);
    };

    try {
      const response = await axios.get(`/api/system/loan-officer-transfer/officers`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const rows = Array.isArray(response.data?.officers)
        ? response.data.officers
        : Array.isArray(response.data?.data?.officers)
          ? response.data.data.officers
          : Array.isArray(response.data)
            ? response.data
            : [];

      let normalized = normalizeOfficerRows(rows);

      // Fallback: use HR employees endpoint when transfer endpoint is unavailable or returns no rows.
      if (normalized.length === 0) {
        const fallbackRes = await axios.get('/api/hr/employees', {
          headers: { Authorization: `Bearer ${authToken}` },
          params: { per_page: 500 },
        });

        const fallbackRows = Array.isArray(fallbackRes.data)
          ? fallbackRes.data
          : Array.isArray(fallbackRes.data?.data)
            ? fallbackRes.data.data
            : [];

        normalized = normalizeOfficerRows(fallbackRows);
      }

      const uniqueById = new Map<number, LoanTransferOfficer>();
      normalized.forEach((row) => uniqueById.set(row.id, row));
      const finalRows = Array.from(uniqueById.values());

      setLoanTransferOfficers(finalRows);

      if (!loanTransferFromEmployeeId && finalRows.length > 0) {
        setLoanTransferFromEmployeeId(finalRows[0].id);
      }

      setLoanTransferToEmployeeId((prev) => {
        if (!prev) return prev;
        return finalRows.some((item: LoanTransferOfficer) => item.id === prev) ? prev : null;
      });
    } catch (error: any) {
      primaryErrorMessage = String(error?.response?.data?.message || error?.message || '').trim();
      setLoanTransferOfficers([]);
      setNotice({ type: 'error', text: primaryErrorMessage || 'Failed to load officers for loan transfer.' });
    } finally {
      setLoanTransferLoadingOfficers(false);
    }
  };

  const handlePreviewLoanTransfer = async () => {
    if (!token || !loanTransferFromEmployeeId) return;

    setLoanTransferPreviewLoading(true);
    setLoanTransferProgressVisible(true);
    setLoanTransferProgressState('running');
    setLoanTransferProgress(10);
    setLoanTransferResultTotal(0);
    setLoanTransferResultBreakdown([]);

    const progressTimer = window.setInterval(() => {
      setLoanTransferProgress((prev) => {
        if (prev >= 85) return prev;
        const delta = Math.max(2, Math.ceil((85 - prev) / 6));
        return Math.min(85, prev + delta);
      });
    }, 170);

    try {
      const response = await axios.post(
        `/api/system/loan-officer-transfer/preview`,
        {
          from_employee_id: loanTransferFromEmployeeId,
          to_employee_id: loanTransferToEmployeeId || undefined,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const total = Number(response.data?.total_transferable ?? 0);
      const breakdown = Array.isArray(response.data?.breakdown) ? response.data.breakdown : [];
      setLoanTransferPreviewTotal(total);
      setLoanTransferPreviewBreakdown(breakdown as LoanTransferBreakdownRow[]);
      setLoanTransferProgress(100);
      setLoanTransferProgressState('success');
    } catch (error: any) {
      setLoanTransferProgress(100);
      setLoanTransferProgressState('error');
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to preview loan transfer.' });
    } finally {
      window.clearInterval(progressTimer);
      setLoanTransferPreviewLoading(false);
      window.setTimeout(() => {
        setLoanTransferProgressVisible(false);
        setLoanTransferProgress(0);
        setLoanTransferProgressState('idle');
      }, 900);
    }
  };

  const handleApplyLoanTransfer = async () => {
    if (!token || !loanTransferFromEmployeeId || !loanTransferToEmployeeId) {
      setNotice({ type: 'error', text: 'Please select source and target officers.' });
      return;
    }

    if (loanTransferFromEmployeeId === loanTransferToEmployeeId) {
      setNotice({ type: 'error', text: 'Source and target officers must be different.' });
      return;
    }

    setLoanTransferApplying(true);
    setLoanTransferProgressVisible(true);
    setLoanTransferProgressState('running');
    setLoanTransferProgress(8);

    const progressTimer = window.setInterval(() => {
      setLoanTransferProgress((prev) => {
        if (prev >= 90) return prev;
        const delta = Math.max(2, Math.ceil((90 - prev) / 7));
        return Math.min(90, prev + delta);
      });
    }, 170);

    try {
      const response = await axios.post(
        `/api/system/loan-officer-transfer/apply`,
        {
          from_employee_id: loanTransferFromEmployeeId,
          to_employee_id: loanTransferToEmployeeId,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const totalUpdated = Number(response.data?.total_updated ?? 0);
      const breakdown = Array.isArray(response.data?.breakdown) ? response.data.breakdown : [];
      setLoanTransferResultTotal(totalUpdated);
      setLoanTransferResultBreakdown(breakdown as LoanTransferBreakdownRow[]);
      setLoanTransferProgress(100);
      setLoanTransferProgressState('success');
      setNotice({ type: 'success', text: response.data?.message || `Transferred ${totalUpdated} loan assignments.` });

      await handlePreviewLoanTransfer();
    } catch (error: any) {
      setLoanTransferProgress(100);
      setLoanTransferProgressState('error');
      setNotice({ type: 'error', text: error?.response?.data?.message || 'Failed to transfer loans.' });
    } finally {
      window.clearInterval(progressTimer);
      setLoanTransferApplying(false);
      window.setTimeout(() => {
        setLoanTransferProgressVisible(false);
        setLoanTransferProgress(0);
        setLoanTransferProgressState('idle');
      }, 900);
    }
  };

  if (!token) {
    return (
      <PageSkeleton />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 relative overflow-hidden">
      

      <div className="relative z-10 max-w-none mx-auto space-y-6">
        {widgetNotice ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
            {widgetNotice}
          </div>
        ) : null}

        {/* Hero */}
        {isWidgetVisible('hero') ? (
        <div className="relative overflow-hidden rounded-xl border border-white/70 bg-white shadow-md">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}hero`)}
              className="absolute right-3 top-3 z-20 inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/40 bg-white/20 text-white hover:bg-white/30"
              aria-label="Hide company settings hero widget"
            >
              <X className="h-4 w-4" />
            </button>
          </WidgetCloseGate>
          <div className="bg-slate-700 px-6 py-6 sm:px-8">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/30">
                  <Settings className="h-7 w-7 text-white" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-100">Administration</p>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-0.5">Company Settings</h1>
                  <p className="text-sm text-cyan-50/95 mt-1 max-w-2xl">
                    Manage company profile, document templates, global holidays, and system controls from one place.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (token) {
                      fetchCompanies(token);
                      fetchHolidays(token);
                      fetchPenaltySettings(token);
                      fetchSystemStatus(token);
                      fetchSmsGatewayConfig(token);
                      fetchWhatsappGatewayConfig(token);
                    }
                  }}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Dashboard
                </button>
              </div>
            </div>
          </div>
        </div>
        ) : null}

        {/* KPI row */}
        {isWidgetVisible('stats') ? (
        <div className="relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}stats`)}
              className="absolute right-2 -top-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              aria-label="Hide company settings stats widget"
            >
              <X className="h-4 w-4" />
            </button>
          </WidgetCloseGate>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Companies', value: companies.length, sub: selectedCompany?.name || 'No company', icon: Building2, accent: 'bg-cyan-500' },
            { label: 'Templates', value: templates.length, sub: `${activeTemplates} active`, icon: FileText, accent: 'bg-indigo-500' },
            { label: 'Holidays', value: holidays.length, sub: `${activeHolidays} active`, icon: CalendarDays, accent: 'bg-emerald-500' },
            {
              label: 'System',
              value: systemStatusLoading ? '…' : systemOnline ? 'Online' : 'Offline',
              sub: systemOnline ? 'All users can sign in' : 'Admins only',
              icon: Power,
              accent: systemOnline ? 'bg-emerald-500' : 'bg-rose-500',
            },
          ].filter((item) => isWidgetVisible(`stat_${item.label.toLowerCase()}`)).map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="relative rounded-2xl border border-white/80 bg-white p-4 shadow-sm">
                <WidgetCloseGate>
                  <button
                    type="button"
                    onClick={() => void hideWidget(`${widgetPrefix}stat_${item.label.toLowerCase()}`)}
                    className="absolute right-1.5 top-1.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    aria-label={`Hide ${item.label} stat widget`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </WidgetCloseGate>
                <div className="flex items-start justify-between gap-2 pr-6">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{item.label}</p>
                    <p className="mt-1 text-xl font-extrabold text-slate-900 truncate">{item.value}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">{item.sub}</p>
                  </div>
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl r ${item.accent} text-white shadow-sm`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        </div>
        ) : null}

        {/* Section tabs */}
        <div className="rounded-xl border border-white/80 bg-white shadow-lg overflow-hidden">
          <div className="border-b border-slate-100 px-4 sm:px-6 py-4">
            <div className="flex flex-wrap gap-2">
              {visibleSectionTabs.map((tab) => {
                const active = activeSection === tab.key;
                const Icon = tab.icon;
                return (
                  <div key={tab.key} className="relative">
                    <button
                      type="button"
                      onClick={() => setActiveSection(tab.key)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition ${
                        active
                          ? 'bg-slate-700 text-white shadow-md'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                    <WidgetCloseGate>
                      <button
                        type="button"
                        onClick={() => void hideWidget(`${widgetPrefix}tab_${tab.key}`)}
                        className="absolute -right-1.5 -top-1.5 z-10 inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 shadow-sm hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Hide ${tab.label} tab`}
                        title={`Hide ${tab.label} tab`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </WidgetCloseGate>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-4 sm:p-6">
            {allTabsHidden ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-8 text-center">
                <p className="text-sm font-bold text-slate-900">All settings tabs are hidden.</p>
                <p className="mt-1 text-xs text-slate-600">An admin can show them again on the Widget Controls page.</p>
                <button
                  type="button"
                  onClick={() => router.push('/dashboard/widget-controls')}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100"
                >
                  <Settings className="h-4 w-4" />
                  Open Widget Controls
                </button>
              </div>
            ) : loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3">
                <InlineSkeleton />
                <p className="text-sm font-medium text-slate-600">Loading settings…</p>
              </div>
            ) : (
              <>
                {activeSection === 'profile' && (
                  <form onSubmit={handleSave} className="space-y-5">
                    <HideableCard {...hideableCard('profile_intro', 'Company profile info')}>
                    <div className="rounded-2xl border border-cyan-100 bg-cyan-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">Company profile</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Details shown on receipts, agreements, and reports across all modules.
                      </p>
                    </div>
                    </HideableCard>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <label className={labelClass}>Select company</label>
                        <select
                          value={selectedCompanyId ?? ''}
                          onChange={(e) => onCompanyChange(Number(e.target.value))}
                          className={inputClass}
                          disabled={companies.length === 0}
                        >
                          {companies.length === 0 ? (
                            <option value="">No company found — create first</option>
                          ) : (
                            companies.map((company) => (
                              <option key={company.id} value={company.id}>
                                {company.name}
                              </option>
                            ))
                          )}
                        </select>
                      </div>

                      <HideableCard {...hideableCard('profile_logo', 'Company logo')} className="md:col-span-2">
                      <div className="md:col-span-2 rounded-2xl border border-cyan-100 bg-cyan-50/40 p-4">
                        <p className="text-xs font-bold text-slate-700 mb-2">Company logo</p>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                          <div className="h-24 w-24 rounded-xl border border-cyan-200 bg-white overflow-hidden flex items-center justify-center shrink-0">
                            {logoPreview ? (
                              <img
                                src={logoPreview}
                                alt="Company logo preview"
                                className="h-full w-full object-cover"
                                onError={() => setLogoPreview('')}
                              />
                            ) : (
                              <Building2 className="h-8 w-8 text-cyan-300" />
                            )}
                          </div>
                          <div className="flex-1 space-y-2">
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/*"
                              onChange={(e) => handleLogoChange(e.target.files?.[0] || null)}
                              className={`${inputClass} file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-100 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-cyan-800`}
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={handleLogoUpload}
                                disabled={!selectedCompany || !logoFile || uploadingLogo}
                                className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                {uploadingLogo ? 'Uploading…' : 'Upload logo'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setLogoFile(null);
                                  setLogoPreview(resolveCompanyLogoUrl(selectedCompany));
                                }}
                                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Clear selection
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-500">JPG, PNG, or WEBP up to 5 MB.</p>
                          </div>
                        </div>
                      </div>
                      </HideableCard>

                      <div>
                        <label className={labelClass}>Company name *</label>
                        <div className="relative">
                          <Building2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} pl-10`} required />
                        </div>
                      </div>

                      <div>
                        <label className={labelClass}>Email *</label>
                        <div className="relative">
                          <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputClass} pl-10`} required />
                        </div>
                      </div>

                      <div>
                        <label className={labelClass}>Super Admin password {!selectedCompany ? '*' : ''}</label>
                        <input
                          type="password"
                          value={superAdminPassword}
                          onChange={(e) => setSuperAdminPassword(e.target.value)}
                          className={inputClass}
                          placeholder={selectedCompany ? 'Set only when creating a new company' : 'Minimum 8 characters'}
                          minLength={8}
                          required={!selectedCompany}
                          disabled={Boolean(selectedCompany)}
                        />
                      </div>

                      <div>
                        <label className={labelClass}>Phone</label>
                        <div className="relative">
                          <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input value={phone} onChange={(e) => setPhone(e.target.value)} className={`${inputClass} pl-10`} />
                        </div>
                      </div>

                      <div>
                        <label className={labelClass}>Another telephone number</label>
                        <div className="relative">
                          <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input value={secondaryPhone} onChange={(e) => setSecondaryPhone(e.target.value)} className={`${inputClass} pl-10`} />
                        </div>
                      </div>

                      <div>
                        <label className={labelClass}>WhatsApp number</label>
                        <div className="relative">
                          <MessageCircle className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input value={whatsappNo} onChange={(e) => setWhatsappNo(e.target.value)} className={`${inputClass} pl-10`} />
                        </div>
                      </div>

                      <div>
                        <label className={labelClass}>Website</label>
                        <div className="relative">
                          <Globe className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} className={`${inputClass} pl-10`} placeholder="https://example.com" />
                        </div>
                      </div>

                      <div>
                        <label className={labelClass}>Country</label>
                        <select value={country} onChange={(e) => setCountry(e.target.value)} className={inputClass}>
                          <option value="">Select country</option>
                          {countrySelectOptions.map((item) => (
                            <option key={item} value={item}>
                              {item}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className={labelClass}>Currency</label>
                        <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                          <option value="">Select currency</option>
                          {currencySelectOptions.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.name} ({item.code})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <label className={labelClass}>Address</label>
                        <div className="relative">
                          <MapPin className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                          <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={3} className={`${inputClass} pl-10`} />
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                      >
                        <Save className="h-4 w-4" />
                        {saving ? 'Saving…' : selectedCompany ? 'Update company' : 'Create company'}
                      </button>
                    </div>
                  </form>
                )}

                {activeSection === 'accounting' && (
                  <>
                    <HideableCard {...hideableCard('accounting_intro', 'Accounting info')}>
                    <div className="rounded-2xl border border-violet-100 bg-violet-50/50 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <p className="text-xs text-slate-600">Accounting is also available as a standalone module from the main dashboard.</p>
                      <button
                        type="button"
                        onClick={() => router.push('/dashboard/accounting/accounts')}
                        className="text-xs font-bold text-violet-700 hover:text-violet-900 whitespace-nowrap"
                      >
                        Open Accounting module →
                      </button>
                    </div>
                    </HideableCard>
                    <CompanyAccountingPanel
                      token={token}
                      companyId={selectedCompanyId}
                      currency={currency || 'LKR'}
                      onNotice={setNotice}
                      emptyMessage="Create a company profile first"
                    />
                  </>
                )}

                {activeSection === 'templates' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('templates_intro', 'Templates info')}>
                    <div className="rounded-2xl border border-indigo-100 bg-indigo-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">Documentation templates</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Upload a .docx template with labels and empty spaces (for example a table row &quot;Name | empty cell&quot; or a line &quot;ENGINE NO:&quot;).
                        On upload, Claude AI reads only the labels once and saves where each value goes. Downloads then fill the document from the saved
                        positions with no AI, so AI credits are used only once per template. Customer details are never sent to Claude.
                      </p>
                      <p className="text-[11px] text-slate-500 mt-2">
                        Click <span className="font-bold">Fields</span> on a template to check each spot or change its field.
                      </p>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('templates_upload', 'Upload template')}>
                    <form onSubmit={handleTemplateUpload} className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-end rounded-2xl border border-cyan-100 bg-slate-50/50 p-4">
                      <div>
                        <label className={labelClass}>Template type</label>
                        <select
                          value={templateType}
                          onChange={(e) => setTemplateType(e.target.value)}
                          className={inputClass}
                        >
                          {templateTypeGroups.length === 0 && <option value={templateType}>Loading types…</option>}
                          {templateTypeGroups.map((group) => (
                            <optgroup key={group.key} label={group.label}>
                              {group.types.map((type) => (
                                <option key={type.key} value={type.key}>
                                  {type.label}
                                  {type.auto_fill ? ' (auto-fill)' : ''}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        {templateTypeInfo[templateType] && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {templateTypeInfo[templateType].description}
                            {!templateTypeInfo[templateType].autoFill && ' Stored for staff to download and print; not filled automatically yet.'}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className={labelClass}>Template file (.doc / .docx)</label>
                        <input
                          type="file"
                          accept=".doc,.docx"
                          onChange={(e) => setTemplateFile(e.target.files?.[0] || null)}
                          className={`${inputClass} file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-100 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-cyan-800`}
                        />
                      </div>

                      <div className="lg:justify-self-end">
                        <button
                          type="submit"
                          disabled={uploadingTemplate}
                          className="inline-flex w-full lg:w-auto items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                        >
                          <Upload className="h-4 w-4" />
                          {uploadingTemplate ? 'Uploading & analysing…' : 'Upload template'}
                        </button>
                      </div>
                    </form>
                    </HideableCard>

                    <HideableCard {...hideableCard('templates_list', 'Template list')}>
                    <div className="overflow-x-auto rounded-2xl border border-cyan-100">
                      <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                        <thead className="bg-cyan-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                          <tr>
                            <th className="px-4 py-3">Type</th>
                            <th className="px-4 py-3">File</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3">Auto-fill</th>
                            <th className="px-4 py-3">Uploaded</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-cyan-50">
                          {templates.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-10 text-center">
                                <FileText className="h-8 w-8 text-cyan-400 mx-auto" />
                                <p className="mt-2 text-sm font-semibold text-slate-700">No templates uploaded yet</p>
                              </td>
                            </tr>
                          ) : (
                            templates.map((item) => (
                              <tr key={item.id} className="hover:bg-cyan-50/40 transition-colors">
                                <td className="px-4 py-3 font-semibold text-slate-900">{templateLabel(item.template_type)}</td>
                                <td className="px-4 py-3">{item.original_name}</td>
                                <td className="px-4 py-3">
                                  <span
                                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                      item.is_active
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-slate-50 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {item.is_active ? 'Active' : 'Archived'}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-xs" title={item.analysis_message || ''}>
                                  {item.analysis_status === 'ready' ? (
                                    <span className="font-semibold text-emerald-700">
                                      {item.mapped_fields_count ?? 0} of {item.fields_count ?? 0} spots
                                      <span className="ml-1 font-normal text-slate-500">
                                        ({item.analysis_source === 'claude' ? 'Claude AI' : 'basic match'})
                                      </span>
                                    </span>
                                  ) : item.analysis_status === 'failed' ? (
                                    <span className="font-semibold text-rose-700">Analysis failed</span>
                                  ) : item.analysis_status === 'unsupported' ? (
                                    <span className="text-slate-500">Not filled automatically</span>
                                  ) : (
                                    <span className="text-amber-700">Not analysed yet</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-slate-600">{item.created_at ? new Date(item.created_at).toLocaleString() : '—'}</td>
                                <td className="px-4 py-3">
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleTemplateView(item.id)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1.5 text-xs font-bold text-cyan-800 hover:bg-cyan-100"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                      View
                                    </button>
                                    {item.analysis_status !== 'unsupported' && (
                                      <button
                                        type="button"
                                        onClick={() => handleTemplateFields(item.id)}
                                        disabled={fieldsLoadingId === item.id}
                                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                                      >
                                        <ListChecks className="h-3.5 w-3.5" />
                                        {fieldsLoadingId === item.id ? '…' : 'Fields'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDeleteTemplateModal({
                                          open: true,
                                          id: item.id,
                                          name: item.original_name,
                                        })
                                      }
                                      disabled={deletingTemplateId === item.id}
                                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      {deletingTemplateId === item.id ? '…' : 'Delete'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                    </HideableCard>

                  </div>
                )}

                {activeSection === 'holidays' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('holidays_intro', 'Holidays info')}>
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">Global holiday management</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Holidays apply across Microfinance, Finance, and Mortgage loan scheduling.
                      </p>
                    </div>
                    </HideableCard>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <HideableCard {...hideableCard('holidays_form', 'Holiday form')}>
                      <form onSubmit={handleHolidaySubmit} className="rounded-2xl border border-cyan-100 bg-white p-5 space-y-4 shadow-sm">
                        <div className="flex items-center gap-2">
                          <CalendarDays className="h-5 w-5 text-cyan-700" />
                          <h3 className="text-base font-bold text-slate-900">{holidayForm.id ? 'Edit holiday' : 'Mark holiday'}</h3>
                        </div>
                        <div>
                          <label className={labelClass}>Date *</label>
                          <input
                            type="date"
                            value={holidayForm.holiday_date}
                            onChange={(e) => setHolidayForm({ ...holidayForm, holiday_date: e.target.value })}
                            className={inputClass}
                            required
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Holiday name *</label>
                          <input
                            value={holidayForm.name}
                            onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })}
                            placeholder="e.g. Vesak Full Moon Poya"
                            className={inputClass}
                            required
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Note</label>
                          <input
                            value={holidayForm.note}
                            onChange={(e) => setHolidayForm({ ...holidayForm, note: e.target.value })}
                            placeholder="Optional note"
                            className={inputClass}
                          />
                        </div>
                        <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={holidayForm.is_active}
                            onChange={(e) => setHolidayForm({ ...holidayForm, is_active: e.target.checked })}
                            className="rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
                          />
                          <span className="text-sm font-medium text-slate-700">Active holiday</span>
                        </label>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="submit"
                            disabled={holidaySaving}
                            className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <Save className="h-4 w-4" />
                            {holidaySaving ? 'Saving…' : holidayForm.id ? 'Update holiday' : 'Mark holiday'}
                          </button>
                          <button
                            type="button"
                            onClick={resetHolidayForm}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Clear
                          </button>
                        </div>
                      </form>
                      </HideableCard>

                      <HideableCard {...hideableCard('holidays_list', 'Holiday list')}>
                      <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm">
                        <h3 className="text-base font-bold text-slate-900 mb-3">Holiday list</h3>
                        <div className="space-y-2 max-h-[420px] overflow-auto pr-1">
                          {holidays.map((item) => (
                            <div
                              key={item.id}
                              className="rounded-xl border border-cyan-100 bg-white p-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                                <p className="text-xs text-slate-600 mt-0.5">
                                  {formatDate(item.holiday_date)} •{' '}
                                  <span className={item.is_active ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                                    {item.is_active ? 'Active' : 'Inactive'}
                                  </span>
                                  {item.note ? ` • ${item.note}` : ''}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setHolidayForm({
                                    id: item.id,
                                    holiday_date: String(item.holiday_date || '').slice(0, 10),
                                    name: item.name,
                                    note: item.note || '',
                                    is_active: item.is_active,
                                  })
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                            </div>
                          ))}
                          {holidays.length === 0 && (
                            <div className="py-10 text-center">
                              <CalendarDays className="h-8 w-8 text-emerald-400 mx-auto" />
                              <p className="mt-2 text-sm text-slate-500">No holidays marked yet.</p>
                            </div>
                          )}
                        </div>
                      </div>
                      </HideableCard>
                    </div>
                  </div>
                )}

                {activeSection === 'penalty' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('penalty_intro', 'Penalty info')}>
                    <div className="rounded-2xl border border-amber-100 bg-amber-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">Panelty settings</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Configure penalty rules by product type. Values are stored in the database and used by system calculations.
                      </p>
                    </div>
                    </HideableCard>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                      <HideableCard {...hideableCard('penalty_form', 'Penalty rule form')}>
                      <form onSubmit={handlePenaltyRuleSubmit} className="rounded-2xl border border-amber-100 bg-white p-5 space-y-4 shadow-sm">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-5 w-5 text-amber-700" />
                          <h3 className="text-base font-bold text-slate-900">{editingPenaltyId ? 'Edit panelty rule' : 'Add panelty rule'}</h3>
                        </div>

                        <div>
                          <label className={labelClass}>Identification</label>
                          <input
                            type="text"
                            value={penaltyForm.identification}
                            onChange={(e) => setPenaltyForm({ ...penaltyForm, identification: e.target.value })}
                            placeholder="e.g. MF Daily 2%"
                            className={inputClass}
                            required
                          />
                        </div>

                        <div>
                          <label className={labelClass}>Applicable for</label>
                          <select
                            value={penaltyForm.applicable_for}
                            onChange={(e) => setPenaltyForm({ ...penaltyForm, applicable_for: e.target.value as PenaltyApplicableFor })}
                            className={inputClass}
                          >
                            <option value="microfinance">Micro credit</option>
                            <option value="finance">Finance</option>
                            <option value="mortgage">Mortgage</option>
                          </select>
                        </div>

                        <div>
                          <label className={labelClass}>Panelty type</label>
                          <select
                            value={penaltyForm.penalty_type}
                            onChange={(e) => {
                              const nextType = e.target.value as PenaltyType;
                              setPenaltyForm({
                                ...penaltyForm,
                                penalty_type: nextType,
                                value_mode: defaultValueModeForPenaltyType(nextType),
                                penalty_base: penaltyForm.penalty_base,
                              });
                            }}
                            className={inputClass}
                          >
                            {PENALTY_TYPE_OPTIONS.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className={labelClass}>Value unit</label>
                          <select
                            value={penaltyForm.value_mode}
                            onChange={(e) => setPenaltyForm({ ...penaltyForm, value_mode: e.target.value as 'amount' | 'percentage' })}
                            className={inputClass}
                          >
                            <option value="amount">Amount</option>
                            <option value="percentage">Percentage (%)</option>
                          </select>
                        </div>

                        <div>
                          <label className={labelClass}>Penalty base</label>
                          <select
                            value={penaltyForm.penalty_base}
                            onChange={(e) => setPenaltyForm({ ...penaltyForm, penalty_base: e.target.value as PenaltyBase })}
                            className={inputClass}
                          >
                            <option value="installment_amount">Installment Amount</option>
                            <option value="arrears_amount">Arrears Amount</option>
                            <option value="loan_amount">Initial Loan Amount</option>
                          </select>
                          <p className="mt-1 text-[11px] text-slate-500">
                            For percentage rules, penalty can be calculated from installment, arrears, or initial loan amount.
                          </p>
                        </div>

                        <div>
                          <label className={labelClass}>Amount or rate</label>
                          <input
                            type="number"
                            min={0}
                            step="0.0001"
                            value={penaltyForm.amount_or_rate}
                            onChange={(e) => setPenaltyForm({ ...penaltyForm, amount_or_rate: e.target.value })}
                            placeholder="Enter value"
                            className={inputClass}
                            required
                          />
                          <p className="mt-1 text-[11px] text-slate-500">
                            Current unit: {penaltyForm.value_mode === 'percentage' ? 'Percentage (%)' : 'Amount'}.
                          </p>
                        </div>

                        <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={penaltyForm.is_active}
                            onChange={(e) => setPenaltyForm({ ...penaltyForm, is_active: e.target.checked })}
                            className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                          />
                          <span className="text-sm font-medium text-slate-700">Active rule</span>
                        </label>

                        <div className="flex gap-2 pt-1">
                          <button
                            type="submit"
                            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white"
                          >
                            <Save className="h-4 w-4" />
                            {editingPenaltyId ? 'Update rule' : 'Add rule'}
                          </button>
                          <button
                            type="button"
                            onClick={resetPenaltyForm}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Clear
                          </button>
                        </div>
                      </form>
                      </HideableCard>

                      <HideableCard {...hideableCard('penalty_saved_rules', 'Saved penalty rules')}>
                      <div className="rounded-2xl border border-amber-100 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="text-base font-bold text-slate-900">Saved panelty rules (draft)</h3>
                          <button
                            type="button"
                            onClick={handleSavePenaltySettings}
                            disabled={penaltySaving || penaltyLoading}
                            className="inline-flex items-center gap-2 rounded-xl bg-slate-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {penaltySaving ? 'Saving…' : 'Save Panelty Settings'}
                          </button>
                        </div>

                        {penaltyLoading ? (
                          <p className="mt-4 text-sm text-slate-500">Loading penalty rules…</p>
                        ) : penaltyRules.length === 0 ? (
                          <div className="mt-6 rounded-xl border border-dashed border-amber-200 bg-amber-50/40 p-4 text-center">
                            <p className="text-sm font-semibold text-slate-700">No panelty rules yet</p>
                            <p className="mt-1 text-xs text-slate-500">Add at least one rule and click Save Panelty Settings.</p>
                          </div>
                        ) : (
                          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-100">
                            <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                              <thead className="bg-amber-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                <tr>
                                  <th className="px-3 py-2">Identification</th>
                                  <th className="px-3 py-2">Applicable</th>
                                  <th className="px-3 py-2">Panelty type</th>
                                  <th className="px-3 py-2">Unit</th>
                                  <th className="px-3 py-2">Base</th>
                                  <th className="px-3 py-2 text-right">Amount/Rate</th>
                                  <th className="px-3 py-2">Status</th>
                                  <th className="px-3 py-2 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-amber-50">
                                {penaltyRules.map((rule) => (
                                  <tr key={rule.id} className="hover:bg-amber-50/40">
                                    <td className="px-3 py-2 font-semibold text-slate-900">{rule.identification}</td>
                                    <td className="px-3 py-2 font-semibold text-slate-900">{penaltyScopeLabel(rule.applicable_for)}</td>
                                    <td className="px-3 py-2">{penaltyTypeLabel(rule.penalty_type)}</td>
                                    <td className="px-3 py-2">{rule.value_mode === 'percentage' ? 'Percentage (%)' : 'Amount'}</td>
                                    <td className="px-3 py-2">
                                      {rule.penalty_base === 'arrears_amount'
                                        ? 'Arrears Amount'
                                        : rule.penalty_base === 'loan_amount'
                                          ? 'Initial Loan Amount'
                                          : 'Installment Amount'}
                                    </td>
                                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                      {rule.amount_or_rate.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                      {rule.value_mode === 'percentage' ? '%' : ''}
                                    </td>
                                    <td className="px-3 py-2">
                                      <span
                                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                          rule.is_active
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                        }`}
                                      >
                                        {rule.is_active ? 'Active' : 'Inactive'}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2">
                                      <div className="flex items-center justify-end gap-2">
                                        <button
                                          type="button"
                                          onClick={() => handlePenaltyEdit(rule)}
                                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handlePenaltyDelete(rule.id)}
                                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                          Delete
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                      </HideableCard>
                    </div>

                    <HideableCard {...hideableCard('penalty_update_loans', 'Update existing loans penalty scheme')}>
                    <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm">
                      <div className="flex items-center gap-2">
                        <RefreshCw className="h-5 w-5 text-cyan-700" />
                        <h3 className="text-base font-bold text-slate-900">Update existing loans penalty scheme</h3>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        Select product and active rule, then apply in one click to update penalty_scheme for all existing loans of that product.
                      </p>

                      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                        <div>
                          <label className={labelClass}>Product</label>
                          <select
                            value={bulkPenaltyProduct}
                            onChange={(e) => setBulkPenaltyProduct(e.target.value as PenaltyApplicableFor)}
                            className={inputClass}
                          >
                            <option value="microfinance">Micro credit</option>
                            <option value="finance">Finance</option>
                            <option value="mortgage">Mortgage</option>
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className={labelClass}>Penalty rule</label>
                          <select
                            value={bulkPenaltyScheme}
                            onChange={(e) => setBulkPenaltyScheme(e.target.value)}
                            className={inputClass}
                            disabled={bulkPenaltySchemeOptions.length === 0}
                          >
                            {bulkPenaltySchemeOptions.length === 0 && <option value="">No active saved rules for selected product</option>}
                            {bulkPenaltySchemeOptions.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={handleBulkPenaltySchemeUpdate}
                          disabled={bulkPenaltyApplying || !bulkPenaltyScheme}
                          className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                        >
                          <Save className="h-4 w-4" />
                          {bulkPenaltyApplying ? 'Updating…' : 'Update all existing loans'}
                        </button>
                        <p className="text-xs text-slate-500">
                          This updates all rows in selected product loan table.
                        </p>
                      </div>

                      {bulkPenaltyProgressVisible && (
                        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                            <span>
                              {bulkPenaltyProgressState === 'running'
                                ? 'Updating loan penalty scheme...'
                                : bulkPenaltyProgressState === 'success'
                                  ? 'Update completed'
                                  : bulkPenaltyProgressState === 'error'
                                    ? 'Update failed'
                                    : 'Preparing update...'}
                            </span>
                            <span>{Math.round(bulkPenaltyProgress)}%</span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full transition-all duration-200 ${
                                bulkPenaltyProgressState === 'error'
                                  ? 'bg-rose-500'
                                  : bulkPenaltyProgressState === 'success'
                                    ? 'bg-emerald-500'
                                    : 'bg-cyan-500'
                              }`}
                              style={{ width: `${Math.max(0, Math.min(100, bulkPenaltyProgress))}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                    </HideableCard>
                  </div>
                )}

                {activeSection === 'transfer_loans' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('transfer_intro', 'Transfer loans info')}>
                    <div className="rounded-2xl border border-indigo-100 bg-indigo-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">Transfer loans</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Re-assign loans from a resigning credit officer to a new officer in one operation.
                      </p>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('transfer_form', 'Transfer loans form')}>
                    <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className={labelClass}>Source officer (resigning)</label>
                          <select
                            value={loanTransferFromEmployeeId ?? ''}
                            onChange={(e) => setLoanTransferFromEmployeeId(Number(e.target.value) || null)}
                            className={inputClass}
                            disabled={loanTransferLoadingOfficers || loanTransferOfficers.length === 0}
                          >
                            {loanTransferOfficers.length === 0 ? (
                              <option value="">No officers available</option>
                            ) : (
                              loanTransferOfficers.map((officer) => (
                                <option key={officer.id} value={officer.id}>
                                  {officer.employee_code || 'N/A'} - {officer.name} ({officer.designation || 'No designation'})
                                </option>
                              ))
                            )}
                          </select>
                        </div>

                        <div>
                          <label className={labelClass}>Target officer (new)</label>
                          <select
                            value={loanTransferToEmployeeId ?? ''}
                            onChange={(e) => setLoanTransferToEmployeeId(Number(e.target.value) || null)}
                            className={inputClass}
                            disabled={loanTransferLoadingOfficers || loanTransferOfficers.length === 0}
                          >
                            <option value="">Select target officer</option>
                            {loanTransferOfficers
                              .filter((officer) => officer.status === 'active' && officer.id !== loanTransferFromEmployeeId)
                              .map((officer) => (
                                <option key={officer.id} value={officer.id}>
                                  {officer.employee_code || 'N/A'} - {officer.name} ({officer.branch || 'No branch'})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={handlePreviewLoanTransfer}
                          disabled={loanTransferPreviewLoading || !loanTransferFromEmployeeId}
                          className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-sm font-bold text-cyan-800 hover:bg-cyan-100 disabled:opacity-60"
                        >
                          <Eye className="h-4 w-4" />
                          {loanTransferPreviewLoading ? 'Previewing…' : 'Preview transfers'}
                        </button>

                        <button
                          type="button"
                          onClick={handleApplyLoanTransfer}
                          disabled={loanTransferApplying || !loanTransferFromEmployeeId || !loanTransferToEmployeeId}
                          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                        >
                          <RefreshCw className="h-4 w-4" />
                          {loanTransferApplying ? 'Transferring…' : 'Transfer now'}
                        </button>

                        <p className="text-xs text-slate-500">Loan assignments will be moved from selected source to target officer.</p>
                      </div>

                      {loanTransferProgressVisible && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                          <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                            <span>
                              {loanTransferProgressState === 'running'
                                ? (loanTransferApplying ? 'Transferring loans...' : 'Preparing preview...')
                                : loanTransferProgressState === 'success'
                                  ? 'Completed'
                                  : loanTransferProgressState === 'error'
                                    ? 'Operation failed'
                                    : 'Preparing...'}
                            </span>
                            <span>{Math.round(loanTransferProgress)}%</span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full transition-all duration-200 ${
                                loanTransferProgressState === 'error'
                                  ? 'bg-rose-500'
                                  : loanTransferProgressState === 'success'
                                    ? 'bg-emerald-500'
                                    : 'bg-indigo-500'
                              }`}
                              style={{ width: `${Math.max(0, Math.min(100, loanTransferProgress))}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                        <p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Preview result</p>
                        <p className="mt-1 text-sm font-semibold text-slate-900">Total transferable loans: {loanTransferPreviewTotal.toLocaleString()}</p>

                        {loanTransferPreviewBreakdown.length > 0 ? (
                          <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                            {loanTransferPreviewBreakdown.map((row) => (
                              <li key={row.key} className="flex items-center justify-between gap-4">
                                <span>{row.label}</span>
                                <span className="font-bold text-slate-900">{Number(row.count || 0).toLocaleString()}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-slate-500">Run preview to see transfer counts by module.</p>
                        )}
                      </div>

                      {loanTransferResultBreakdown.length > 0 && (
                        <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4">
                          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Last transfer result</p>
                          <p className="mt-1 text-sm font-semibold text-slate-900">Total updated loans: {loanTransferResultTotal.toLocaleString()}</p>
                          <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                            {loanTransferResultBreakdown.map((row) => (
                              <li key={row.key} className="flex items-center justify-between gap-4">
                                <span>{row.label}</span>
                                <span className="font-bold text-slate-900">{Number(row.updated_count || 0).toLocaleString()}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                    </HideableCard>
                  </div>
                )}

                {activeSection === 'system' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('system_intro', 'System administration info')}>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">System administration</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Control online access, download backups, or reset the entire system. Use with caution.
                      </p>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('system_widget_controls', 'Dashboard widget controls')}>
                    <div className="flex flex-col gap-3 rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-bold text-slate-900">Dashboard widget controls</p>
                        <p className="text-xs text-slate-600 mt-0.5">Restore hidden widgets and Fix widgets mode are now on their own page.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => router.push('/dashboard/widget-controls')}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Settings className="h-4 w-4" />
                        Open Widget Controls
                      </button>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('system_night_jobs', 'Night arrears jobs')}>
                    <div className="rounded-2xl border border-amber-100 bg-white p-5 shadow-sm">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="h-5 w-5 text-amber-600" />
                        <div>
                          <h3 className="font-bold text-slate-900">Night arrears jobs</h3>
                          <p className="text-xs text-slate-600 mt-0.5">
                            These jobs run every night and add arrears to loans that are due. Turn a job OFF to stop it; it stays off until you turn it ON again.
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100">
                        {nightJobsLoading && nightJobs.length === 0 ? (
                          <p className="px-4 py-4 text-sm text-slate-500">Loading…</p>
                        ) : nightJobs.length === 0 ? (
                          <p className="px-4 py-4 text-sm text-slate-500">Night job settings are not available.</p>
                        ) : (
                          nightJobs.map((job) => (
                            <div key={job.key} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900">
                                  {job.label}
                                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">every night {job.time}</span>
                                </p>
                                <p className="text-xs text-slate-600 mt-0.5">{job.description}</p>
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  Last log entry: {job.last_log_at || 'none yet'}
                                  {job.is_default ? ' · not changed here yet (default setting)' : ''}
                                </p>
                              </div>
                              <div
                                role="radiogroup"
                                aria-label={job.label}
                                className={`flex shrink-0 items-center gap-4 rounded-xl border px-3 py-2 ${job.enabled ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}
                              >
                                {[
                                  { value: true, text: 'On', color: 'text-emerald-800' },
                                  { value: false, text: 'Off', color: 'text-rose-800' },
                                ].map((option) => (
                                  <label key={option.text} className={`inline-flex items-center gap-1.5 text-sm font-bold ${option.color} ${savingNightJob ? 'cursor-wait' : 'cursor-pointer'}`}>
                                    <input
                                      type="radio"
                                      name={`night-job-${job.key}`}
                                      checked={job.enabled === option.value}
                                      disabled={savingNightJob !== null}
                                      onChange={() => handleSetNightJob(job, option.value)}
                                      className="h-4 w-4"
                                    />
                                    {option.text}
                                  </label>
                                ))}
                                {savingNightJob === job.key && <span className="text-[11px] text-slate-500">Saving…</span>}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    </HideableCard>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <HideableCard {...hideableCard('system_access', 'System access')}>
                      <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <Power className="h-5 w-5 text-cyan-700" />
                          <h3 className="font-bold text-slate-900">System access</h3>
                        </div>
                        <p className="text-sm text-slate-600">
                          Current status:{' '}
                          <span className={`font-bold ${systemOnline ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {systemStatusLoading ? 'Checking…' : systemOnline ? 'ONLINE' : 'OFFLINE (Admins only)'}
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSetSystemStatus(!systemOnline)}
                          disabled={systemStatusLoading || updatingSystemStatus}
                          className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 ${
                            systemOnline
                              ? 'bg-amber-500 hover:opacity-95'
                              : 'bg-emerald-600 hover:opacity-95'
                          }`}
                        >
                          <Power className="h-4 w-4" />
                          {updatingSystemStatus
                            ? 'Updating…'
                            : systemOnline
                              ? 'Set system offline'
                              : 'Set system online'}
                        </button>
                      </div>
                      </HideableCard>

                      <HideableCard {...hideableCard('system_loan_profile', 'Loan profile completion control')}>
                      <div className="rounded-2xl border border-violet-100 bg-white p-5 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <Settings className="h-5 w-5 text-violet-700" />
                          <h3 className="font-bold text-slate-900">Loan profile completion control</h3>
                        </div>
                        <p className="text-sm text-slate-600">
                          Set minimum customer profile completion (%) required to continue from Step 3 in microfinance loan requests.
                        </p>
                        <div className="mt-4 flex items-end gap-2">
                          <div className="flex-1">
                            <label className={labelClass}>Minimum completion percent</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              value={profileCompletionThreshold}
                              onChange={(e) => {
                                const next = Number(e.target.value || 0);
                                setProfileCompletionThreshold(Number.isFinite(next) ? Math.max(0, Math.min(100, next)) : 0);
                              }}
                              className={inputClass}
                              placeholder="e.g. 30"
                              disabled={profileCompletionLoading || profileCompletionSaving}
                            />
                            <p className="mt-1 text-xs text-slate-500">
                              Example: 5 for permissive companies, 70 for stricter credit policy.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleSaveCustomerProfileCompletionSetting}
                            disabled={profileCompletionLoading || profileCompletionSaving}
                            className="inline-flex h-[42px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <Save className="h-4 w-4" />
                            {profileCompletionSaving ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      </div>
                      </HideableCard>

                      <HideableCard {...hideableCard('system_storage_link', 'Public storage link')}>
                      <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-2">
                            <Globe className="h-5 w-5 text-sky-700" />
                            <h3 className="font-bold text-slate-900">Public storage link</h3>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              storageLinkReady ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {storageLinkLoading ? 'Checking…' : storageLinkReady ? 'Linked' : 'Not linked'}
                          </span>
                        </div>
                        <p className="text-sm text-slate-600">
                          If uploaded images are not loading, create the storage link to map public storage files.
                        </p>
                        {(storageLinkPublicPath || storageLinkSourcePath) && (
                          <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3 text-xs text-slate-700 space-y-1">
                            <p><span className="font-semibold text-slate-800">Public path:</span> {storageLinkPublicPath || '-'}</p>
                            <p><span className="font-semibold text-slate-800">Source path:</span> {storageLinkSourcePath || '-'}</p>
                          </div>
                        )}
                        <div className="mt-4 flex gap-2">
                          <button
                            type="button"
                            onClick={handleCreateStorageLink}
                            disabled={storageLinkCreating}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <RefreshCw className="h-4 w-4" />
                            {storageLinkCreating ? 'Linking…' : 'Create/Refresh Storage Link'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!token) return;
                              void fetchStorageLinkStatus(token);
                            }}
                            disabled={storageLinkLoading}
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          >
                            <RefreshCw className="h-4 w-4" />
                            Recheck
                          </button>
                        </div>
                      </div>
                      </HideableCard>

                      <HideableCard {...hideableCard('system_cleanup', 'Project cleanup and optimization')}>
                      <div className="rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <RefreshCw className="h-5 w-5 text-indigo-700" />
                          <h3 className="font-bold text-slate-900">Project cleanup and optimization</h3>
                        </div>
                        <p className="text-sm text-slate-600">
                          Clears stale caches and rebuilds optimized runtime caches to improve page loading speed.
                        </p>
                        <button
                          type="button"
                          onClick={handleOptimizeSystem}
                          disabled={optimizingSystem}
                          className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                        >
                          <RefreshCw className="h-4 w-4" />
                          {optimizingSystem ? 'Optimizing…' : 'Run cleanup and optimize'}
                        </button>

                        {optimizeLastRunAt && (
                          <p className="mt-2 text-xs text-slate-500">
                            Last run: {new Date(optimizeLastRunAt).toLocaleString()}
                          </p>
                        )}

                        {optimizeResults.length > 0 && (
                          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                            {optimizeResults.map((row, index) => (
                              <div key={`${row.command}_${index}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-800">{row.command}</p>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      row.ok ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {row.ok ? 'OK' : `FAILED (${row.exit_code})`}
                                  </span>
                                </div>
                                {row.output && (
                                  <p className="mt-1 whitespace-pre-wrap text-[11px] text-slate-600">{row.output}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      </HideableCard>

                      <HideableCard {...hideableCard('system_backups', 'Backups')}>
                      <div className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <Download className="h-5 w-5 text-emerald-700" />
                          <h3 className="font-bold text-slate-900">Backups</h3>
                        </div>
                        <p className="text-sm text-slate-600 mb-4">Download company files or a full database export.</p>
                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={handleGetBackup}
                            disabled={backingUp || !selectedCompanyId}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <Download className="h-4 w-4" />
                            {backingUp ? 'Preparing backup…' : 'Company backup (.zip)'}
                          </button>
                          <button
                            type="button"
                            onClick={handleGetDatabaseBackup}
                            disabled={backingUpDatabase || !selectedCompanyId}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <Database className="h-4 w-4" />
                            {backingUpDatabase ? 'Preparing fast DB backup…' : 'Fast database backup (.sql)'}
                          </button>
                          {dbBackupProgressPhase !== 'idle' && (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                              <div className="mb-1.5 flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-700">
                                  {dbBackupProgressPhase === 'preparing'
                                    ? 'Preparing SQL dump...'
                                    : dbBackupProgressPhase === 'downloading'
                                      ? 'Downloading backup...'
                                      : 'Completed'}
                                </span>
                                <span className="font-bold text-slate-800">{dbBackupProgressPercent}%</span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full rounded-full bg-slate-700 transition"
                                  style={{ width: `${dbBackupProgressPercent}%` }}
                                />
                              </div>
                              {dbBackupProgressLoaded > 0 && (
                                <p className="mt-1.5 text-[11px] text-slate-600">
                                  Downloaded {(dbBackupProgressLoaded / (1024 * 1024)).toFixed(2)} MB
                                  {dbBackupProgressTotal > 0
                                    ? ` / ${(dbBackupProgressTotal / (1024 * 1024)).toFixed(2)} MB`
                                    : ''}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      </HideableCard>
                    </div>
                    <HideableCard {...hideableCard('system_danger_reset', 'Danger zone reset')}>
                    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-rose-700 shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <h3 className="font-bold text-rose-900">Danger zone — reset entire system</h3>
                          <p className="text-sm text-rose-800 mt-1">
                            Permanently deletes all records and uploaded files, then rebuilds the database. Departments, designations, and Super Admin are preserved.
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowResetConfirmModal(true)}
                            disabled={resettingSystem}
                            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <Trash2 className="h-4 w-4" />
                            {resettingSystem ? 'Resetting…' : 'Reset system'}
                          </button>
                        </div>
                      </div>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('system_full_reset', 'Full reset option')}>
                    <div className="rounded-2xl border border-red-300 bg-red-100 p-5">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-red-800 shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <h3 className="font-bold text-red-950">Full reset option — wipe all tables</h3>
                          <p className="text-sm text-red-900 mt-1">
                            Deletes all table data and storage files, rebuilds the schema, then recreates only the Super Admin account.
                            Departments, designations, and every other business record will be removed.
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowFullResetConfirmModal(true)}
                            disabled={fullResettingSystem}
                            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                          >
                            <Trash2 className="h-4 w-4" />
                            {fullResettingSystem ? 'Running full reset…' : 'Full reset now'}
                          </button>
                        </div>
                      </div>
                    </div>
                    </HideableCard>
                  </div>
                )}

                {activeSection === 'arrears_checker' && isSuperAdmin && <ArrearsCheckerPanel token={token} />}

                {activeSection === 'arrears_reminders' && (
                  <ArrearsRemindersPanel token={token} companies={companies.map((company) => ({ id: company.id, name: company.name }))} />
                )}

                {activeSection === 'connect_device' && <DeviceConnectPanel companyName={selectedCompany?.name ?? companies[0]?.name ?? ''} />}

                {activeSection === 'sms' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('sms_intro', 'SMS gateway info')}>
                    <div className="rounded-2xl border border-indigo-100 bg-indigo-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">SMS gateway integration</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Configure your SMS provider and send automatic SMS for every collection transaction.
                      </p>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('sms_gateway', 'SMS gateway settings')}>
                    <div className="rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm">
                      <div className="flex items-center gap-2 mb-3">
                        <MessageSquare className="h-5 w-5 text-indigo-700" />
                        <h3 className="font-bold text-slate-900">Gateway settings</h3>
                      </div>

                      {smsConfigLoading ? (
                        <p className="text-sm text-slate-500">Loading SMS configuration…</p>
                      ) : (
                        <div className="space-y-4">
                          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={smsConfig.enabled}
                              onChange={(e) => setSmsConfig({ ...smsConfig, enabled: e.target.checked })}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="text-sm font-medium text-slate-700">Enable SMS sending on collections</span>
                          </label>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className={labelClass}>Provider type</label>
                              <select
                                value={smsConfig.provider_code}
                                onChange={(e) => handleSmsProviderCodeChange(e.target.value as 'generic' | 'smslenz')}
                                className={inputClass}
                              >
                                <option value="generic">Generic SMS API</option>
                                <option value="smslenz">SMSLenz.lk</option>
                              </select>
                            </div>
                            <div>
                              <label className={labelClass}>Provider name</label>
                              <input
                                value={smsConfig.provider_name}
                                onChange={(e) => setSmsConfig({ ...smsConfig, provider_name: e.target.value })}
                                className={inputClass}
                                placeholder={smsConfig.provider_code === 'smslenz' ? 'SMSLenz.lk' : 'e.g. NotifyLK'}
                              />
                            </div>
                            <div>
                              <label className={labelClass}>Endpoint URL *</label>
                              <input
                                value={smsConfig.endpoint_url}
                                onChange={(e) => setSmsConfig({ ...smsConfig, endpoint_url: e.target.value })}
                                className={inputClass}
                                placeholder={
                                  smsConfig.provider_code === 'smslenz'
                                    ? 'https://smslenz.lk/api/send-sms'
                                    : 'https://sms.example.com/api/send'
                                }
                              />
                            </div>
                            <div>
                              <label className={labelClass}>HTTP method</label>
                              <select
                                value={smsConfig.http_method}
                                onChange={(e) => setSmsConfig({ ...smsConfig, http_method: e.target.value })}
                                className={inputClass}
                              >
                                <option value="POST">POST</option>
                                <option value="GET">GET</option>
                              </select>
                            </div>
                            {smsConfig.provider_code !== 'smslenz' && (
                              <div>
                                <label className={labelClass}>Auth type</label>
                                <select
                                  value={smsConfig.auth_type}
                                  onChange={(e) => setSmsConfig({ ...smsConfig, auth_type: e.target.value })}
                                  className={inputClass}
                                >
                                  <option value="none">None</option>
                                  <option value="bearer">Bearer token</option>
                                  <option value="basic">Basic auth</option>
                                  <option value="api_key">API key header</option>
                                </select>
                              </div>
                            )}

                            {smsConfig.provider_code === 'smslenz' && (
                              <>
                                <div>
                                  <label className={labelClass}>SMSLenz User ID *</label>
                                  <input
                                    value={smsConfig.smslenz_user_id}
                                    onChange={(e) => setSmsConfig({ ...smsConfig, smslenz_user_id: e.target.value })}
                                    className={inputClass}
                                    placeholder="e.g. 2510"
                                  />
                                </div>
                                <div>
                                  <label className={labelClass}>SMSLenz API Key *</label>
                                  <input
                                    value={smsConfig.smslenz_api_key}
                                    onChange={(e) => setSmsConfig({ ...smsConfig, smslenz_api_key: e.target.value })}
                                    className={inputClass}
                                    placeholder="Paste API key from SMSLenz"
                                  />
                                </div>
                              </>
                            )}

                            {smsConfig.provider_code !== 'smslenz' && smsConfig.auth_type === 'bearer' && (
                              <div className="md:col-span-2">
                                <label className={labelClass}>Bearer token</label>
                                <input
                                  value={smsConfig.auth_token}
                                  onChange={(e) => setSmsConfig({ ...smsConfig, auth_token: e.target.value })}
                                  className={inputClass}
                                  placeholder="Paste API bearer token"
                                />
                              </div>
                            )}

                            {smsConfig.provider_code !== 'smslenz' && smsConfig.auth_type === 'basic' && (
                              <>
                                <div>
                                  <label className={labelClass}>Username</label>
                                  <input
                                    value={smsConfig.username}
                                    onChange={(e) => setSmsConfig({ ...smsConfig, username: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                                <div>
                                  <label className={labelClass}>Password</label>
                                  <input
                                    type="password"
                                    value={smsConfig.password}
                                    onChange={(e) => setSmsConfig({ ...smsConfig, password: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                              </>
                            )}

                            {smsConfig.provider_code !== 'smslenz' && smsConfig.auth_type === 'api_key' && (
                              <>
                                <div>
                                  <label className={labelClass}>API key header</label>
                                  <input
                                    value={smsConfig.api_key_header}
                                    onChange={(e) => setSmsConfig({ ...smsConfig, api_key_header: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                                <div>
                                  <label className={labelClass}>API key value</label>
                                  <input
                                    value={smsConfig.api_key_value}
                                    onChange={(e) => setSmsConfig({ ...smsConfig, api_key_value: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                              </>
                            )}

                            <div>
                              <label className={labelClass}>Sender ID</label>
                              <input
                                value={smsConfig.sender_id}
                                onChange={(e) => setSmsConfig({ ...smsConfig, sender_id: e.target.value })}
                                className={inputClass}
                                placeholder="GLOBALCAP"
                              />
                            </div>
                            <div>
                              <label className={labelClass}>Timeout (seconds)</label>
                              <input
                                type="number"
                                min={3}
                                max={60}
                                value={smsConfig.timeout_seconds}
                                onChange={(e) => setSmsConfig({ ...smsConfig, timeout_seconds: Number(e.target.value || 10) })}
                                className={inputClass}
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className={labelClass}>Collection SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.message_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, message_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, we received your {{module}} payment of LKR {{amount}} on {{date}}. Ref: {{reference}}"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{amount}}'}, {'{{date}}'}, {'{{reference}}'}, {'{{module}}'}
                              </p>
                            </div>

                            <div className="md:col-span-2">
                              <label className={labelClass}>Loan release SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.loan_release_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, loan_release_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, your {{module}} loan has been released. Amount: LKR {{amount}} on {{date}}. Ref: {{reference}}"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{amount}}'}, {'{{date}}'}, {'{{reference}}'}, {'{{module}}'}
                              </p>
                            </div>

                            <div className="md:col-span-2">
                              <label className={labelClass}>Mortgage approval SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.mortgage_approval_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, mortgage_approval_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, your mortgage request has been approved. Amount: LKR {{amount}} on {{date}}. Ref: {{reference}}"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{amount}}'}, {'{{date}}'}, {'{{reference}}'}, {'{{module}}'}
                              </p>
                            </div>

                            <div className="md:col-span-2">
                              <label className={labelClass}>Birthday wishes SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.birthday_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, birthday_template: e.target.value })}
                                className={inputClass}
                                placeholder="Happy Birthday {{customer_name}}! Wishing you health, happiness, and success. - {{app_name}}"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{app_name}}'}, {'{{date}}'}
                              </p>
                            </div>

                            <div className="md:col-span-2">
                              <label className={labelClass}>OTP SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.otp_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, otp_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, your OTP is {{otp_code}}. It expires in {{expiry_minutes}} minutes. Do not share this code."
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{otp_code}}'}, {'{{expiry_minutes}}'}, {'{{app_name}}'}
                              </p>
                            </div>

                            <div className="md:col-span-2">
                              <label className={labelClass}>Deposit SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.deposit_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, deposit_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, we received your deposit of LKR {{amount}} on {{date}}. Ref: {{reference}}. Thank you."
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{amount}}'}, {'{{date}}'}, {'{{reference}}'}, {'{{module}}'}
                              </p>
                            </div>

                            <div className="md:col-span-2">
                              <label className={labelClass}>Withdrawal SMS template</label>
                              <textarea
                                rows={3}
                                value={smsConfig.withdrawal_template}
                                onChange={(e) => setSmsConfig({ ...smsConfig, withdrawal_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, your withdrawal of LKR {{amount}} was processed on {{date}}. Ref: {{reference}}."
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{amount}}'}, {'{{date}}'}, {'{{reference}}'}, {'{{module}}'}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleGenerateSmsTemplates}
                              className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-800 hover:bg-indigo-100"
                            >
                              <FileText className="h-4 w-4" />
                              Generate SMS templates
                            </button>
                            <button
                              type="button"
                              onClick={handleSaveSmsGateway}
                              disabled={smsConfigSaving}
                              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                            >
                              <Save className="h-4 w-4" />
                              {smsConfigSaving ? 'Saving…' : 'Save SMS settings'}
                            </button>
                          </div>

                          <div className="rounded-xl border border-cyan-100 bg-cyan-50/60 p-4">
                            <p className="text-xs font-bold text-slate-700 mb-2">Send test SMS</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <input
                                value={smsTestPhone}
                                onChange={(e) => setSmsTestPhone(e.target.value)}
                                className={inputClass}
                                placeholder={smsConfig.provider_code === 'smslenz' ? 'Recipient phone: 9477XXXXXXX or 077XXXXXXX' : 'Recipient phone number'}
                              />
                              <input
                                value={smsTestMessage}
                                onChange={(e) => setSmsTestMessage(e.target.value)}
                                className={inputClass}
                                placeholder="Optional test message"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleTestSmsGateway}
                              disabled={smsTesting}
                              className="mt-3 inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-2 text-sm font-bold text-cyan-800 hover:bg-cyan-50 disabled:opacity-60"
                            >
                              <MessageSquare className="h-4 w-4" />
                              {smsTesting ? 'Sending…' : 'Send test SMS'}
                            </button>
                            {smsConfig.provider_code === 'smslenz' && (
                              <p className="mt-2 text-[11px] text-slate-600">
                                SMSLenz uses: user_id, api_key, sender_id, contact, and message in the request body.
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    </HideableCard>
                  </div>
                )}

                {activeSection === 'whatsapp' && (
                  <div className="space-y-5">
                    <HideableCard {...hideableCard('whatsapp_intro', 'WhatsApp gateway info')}>
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/80 px-4 py-3">
                      <p className="text-sm font-bold text-slate-900">WhatsApp gateway integration</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Configure your WhatsApp provider and send automatic WhatsApp messages for every collection transaction.
                      </p>
                    </div>
                    </HideableCard>

                    <HideableCard {...hideableCard('whatsapp_gateway', 'WhatsApp gateway settings')}>
                    <div className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
                      <div className="flex items-center gap-2 mb-3">
                        <MessageCircle className="h-5 w-5 text-emerald-700" />
                        <h3 className="font-bold text-slate-900">Gateway settings</h3>
                      </div>

                      {whatsappConfigLoading ? (
                        <p className="text-sm text-slate-500">Loading WhatsApp configuration…</p>
                      ) : (
                        <div className="space-y-4">
                          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={whatsappConfig.enabled}
                              onChange={(e) => setWhatsappConfig({ ...whatsappConfig, enabled: e.target.checked })}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="text-sm font-medium text-slate-700">Enable WhatsApp sending on collections</span>
                          </label>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className={labelClass}>Provider name</label>
                              <input
                                value={whatsappConfig.provider_name}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, provider_name: e.target.value })}
                                className={inputClass}
                                placeholder="e.g. WATI"
                              />
                            </div>
                            <div>
                              <label className={labelClass}>Endpoint URL *</label>
                              <input
                                value={whatsappConfig.endpoint_url}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, endpoint_url: e.target.value })}
                                className={inputClass}
                                placeholder="https://api.example.com/whatsapp/send"
                              />
                            </div>
                            <div>
                              <label className={labelClass}>HTTP method</label>
                              <select
                                value={whatsappConfig.http_method}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, http_method: e.target.value })}
                                className={inputClass}
                              >
                                <option value="POST">POST</option>
                                <option value="GET">GET</option>
                              </select>
                            </div>
                            <div>
                              <label className={labelClass}>Auth type</label>
                              <select
                                value={whatsappConfig.auth_type}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, auth_type: e.target.value })}
                                className={inputClass}
                              >
                                <option value="none">None</option>
                                <option value="bearer">Bearer token</option>
                                <option value="basic">Basic auth</option>
                                <option value="api_key">API key header</option>
                              </select>
                            </div>

                            {whatsappConfig.auth_type === 'bearer' && (
                              <div className="md:col-span-2">
                                <label className={labelClass}>Bearer token</label>
                                <input
                                  value={whatsappConfig.auth_token}
                                  onChange={(e) => setWhatsappConfig({ ...whatsappConfig, auth_token: e.target.value })}
                                  className={inputClass}
                                  placeholder="Paste API bearer token"
                                />
                              </div>
                            )}

                            {whatsappConfig.auth_type === 'basic' && (
                              <>
                                <div>
                                  <label className={labelClass}>Username</label>
                                  <input
                                    value={whatsappConfig.username}
                                    onChange={(e) => setWhatsappConfig({ ...whatsappConfig, username: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                                <div>
                                  <label className={labelClass}>Password</label>
                                  <input
                                    type="password"
                                    value={whatsappConfig.password}
                                    onChange={(e) => setWhatsappConfig({ ...whatsappConfig, password: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                              </>
                            )}

                            {whatsappConfig.auth_type === 'api_key' && (
                              <>
                                <div>
                                  <label className={labelClass}>API key header</label>
                                  <input
                                    value={whatsappConfig.api_key_header}
                                    onChange={(e) => setWhatsappConfig({ ...whatsappConfig, api_key_header: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                                <div>
                                  <label className={labelClass}>API key value</label>
                                  <input
                                    value={whatsappConfig.api_key_value}
                                    onChange={(e) => setWhatsappConfig({ ...whatsappConfig, api_key_value: e.target.value })}
                                    className={inputClass}
                                  />
                                </div>
                              </>
                            )}

                            <div>
                              <label className={labelClass}>Sender ID</label>
                              <input
                                value={whatsappConfig.sender_id}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, sender_id: e.target.value })}
                                className={inputClass}
                                placeholder="GLOBALCAP"
                              />
                            </div>
                            <div>
                              <label className={labelClass}>Timeout (seconds)</label>
                              <input
                                type="number"
                                min={3}
                                max={60}
                                value={whatsappConfig.timeout_seconds}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, timeout_seconds: Number(e.target.value || 10) })}
                                className={inputClass}
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className={labelClass}>Collection WhatsApp template</label>
                              <textarea
                                rows={3}
                                value={whatsappConfig.message_template}
                                onChange={(e) => setWhatsappConfig({ ...whatsappConfig, message_template: e.target.value })}
                                className={inputClass}
                                placeholder="Dear {{customer_name}}, your {{module}} payment of LKR {{amount}} was received on {{date}}. Ref: {{reference}}"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Placeholders: {'{{customer_name}}'}, {'{{amount}}'}, {'{{date}}'}, {'{{reference}}'}, {'{{module}}'}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleSaveWhatsappGateway}
                              disabled={whatsappConfigSaving}
                              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                            >
                              <Save className="h-4 w-4" />
                              {whatsappConfigSaving ? 'Saving…' : 'Save WhatsApp settings'}
                            </button>
                          </div>

                          <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
                            <p className="text-xs font-bold text-slate-700 mb-2">Send test WhatsApp</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <input
                                value={whatsappTestPhone}
                                onChange={(e) => setWhatsappTestPhone(e.target.value)}
                                className={inputClass}
                                placeholder="Recipient phone number"
                              />
                              <input
                                value={whatsappTestMessage}
                                onChange={(e) => setWhatsappTestMessage(e.target.value)}
                                className={inputClass}
                                placeholder="Optional test message"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleTestWhatsappGateway}
                              disabled={whatsappTesting}
                              className="mt-3 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                            >
                              <MessageCircle className="h-4 w-4" />
                              {whatsappTesting ? 'Sending…' : 'Send test WhatsApp'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    </HideableCard>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {showResetConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl rounded-xl border border-rose-200 bg-white shadow-2xl overflow-hidden">
            <div className="bg-rose-600 px-6 py-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 text-white shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-xl font-extrabold text-white">Reset entire system</h3>
                  <p className="text-sm text-rose-100 mt-1">This action cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (resettingSystem) return;
                  setShowResetConfirmModal(false);
                  setResetConfirmText('');
                  setResetPassword('');
                }}
                className="rounded-lg border border-white/30 bg-white/10 p-2 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-sm text-slate-700">
                This will permanently delete all records and uploaded files, and rebuild the database.
                Department data, Designation data, and the Super Admin user will be preserved.
              </p>
              <p className="mt-3 text-sm font-semibold text-rose-700">Type RESET to continue.</p>

              <input
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                className={`${inputClass} mt-3 border-rose-200 bg-rose-50/50`}
                placeholder="Type RESET"
              />

              <label className={`${labelClass} mt-4`}>Enter your password</label>
              <input
                type="password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className={`${inputClass} border-rose-200 bg-rose-50/50`}
                placeholder="Current password"
              />

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (resettingSystem) return;
                    setShowResetConfirmModal(false);
                    setResetConfirmText('');
                    setResetPassword('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleResetSystem}
                  disabled={
                    resettingSystem ||
                    resetConfirmText.trim().toUpperCase() !== 'RESET' ||
                    resetPassword.trim() === ''
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  {resettingSystem ? 'Resetting…' : 'Confirm reset'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFullResetConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div className="w-full max-w-xl rounded-xl border border-red-300 bg-white shadow-2xl overflow-hidden">
            <div className="bg-red-700 px-6 py-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 text-white shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-xl font-extrabold text-white">Full reset option</h3>
                  <p className="text-sm text-rose-100 mt-1">Maximum destructive action. This cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (fullResettingSystem) return;
                  setShowFullResetConfirmModal(false);
                  setFullResetConfirmText('');
                  setFullResetPassword('');
                }}
                className="rounded-lg border border-white/30 bg-white/10 p-2 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-sm text-slate-700">
                This action will wipe all table data and storage files, and then run a clean schema rebuild.
                Only the Super Admin account will be recreated after completion.
              </p>
              <p className="mt-3 text-sm font-semibold text-red-700">Type FULL RESET to continue.</p>

              <input
                value={fullResetConfirmText}
                onChange={(e) => setFullResetConfirmText(e.target.value)}
                className={`${inputClass} mt-3 border-red-200 bg-red-50/60`}
                placeholder="Type FULL RESET"
              />

              <label className={`${labelClass} mt-4`}>Enter your password</label>
              <input
                type="password"
                value={fullResetPassword}
                onChange={(e) => setFullResetPassword(e.target.value)}
                className={`${inputClass} border-red-200 bg-red-50/60`}
                placeholder="Current password"
              />

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (fullResettingSystem) return;
                    setShowFullResetConfirmModal(false);
                    setFullResetConfirmText('');
                    setFullResetPassword('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFullResetSystem}
                  disabled={
                    fullResettingSystem ||
                    fullResetConfirmText.trim().toUpperCase() !== 'FULL RESET' ||
                    fullResetPassword.trim() === ''
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 text-white text-sm font-bold disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  {fullResettingSystem ? 'Running full reset…' : 'Confirm full reset'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showResetCredentialsModal && resetCredentials && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl rounded-xl border border-emerald-200 bg-white shadow-2xl overflow-hidden">
            <div className="bg-emerald-600 px-6 py-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-6 w-6 text-white" />
                <h3 className="text-xl font-extrabold text-white">New Super Admin credentials</h3>
              </div>
              <p className="text-sm text-emerald-50 mt-1">System reset completed. Store these credentials securely.</p>
            </div>

            <div className="p-6 space-y-3">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                <p className="text-[10px] uppercase tracking-wider font-bold text-emerald-700">Email</p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-900 break-all">{resetCredentials.email}</p>
                  <button
                    type="button"
                    onClick={() => copyResetCredential(resetCredentials.email, 'Email')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-amber-100 bg-amber-50 p-3">
                <p className="text-[10px] uppercase tracking-wider font-bold text-amber-700">Password</p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-900 break-all font-mono">{resetCredentials.password}</p>
                  <button
                    type="button"
                    onClick={() => copyResetCredential(resetCredentials.password, 'Password')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-bold text-amber-700 hover:bg-amber-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowResetCredentialsModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('token');
                    setShowResetCredentialsModal(false);
                    router.push('/');
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold"
                >
                  Go to login
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {fieldsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-indigo-200 bg-white shadow-2xl overflow-hidden">
            <div className="bg-indigo-600 px-6 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ListChecks className="h-5 w-5 text-white shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-lg font-extrabold text-white">Template fields</h3>
                  <p className="text-xs text-indigo-100 truncate">
                    {templateLabel(fieldsModal.template.template_type)} · {fieldsModal.template.original_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFieldsModal(null)}
                className="rounded-lg p-1.5 text-white hover:bg-white/15"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-6 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="text-xs text-slate-600">
                {fieldsModal.template.analysis_status === 'ready' ? (
                  <>
                    <span className="font-bold text-emerald-700">
                      {fieldsModal.template.mapped_fields_count ?? 0} of {fieldsModal.template.fields_count ?? fieldsModal.fields.length} spots filled
                    </span>{' '}
                    · analysed by {fieldsModal.template.analysis_source === 'claude' ? 'Claude AI' : 'basic word match'}
                    {fieldsModal.template.analyzed_at ? ` on ${new Date(fieldsModal.template.analyzed_at).toLocaleString()}` : ''}
                  </>
                ) : (
                  <span className="font-bold text-rose-700">Not ready: {fieldsModal.template.analysis_message || 'not analysed yet'}</span>
                )}
                {fieldsModal.template.analysis_status === 'ready' && fieldsModal.template.analysis_message && (
                  <p className="mt-1 text-amber-700">{fieldsModal.template.analysis_message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={handleTemplateAnalyse}
                disabled={analysingTemplate}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                title="Ask Claude AI to read the template again (uses AI credits once)"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${analysingTemplate ? 'animate-spin' : ''}`} />
                {analysingTemplate ? 'Analysing…' : 'Analyse again'}
              </button>
            </div>

            <div className="overflow-y-auto">
              {fieldsModal.fields.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">No fill-in spots saved for this template.</p>
              ) : (
                <table className="min-w-full text-sm text-left text-slate-700">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-2">#</th>
                      <th className="px-4 py-2">Label in template</th>
                      <th className="px-4 py-2">Position in Word file</th>
                      <th className="px-4 py-2">Fill with</th>
                      <th className="px-4 py-2">Set by</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fieldsModal.fields.map((field) => (
                      <tr key={field.id} className={field.field_key === 'none' ? 'bg-slate-50/60' : ''}>
                        <td className="px-4 py-2 text-xs text-slate-500">{field.slot_no + 1}</td>
                        <td className="px-4 py-2 font-semibold text-slate-900">{field.label}</td>
                        <td className="px-4 py-2 text-xs text-slate-600">{field.position}</td>
                        <td className="px-4 py-2">
                          <select
                            value={field.field_key}
                            disabled={savingFieldId === field.id || analysingTemplate}
                            onChange={(e) => handleTemplateFieldChange(field.id, e.target.value)}
                            className="w-full min-w-[220px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:opacity-60"
                          >
                            <option value="none">— Leave empty —</option>
                            {fieldsModal.options.map((option) => (
                              <option key={option.key} value={option.key}>
                                {option.description}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-2 text-xs text-slate-500">
                          {savingFieldId === field.id
                            ? 'Saving…'
                            : field.mapped_by === 'claude'
                              ? 'Claude AI'
                              : field.mapped_by === 'manual'
                                ? 'Staff'
                                : 'Basic match'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="px-6 py-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500">Changes save at once. Downloads use these saved spots with no AI.</p>
              <button
                type="button"
                onClick={() => setFieldsModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTemplateModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl rounded-xl border border-rose-200 bg-white shadow-2xl overflow-hidden">
            <div className="bg-rose-500 px-6 py-4 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-white" />
              <h3 className="text-xl font-extrabold text-white">Delete template</h3>
            </div>
            <div className="p-6">
              <p className="text-sm text-slate-700">
                Are you sure you want to delete &quot;{deleteTemplateModal.name}&quot;? This action cannot be undone and will also remove the stored file.
              </p>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTemplateModal({ open: false, id: null, name: '' })}
                  disabled={deletingTemplateId !== null}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (deleteTemplateModal.id !== null) {
                      handleTemplateDelete(deleteTemplateModal.id);
                    }
                  }}
                  disabled={deletingTemplateId !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-bold disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  {deletingTemplateId !== null ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showNoticeModal && notice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-white/70 bg-white shadow-2xl overflow-hidden">
            <div
              className={`px-6 py-4 flex items-start justify-between gap-3 ${
                notice.type === 'success'
                  ? 'bg-emerald-600'
                  : 'bg-rose-600'
              }`}
            >
              <div className="flex items-start gap-3">
                {notice.type === 'success' ? (
                  <CheckCircle2 className="h-6 w-6 text-white shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-6 w-6 text-white shrink-0 mt-0.5" />
                )}
                <div>
                  <h3 className="text-xl font-extrabold text-white">
                    {notice.type === 'success' ? 'Success' : 'Action Required'}
                  </h3>
                  <p className={`text-sm mt-1 ${notice.type === 'success' ? 'text-emerald-50' : 'text-rose-100'}`}>
                    {notice.type === 'success'
                      ? 'Operation completed successfully.'
                      : 'Please review the message below.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNoticeModal(false);
                  setNotice(null);
                }}
                className="rounded-lg border border-white/30 bg-white/10 p-2 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6">
              <p className="text-sm text-slate-700">{notice.text}</p>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowNoticeModal(false);
                    setNotice(null);
                  }}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white ${
                    notice.type === 'success'
                      ? 'bg-emerald-600'
                      : 'bg-rose-600'
                  }`}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
