'use client';

import axios from 'axios';
import { useEffect, useMemo, useState } from 'react';
import {
  CircleAlert,
  CircleCheck,
  FileText,
  ImageUp,
  Images,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

/**
 * Customers → Import from Image.
 * 1. Staff pick photos of a customer list (or ID cards).
 * 2. The server reads them with its own OCR (nothing is sent outside) and returns name / NIC / phone rows.
 * 3. Staff check or correct the rows. Rows with a name, a valid NIC and a phone are saved as customers.
 */

type ImageInfo = {
  index: number;
  file_name: string;
  rows_found: number;
  error: string | null;
  raw_text: string;
};

type ReadRow = {
  image_index: number;
  name: string | null;
  nic: string | null;
  phone: string | null;
  address: string | null;
  existing_customer_code: string | null;
  issues: string[];
  line: string;
};

type SaveResult = {
  index: number;
  status: 'saved' | 'skipped';
  message: string;
  customer_code?: string;
};

type EditRow = {
  key: number;
  imageIndex: number | null;
  name: string;
  nic: string;
  phone: string;
  address: string;
  readNic: string;
  serverIssues: string[];
  existingCode: string | null;
  excluded: boolean;
  line: string;
  result: SaveResult | null;
};

const MAX_FILES = 10;
const ACCEPT = '.jpg,.jpeg,.png,.bmp,.tif,.tiff,.webp';

const normalizePhone = (value: string): string | null => {
  const digits = value.replace(/[Oo]/g, '0').replace(/\D/g, '');
  if (/^0[1-9]\d{8}$/.test(digits)) return digits;
  const intl = digits.match(/^94([1-9]\d{8})$/);
  if (intl) return `0${intl[1]}`;
  if (/^7\d{8}$/.test(digits)) return `0${digits}`;
  return null;
};

const isValidNic = (value: string): boolean => {
  const nic = value.replace(/[\s-]/g, '').toUpperCase();
  let days: number | null = null;
  if (/^\d{9}[VX]$/.test(nic)) days = Number(nic.slice(2, 5));
  else if (/^(19|20)\d{10}$/.test(nic)) days = Number(nic.slice(4, 7));
  if (days === null) return false;
  if (days > 500) days -= 500;
  return days >= 1 && days <= 366;
};

const nicKey = (value: string): string => {
  const nic = value.replace(/[\s-]/g, '').toUpperCase();
  const old = nic.match(/^(\d{5})(\d{4})[VX]$/);
  return old ? `19${old[1]}0${old[2]}` : nic;
};

const rowIssues = (row: EditRow, duplicateKeys: Set<string>): string[] => {
  const issues: string[] = [];
  if ((row.name.match(/\p{L}/gu) || []).length < 3) issues.push('Name missing');
  if (!row.nic.trim()) issues.push('NIC missing');
  else if (!isValidNic(row.nic)) issues.push('NIC not valid');
  if (!row.phone.trim()) issues.push('Phone missing');
  else if (!normalizePhone(row.phone)) issues.push('Phone not valid');
  if (row.nic.trim() && row.nic.trim().toUpperCase() === row.readNic.toUpperCase()) {
    issues.push(...row.serverIssues.filter((issue) => issue === 'Already registered'));
  }
  if (row.nic.trim() && duplicateKeys.has(nicKey(row.nic))) issues.push('Same NIC twice');
  return issues;
};

const CELL_INPUT =
  'h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-500';

export default function CustomerImageImport({
  open,
  apiBase,
  headers,
  onClose,
  onSaved,
}: {
  open: boolean;
  apiBase: string;
  headers: Record<string, string>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [images, setImages] = useState<ImageInfo[] | null>(null);
  const [rows, setRows] = useState<EditRow[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [openText, setOpenText] = useState<number | null>(null);
  const [summary, setSummary] = useState<{ saved: number; skipped: number } | null>(null);

  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => {
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [previews]);

  const duplicateKeys = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach((row) => {
      if (row.result?.status === 'saved' || !row.nic.trim()) return;
      const key = nicKey(row.nic);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key));
  }, [rows]);

  const checked = rows.map((row) => {
    const issues = row.result?.status === 'saved' ? [] : rowIssues(row, duplicateKeys);
    return { row, issues, ready: issues.length === 0 && row.result?.status !== 'saved' };
  });
  const toSave = checked.filter((item) => item.ready && !item.row.excluded);
  const readyCount = checked.filter((item) => item.ready).length;
  const savedCount = rows.filter((row) => row.result?.status === 'saved').length;

  if (!open) return null;

  const resetAll = () => {
    setFiles([]);
    setImages(null);
    setRows([]);
    setError('');
    setSummary(null);
    setOpenText(null);
  };

  const close = () => {
    if (reading || saving) return;
    resetAll();
    onClose();
  };

  const addFiles = (picked: File[]) => {
    const merged = [...files];
    picked.forEach((file) => {
      if (!merged.some((item) => item.name === file.name && item.size === file.size)) merged.push(file);
    });
    setError(merged.length > MAX_FILES ? `Up to ${MAX_FILES} images at a time. Only the first ${MAX_FILES} were kept.` : '');
    setFiles(merged.slice(0, MAX_FILES));
  };

  const readImages = async () => {
    if (files.length === 0) {
      setError('Choose at least one image.');
      return;
    }
    setReading(true);
    setError('');
    setSummary(null);
    try {
      const form = new FormData();
      files.forEach((file) => form.append('files[]', file));
      const response = await axios.post(`${apiBase}/customers/import-image/read`, form, { headers, timeout: 180000 });
      const readRows = (response.data?.rows || []) as ReadRow[];
      let key = nextKey;
      setRows(
        readRows.map((row) => ({
          key: key++,
          imageIndex: row.image_index,
          name: row.name || '',
          nic: row.nic || '',
          phone: row.phone || '',
          address: row.address || '',
          readNic: row.nic || '',
          serverIssues: row.issues || [],
          existingCode: row.existing_customer_code,
          excluded: false,
          line: row.line || '',
          result: null,
        }))
      );
      setNextKey(key);
      setImages((response.data?.images || []) as ImageInfo[]);
      if (readRows.length === 0) {
        setError('No customer details were found. Use a clear, straight photo of a printed list, or add the rows by hand.');
      }
    } catch (err) {
      const message = axios.isAxiosError(err) ? String(err.response?.data?.message || '') : '';
      setError(message || 'Could not read the images. Please try again.');
    } finally {
      setReading(false);
    }
  };

  const updateRow = (key: number, patch: Partial<EditRow>) => {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch, result: row.result?.status === 'saved' ? row.result : null } : row)));
  };

  const addEmptyRow = () => {
    setRows((prev) => [
      ...prev,
      { key: nextKey, imageIndex: null, name: '', nic: '', phone: '', address: '', readNic: '', serverIssues: [], existingCode: null, excluded: false, line: '', result: null },
    ]);
    setNextKey((value) => value + 1);
    if (images === null) setImages([]);
  };

  const saveRows = async () => {
    if (toSave.length === 0) return;
    setSaving(true);
    setError('');
    try {
      const payload = toSave.map(({ row }) => ({
        name: row.name.trim(),
        nic: row.nic.replace(/[\s-]/g, '').toUpperCase(),
        phone: normalizePhone(row.phone) || row.phone.trim(),
        address: row.address.trim(),
      }));
      const response = await axios.post(`${apiBase}/customers/import-image/save`, { rows: payload }, { headers });
      const results = (response.data?.results || []) as SaveResult[];
      const resultByKey = new Map<number, SaveResult>();
      results.forEach((result) => {
        const target = toSave[result.index];
        if (target) resultByKey.set(target.row.key, result);
      });
      setRows((prev) => prev.map((row) => (resultByKey.has(row.key) ? { ...row, result: resultByKey.get(row.key) || null } : row)));
      setSummary({ saved: Number(response.data?.saved || 0), skipped: Number(response.data?.skipped || 0) });
      if (Number(response.data?.saved || 0) > 0) onSaved();
    } catch (err) {
      const message = axios.isAxiosError(err) ? String(err.response?.data?.message || '') : '';
      setError(message || 'Could not save the customers. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const reviewing = images !== null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 md:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-import-title"
        className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white text-slate-900 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 md:px-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Images className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-700">Customer Onboarding</p>
              <h3 id="image-import-title" className="text-lg font-bold text-slate-900">Register Customers from Image</h3>
              <p className="text-sm text-slate-500">
                Upload photos of a customer list or ID cards. Rows with a name, NIC and phone number are saved.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto bg-slate-50/60 p-5 md:p-6">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {summary && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
              <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {summary.saved} customer{summary.saved === 1 ? '' : 's'} saved
                {summary.skipped > 0 ? `, ${summary.skipped} not saved (see the Status column)` : ''}. Open each customer later to add the other details.
              </span>
            </div>
          )}

          <section className="rounded-lg border border-slate-200 bg-white">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">1. Images</h4>
                <p className="text-xs text-slate-500">Up to {MAX_FILES} photos or scans (JPG, PNG). Clear, straight, printed text reads best.</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                Read on our own server – not sent outside
              </span>
            </header>
            <div className="space-y-4 p-5">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-emerald-400 hover:bg-emerald-50/40 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20">
                <ImageUp className="h-8 w-8 text-slate-400" />
                <span className="text-sm font-semibold text-emerald-700">Choose images</span>
                <span className="text-xs text-slate-500">You can choose several images at once</span>
                <input
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="sr-only"
                  disabled={reading || saving}
                  onChange={(e) => {
                    addFiles(Array.from(e.target.files || []));
                    e.target.value = '';
                  }}
                />
              </label>

              {files.length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                  {files.map((file, index) => {
                    const info = images?.find((image) => image.index === index);
                    return (
                      <div key={`${file.name}-${file.size}`} className="overflow-hidden rounded-md border border-slate-200 bg-white">
                        <div className="relative h-24 bg-slate-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={previews[index]} alt={`Image ${index + 1}`} className="h-full w-full object-cover" />
                          <span className="absolute left-1.5 top-1.5 rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            Image {index + 1}
                          </span>
                          {!reviewing && (
                            <button
                              type="button"
                              onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                              aria-label={`Remove image ${index + 1}`}
                              className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded bg-white/90 text-slate-600 hover:text-rose-600"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="px-2 py-1.5">
                          <p className="truncate text-xs text-slate-700" title={file.name}>{file.name}</p>
                          {info && (
                            <div className="flex items-center justify-between gap-1">
                              <p className={`text-[11px] font-semibold ${info.rows_found > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                                {info.rows_found > 0 ? `${info.rows_found} found` : 'Nothing found'}
                              </p>
                              {info.raw_text && (
                                <button
                                  type="button"
                                  onClick={() => setOpenText(openText === index ? null : index)}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                                >
                                  <FileText className="h-3 w-3" />
                                  Text
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {openText !== null && images?.find((image) => image.index === openText)?.raw_text && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-1 flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-700">Text read from Image {openText + 1}</p>
                    <button type="button" onClick={() => setOpenText(null)} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
                      Hide
                    </button>
                  </div>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-xs text-slate-600">
                    {images?.find((image) => image.index === openText)?.raw_text}
                  </pre>
                </div>
              )}
            </div>
          </section>

          {reviewing && (
            <section className="rounded-lg border border-slate-200 bg-white">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">2. Check the customers</h4>
                  <p className="text-xs text-slate-500">
                    Correct anything the reader got wrong. Only rows marked <span className="font-semibold text-emerald-700">Ready</span> are saved.
                    Date of birth and gender come from the NIC.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addEmptyRow}
                  disabled={saving}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add row
                </button>
              </header>

              {rows.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">No rows yet. Press &quot;Add row&quot; to type a customer in.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-600">
                        <th className="w-10 px-3 py-2.5"><span className="sr-only">Save</span></th>
                        <th className="w-16 px-2 py-2.5">From</th>
                        <th className="px-2 py-2.5">Name *</th>
                        <th className="w-44 px-2 py-2.5">NIC *</th>
                        <th className="w-40 px-2 py-2.5">Phone *</th>
                        <th className="px-2 py-2.5">Address</th>
                        <th className="w-48 px-2 py-2.5">Status</th>
                        <th className="w-10 px-2 py-2.5"><span className="sr-only">Remove</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {checked.map(({ row, issues, ready }) => {
                        const saved = row.result?.status === 'saved';
                        return (
                          <tr key={row.key} className={`border-b border-slate-100 align-top ${saved ? 'bg-emerald-50/50' : ''}`}>
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                className="mt-2.5 h-4 w-4 accent-emerald-600"
                                checked={saved || (ready && !row.excluded)}
                                disabled={!ready || saving}
                                onChange={(e) => updateRow(row.key, { excluded: !e.target.checked })}
                                aria-label="Save this customer"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <span className="mt-2 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600" title={row.line}>
                                {row.imageIndex === null ? 'Typed' : `Img ${row.imageIndex + 1}`}
                              </span>
                            </td>
                            <td className="px-2 py-2">
                              <input className={CELL_INPUT} value={row.name} disabled={saved || saving} onChange={(e) => updateRow(row.key, { name: e.target.value })} placeholder="K.A. Perera" aria-label="Name" />
                            </td>
                            <td className="px-2 py-2">
                              <input className={CELL_INPUT} value={row.nic} disabled={saved || saving} onChange={(e) => updateRow(row.key, { nic: e.target.value })} placeholder="851234567V" aria-label="NIC" />
                            </td>
                            <td className="px-2 py-2">
                              <input className={CELL_INPUT} value={row.phone} disabled={saved || saving} onChange={(e) => updateRow(row.key, { phone: e.target.value })} placeholder="07XXXXXXXX" aria-label="Phone" />
                            </td>
                            <td className="px-2 py-2">
                              <input className={CELL_INPUT} value={row.address} disabled={saved || saving} onChange={(e) => updateRow(row.key, { address: e.target.value })} placeholder="Optional" aria-label="Address" />
                            </td>
                            <td className="px-2 py-2">
                              {saved ? (
                                <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                  <CircleCheck className="h-3.5 w-3.5" />
                                  Saved · {row.result?.customer_code}
                                </span>
                              ) : row.result?.status === 'skipped' ? (
                                <span className="mt-1.5 inline-flex items-start gap-1 text-xs font-semibold text-rose-700">
                                  <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                                  {row.result.message}
                                </span>
                              ) : ready ? (
                                <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                                  <CircleCheck className="h-3.5 w-3.5" />
                                  {row.excluded ? 'Ready (not ticked)' : 'Ready'}
                                </span>
                              ) : (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {issues.map((issue) => (
                                    <span key={issue} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                      {issue === 'Already registered' && row.existingCode ? `Already registered (${row.existingCode})` : issue}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="px-2 py-2">
                              {!saved && (
                                <button
                                  type="button"
                                  onClick={() => setRows((prev) => prev.filter((item) => item.key !== row.key))}
                                  disabled={saving}
                                  aria-label="Remove row"
                                  className="mt-1 inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 bg-white px-5 py-3 sm:flex-row sm:items-center sm:justify-between md:px-6">
          <p className="text-xs text-slate-500">
            {reviewing
              ? `${rows.length} row${rows.length === 1 ? '' : 's'} · ${readyCount} ready · ${savedCount} saved`
              : 'Name, NIC and phone are needed to save a customer. Other details can be added later.'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} disabled={reading || saving} className="h-10 rounded-md px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60">
              {savedCount > 0 ? 'Done' : 'Cancel'}
            </button>
            {reviewing && (
              <button
                type="button"
                onClick={resetAll}
                disabled={reading || saving}
                className="h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                New images
              </button>
            )}
            {!reviewing ? (
              <button
                type="button"
                onClick={() => void readImages()}
                disabled={reading || files.length === 0}
                className="inline-flex h-10 items-center gap-2 rounded-md bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4" />}
                {reading ? 'Reading images...' : 'Read Images'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void saveRows()}
                disabled={saving || toSave.length === 0}
                className="inline-flex h-10 items-center gap-2 rounded-md bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CircleCheck className="h-4 w-4" />}
                {saving ? 'Saving...' : `Save ${toSave.length} Customer${toSave.length === 1 ? '' : 's'}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
