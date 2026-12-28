'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bluetooth, CheckCircle2, Cable, Globe, Plus, Printer, RefreshCw, Trash2, Usb, Wifi, XCircle } from 'lucide-react';
import {
  BLE_PRINTER_SERVICES,
  BT_SPP_CLASS_ID,
  InstalledPrinter,
  PrinterKind,
  SavedNetworkPrinter,
  bleTestPrint,
  describeSerialPort,
  getBluetoothApi,
  getSerialApi,
  listInstalledPrinters,
  readSavedNetworkPrinters,
  serialTestPrint,
  testPrintInstalled,
  testPrintNetwork,
  writeSavedNetworkPrinters,
  type BillPrinter,
  billPrinterTypeLabel,
  readBillPrinter,
  rememberBleDevice,
  serialPortIdentity,
  writeBillPrinter,
} from '@/lib/printerDevices';

/* eslint-disable @typescript-eslint/no-explicit-any */

type Notice = { type: 'ok' | 'error'; text: string } | null;
type KindFilter = 'all' | 'bluetooth' | 'network' | 'usb' | 'other';

const KIND_LABEL: Record<PrinterKind, string> = {
  network: 'Network',
  bluetooth: 'Bluetooth',
  usb: 'USB',
  serial: 'COM port',
  virtual: 'Virtual (PDF / file)',
  other: 'Other',
};

const KIND_STYLE: Record<PrinterKind, string> = {
  network: 'bg-sky-100 text-sky-800',
  bluetooth: 'bg-indigo-100 text-indigo-800',
  usb: 'bg-emerald-100 text-emerald-800',
  serial: 'bg-violet-100 text-violet-800',
  virtual: 'bg-slate-100 text-slate-600',
  other: 'bg-slate-100 text-slate-700',
};

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'Something went wrong.';
}

function KindBadge({ kind }: { kind: PrinterKind }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${KIND_STYLE[kind]}`}>{KIND_LABEL[kind]}</span>;
}

export default function DeviceConnectPanel({ companyName }: { companyName: string }) {
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Installed printers (QZ Tray)
  const [qzState, setQzState] = useState<'idle' | 'loading' | 'connected' | 'missing'>('idle');
  const [qzError, setQzError] = useState('');
  const [printers, setPrinters] = useState<InstalledPrinter[]>([]);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [showVirtual, setShowVirtual] = useState(false);

  // Browser devices
  const [bleDevices, setBleDevices] = useState<any[]>([]);
  const [serialPorts, setSerialPorts] = useState<any[]>([]);
  const [hasBluetooth, setHasBluetooth] = useState(false);
  const [hasSerial, setHasSerial] = useState(false);

  // Network printers saved on this computer
  const [networkPrinters, setNetworkPrinters] = useState<SavedNetworkPrinter[]>(() => readSavedNetworkPrinters());

  // Printer used by the "Print bill" button on this computer
  const [billPrinter, setBillPrinter] = useState<BillPrinter | null>(() => readBillPrinter());
  const [netForm, setNetForm] = useState({ name: '', host: '', port: '9100' });

  const loadInstalled = useCallback(async () => {
    setQzState('loading');
    setQzError('');
    try {
      const rows = await listInstalledPrinters();
      setPrinters(rows);
      setQzState('connected');
    } catch (err) {
      setPrinters([]);
      setQzState('missing');
      setQzError(errorText(err));
    }
  }, []);

  const loadBrowserDevices = useCallback(async () => {
    const bt = getBluetoothApi();
    const serial = getSerialApi();
    setHasBluetooth(Boolean(bt));
    setHasSerial(Boolean(serial));
    if (bt && typeof bt.getDevices === 'function') {
      try {
        const devices: any[] = await bt.getDevices();
        devices.forEach((d) => rememberBleDevice(d));
        setBleDevices(devices);
      } catch {
        // getDevices may be disabled in this browser; paired devices still show after "Pair".
      }
    }
    if (serial) {
      try {
        setSerialPorts(await serial.getPorts());
      } catch {
        setSerialPorts([]);
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBrowserDevices();
      void loadInstalled();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadBrowserDevices, loadInstalled]);

  const visiblePrinters = useMemo(() => {
    return printers.filter((row) => {
      if (!showVirtual && row.kind === 'virtual') return false;
      if (kindFilter === 'all') return true;
      if (kindFilter === 'usb') return row.kind === 'usb';
      if (kindFilter === 'other') return row.kind === 'other' || row.kind === 'serial' || row.kind === 'virtual';
      return row.kind === kindFilter;
    });
  }, [printers, kindFilter, showVirtual]);

  const counts = useMemo(() => {
    const real = printers.filter((row) => row.kind !== 'virtual');
    return {
      all: real.length,
      bluetooth: real.filter((row) => row.kind === 'bluetooth').length,
      network: real.filter((row) => row.kind === 'network').length,
      usb: real.filter((row) => row.kind === 'usb').length,
      other: real.filter((row) => row.kind === 'other' || row.kind === 'serial').length,
    };
  }, [printers]);

  const run = async (key: string, okText: string, action: () => Promise<void>) => {
    setBusy(key);
    setNotice(null);
    try {
      await action();
      setNotice({ type: 'ok', text: okText });
    } catch (err) {
      setNotice({ type: 'error', text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  const pairBluetooth = async () => {
    const bt = getBluetoothApi();
    if (!bt) return;
    setNotice(null);
    try {
      const device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BLE_PRINTER_SERVICES });
      rememberBleDevice(device);
      setBleDevices((prev) => (prev.some((d) => d.id === device.id) ? prev : [...prev, device]));
      setNotice({ type: 'ok', text: `Connected to ${device.name || 'Bluetooth device'}.` });
    } catch (err) {
      if ((err as any)?.name !== 'NotFoundError') setNotice({ type: 'error', text: errorText(err) });
    }
  };

  const addSerialPort = async () => {
    const serial = getSerialApi();
    if (!serial) return;
    setNotice(null);
    try {
      await serial.requestPort({ allowedBluetoothServiceClassIds: [BT_SPP_CLASS_ID] });
      setSerialPorts(await serial.getPorts());
      setNotice({ type: 'ok', text: 'Device added.' });
    } catch (err) {
      if ((err as any)?.name !== 'NotFoundError') setNotice({ type: 'error', text: errorText(err) });
    }
  };

  const forgetSerialPort = async (port: any) => {
    try {
      if (typeof port.forget === 'function') await port.forget();
    } finally {
      const serial = getSerialApi();
      setSerialPorts(serial ? await serial.getPorts() : []);
    }
  };

  const forgetBleDevice = async (device: any) => {
    try {
      if (device.gatt?.connected) device.gatt.disconnect();
      if (typeof device.forget === 'function') await device.forget();
    } finally {
      setBleDevices((prev) => prev.filter((d) => d.id !== device.id));
    }
  };

  const addNetworkPrinter = () => {
    const host = netForm.host.trim();
    const port = Number(netForm.port || 9100);
    if (!/^[A-Za-z0-9.-]+$/.test(host)) {
      setNotice({ type: 'error', text: 'Enter a valid IP address or host name.' });
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setNotice({ type: 'error', text: 'Port must be a number between 1 and 65535 (most printers use 9100).' });
      return;
    }
    const row: SavedNetworkPrinter = {
      id: `${Date.now()}`,
      name: netForm.name.trim() || `Printer ${host}`,
      host,
      port,
    };
    const next = [...networkPrinters.filter((p) => !(p.host === host && p.port === port)), row];
    setNetworkPrinters(next);
    writeSavedNetworkPrinters(next);
    setNetForm({ name: '', host: '', port: '9100' });
    setNotice({ type: 'ok', text: `${row.name} saved on this computer.` });
  };

  const removeNetworkPrinter = (id: string) => {
    const next = networkPrinters.filter((p) => p.id !== id);
    setNetworkPrinters(next);
    writeSavedNetworkPrinters(next);
  };

  const [paperColumns, setPaperColumns] = useState<number>(() => readBillPrinter()?.columns ?? 48);
  const columns = paperColumns;

  const chooseBillPrinter = (printer: BillPrinter | null) => {
    writeBillPrinter(printer);
    setBillPrinter(printer);
    setNotice(
      printer
        ? { type: 'ok', text: `${printer.name} will now print bills on this computer.` }
        : { type: 'ok', text: 'Bills will print through the browser print window.' }
    );
  };

  const changePaper = (value: number) => {
    setPaperColumns(value);
    if (billPrinter) {
      const next = { ...billPrinter, columns: value } as BillPrinter;
      writeBillPrinter(next);
      setBillPrinter(next);
    }
  };

  const billButton = (active: boolean, make: () => BillPrinter) =>
    active ? (
      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5" /> Bill printer
      </span>
    ) : (
      <button
        type="button"
        onClick={() => chooseBillPrinter(make())}
        className="rounded-lg border border-indigo-200 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
      >
        Use for bills
      </button>
    );

  const filterButton = (key: KindFilter, label: string, count: number) => (
    <button
      key={key}
      type="button"
      onClick={() => setKindFilter(key)}
      className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
        kindFilter === key ? 'bg-slate-700 text-white shadow-md' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      {label} ({count})
    </button>
  );

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 flex gap-3">
        <Printer className="h-5 w-5 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Connect device</p>
          <p>
            Shows the printers on <b>this computer</b>: paired Bluetooth printers, network printers and USB printers. Device
            settings are kept on this computer only, so set them up on each computer that prints bills.
          </p>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-sm font-semibold flex items-center gap-2 ${
            notice.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {notice.text}
        </div>
      )}

      {/* Bill printer */}
      <section className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Bill printer on this computer</p>
            {billPrinter ? (
              <p className="text-sm font-bold text-slate-900">
                {billPrinter.name} <span className="font-semibold text-slate-500">({billPrinterTypeLabel(billPrinter)})</span>
              </p>
            ) : (
              <p className="text-sm font-semibold text-slate-700">Not chosen – &quot;Print bill&quot; opens the browser print window.</p>
            )}
          </div>
          <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            Receipt paper
            <select
              value={paperColumns}
              onChange={(e) => changePaper(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
            >
              <option value={48}>80 mm (48 characters)</option>
              <option value={32}>58 mm (32 characters)</option>
            </select>
          </label>
          {billPrinter && (
            <button
              type="button"
              onClick={() => chooseBillPrinter(null)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Stop using (browser print)
            </button>
          )}
        </div>
        <p className="text-xs text-slate-600">
          Click <b>Use for bills</b> on a printer below. After that, the <b>Print bill</b> button on the collection and payment
          screens sends the bill straight to that printer. Receipt paper size is used by Bluetooth, serial and network receipt printers.
        </p>
      </section>

      {/* Installed printers */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Printer className="h-4 w-4" /> Printers installed on this computer
          </h3>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              qzState === 'connected' ? 'bg-emerald-100 text-emerald-800' : qzState === 'missing' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {qzState === 'connected' ? 'Print agent connected' : qzState === 'missing' ? 'Print agent not found' : 'Checking...'}
          </span>
          <button
            type="button"
            onClick={() => void loadInstalled()}
            disabled={qzState === 'loading'}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${qzState === 'loading' ? 'animate-spin' : ''}`} /> Load printers
          </button>
        </div>

        {qzState === 'missing' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-1">
            <p className="font-bold">The print agent (QZ Tray) is not running on this computer.</p>
            <p>A web page cannot read the Windows printer list by itself. To list every printer:</p>
            <ol className="list-decimal pl-5 space-y-0.5">
              <li>
                Install QZ Tray (free) from{' '}
                <a href="https://qz.io/download/" target="_blank" rel="noopener noreferrer" className="font-bold underline">
                  qz.io/download
                </a>
                .
              </li>
              <li>Pair the Bluetooth printer in Windows Settings → Bluetooth &amp; devices, and add network printers in Windows.</li>
              <li>Start QZ Tray, then click <b>Load printers</b>. Click <b>Allow</b> when QZ Tray asks about this website.</li>
            </ol>
            {qzError && <p className="text-xs text-amber-700">Details: {qzError}</p>}
          </div>
        )}

        {qzState === 'connected' && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {filterButton('all', 'All', counts.all)}
              {filterButton('bluetooth', 'Bluetooth', counts.bluetooth)}
              {filterButton('network', 'Network', counts.network)}
              {filterButton('usb', 'USB', counts.usb)}
              {filterButton('other', 'Other', counts.other)}
              <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                <input type="checkbox" checked={showVirtual} onChange={(e) => setShowVirtual(e.target.checked)} />
                Show PDF / virtual printers
              </label>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Printer</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Port / address</th>
                    <th className="px-3 py-2">Driver</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visiblePrinters.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                        No printers of this type found.
                      </td>
                    </tr>
                  )}
                  {visiblePrinters.map((row) => (
                    <tr key={row.name}>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {row.name}
                        {row.isDefault && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">Default</span>}
                      </td>
                      <td className="px-3 py-2"><KindBadge kind={row.kind} /></td>
                      <td className="px-3 py-2 text-slate-600">{row.connection || '-'}</td>
                      <td className="px-3 py-2 text-slate-600">{row.driver || '-'}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void run(`inst:${row.name}`, `Test page sent to ${row.name}.`, () => testPrintInstalled(row.name, companyName))}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          {busy === `inst:${row.name}` ? 'Printing...' : 'Test print'}
                        </button>
                        <span className="ml-2 inline-block">{billButton(billPrinter?.source === 'installed' && billPrinter.name === row.name, () => ({ source: 'installed', name: row.name, columns }))}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Bluetooth + serial from the browser */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Bluetooth className="h-4 w-4" /> Bluetooth and serial printers (connect from the browser)
          </h3>
          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void pairBluetooth()}
              disabled={!hasBluetooth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Bluetooth className="h-3.5 w-3.5" /> Find Bluetooth printer
            </button>
            <button
              type="button"
              onClick={() => void addSerialPort()}
              disabled={!hasSerial}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              <Cable className="h-3.5 w-3.5" /> Add paired Bluetooth / USB port
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Works in Google Chrome or Microsoft Edge. &quot;Find Bluetooth printer&quot; is for Bluetooth Low Energy receipt printers.
          &quot;Add paired Bluetooth / USB port&quot; is for printers already paired in Windows (classic Bluetooth) or plugged in by USB.
          {!hasBluetooth && !hasSerial && ' This browser does not support either option.'}
        </p>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Device</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bleDevices.length === 0 && serialPorts.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-4 text-center text-slate-500">
                    No devices connected from this browser yet.
                  </td>
                </tr>
              )}
              {bleDevices.map((device) => (
                <tr key={`ble:${device.id}`}>
                  <td className="px-3 py-2 font-semibold text-slate-800">{device.name || 'Unnamed Bluetooth device'}</td>
                  <td className="px-3 py-2"><KindBadge kind="bluetooth" /></td>
                  <td className="px-3 py-2 text-right space-x-2">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void run(`ble:${device.id}`, `Test page sent to ${device.name || 'device'}.`, () => bleTestPrint(device, companyName, columns))}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {busy === `ble:${device.id}` ? 'Printing...' : 'Test print'}
                    </button>
                    <span className="inline-block">{billButton(billPrinter?.source === 'bluetooth' && billPrinter.deviceId === String(device.id), () => ({ source: 'bluetooth', name: device.name || 'Bluetooth printer', deviceId: String(device.id), columns }))}</span>
                    <button
                      type="button"
                      onClick={() => void forgetBleDevice(device)}
                      className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
              {serialPorts.map((port, index) => {
                const info = describeSerialPort(port, index);
                return (
                  <tr key={`serial:${index}`}>
                    <td className="px-3 py-2 font-semibold text-slate-800 flex items-center gap-2">
                      {info.kind === 'usb' ? <Usb className="h-4 w-4 text-emerald-600" /> : <Cable className="h-4 w-4 text-violet-600" />}
                      {info.label}
                    </td>
                    <td className="px-3 py-2"><KindBadge kind={info.kind === 'serial' ? 'serial' : info.kind} /></td>
                    <td className="px-3 py-2 text-right space-x-2">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void run(`serial:${index}`, `Test page sent to ${info.label}.`, () => serialTestPrint(port, companyName, columns))}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {busy === `serial:${index}` ? 'Printing...' : 'Test print'}
                      </button>
                      <span className="inline-block">{billButton(billPrinter?.source === 'serial' && billPrinter.index === index && billPrinter.usbVendorId === serialPortIdentity(port, index).usbVendorId && billPrinter.bluetoothServiceClassId === serialPortIdentity(port, index).bluetoothServiceClassId, () => ({ source: 'serial', name: info.label, ...serialPortIdentity(port, index), columns }))}</span>
                      <button
                        type="button"
                        onClick={() => void forgetSerialPort(port)}
                        className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Network printers */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <Wifi className="h-4 w-4" /> Network printers by IP address
        </h3>
        <p className="text-xs text-slate-500">
          For a receipt printer on the office network (Wi-Fi or LAN) that is not installed in Windows. Test print needs the print
          agent (QZ Tray) running.
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_110px_auto]">
          <input
            value={netForm.name}
            onChange={(e) => setNetForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Name (e.g. Counter printer)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            value={netForm.host}
            onChange={(e) => setNetForm((f) => ({ ...f, host: e.target.value }))}
            placeholder="IP address (e.g. 192.168.1.50)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            value={netForm.port}
            onChange={(e) => setNetForm((f) => ({ ...f, port: e.target.value.replace(/[^0-9]/g, '') }))}
            placeholder="Port"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={addNetworkPrinter}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
          >
            <Plus className="h-3.5 w-3.5" /> Add printer
          </button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Address</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {networkPrinters.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-4 text-center text-slate-500">
                    No network printers saved.
                  </td>
                </tr>
              )}
              {networkPrinters.map((row) => (
                <tr key={row.id}>
                  <td className="px-3 py-2 font-semibold text-slate-800 flex items-center gap-2">
                    <Globe className="h-4 w-4 text-sky-600" /> {row.name}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{row.host}:{row.port}</td>
                  <td className="px-3 py-2 text-right space-x-2">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void run(`net:${row.id}`, `Test page sent to ${row.name}.`, () => testPrintNetwork(row.host, row.port, companyName, columns))}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {busy === `net:${row.id}` ? 'Printing...' : 'Test print'}
                    </button>
                    <span className="inline-block">{billButton(billPrinter?.source === 'network' && billPrinter.host === row.host && billPrinter.port === row.port, () => ({ source: 'network', name: row.name, host: row.host, port: row.port, columns }))}</span>
                    <button
                      type="button"
                      onClick={() => removeNetworkPrinter(row.id)}
                      className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="inline h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
