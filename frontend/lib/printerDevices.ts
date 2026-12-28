'use client';

// Printer / device helpers for the "Connect device" settings tab.
// A web page cannot read the Windows printer list by itself, so:
//  - Installed printers (USB, paired Bluetooth, network) come from QZ Tray, a free local
//    print agent (https://qz.io) that must be installed and running on this computer.
//  - Bluetooth (BLE) printers can be paired straight from Chrome / Edge (Web Bluetooth).
//  - Paired Bluetooth printers that show as a COM port, and USB serial printers, can be
//    opened from Chrome / Edge (Web Serial).
//  - Network printers (IP + port) can be saved here and test-printed through QZ Tray.

export type PrinterKind = 'network' | 'bluetooth' | 'usb' | 'serial' | 'virtual' | 'other';

export type InstalledPrinter = {
  name: string;
  driver: string | null;
  connection: string | null;
  isDefault: boolean;
  kind: PrinterKind;
};

export type SavedNetworkPrinter = {
  id: string;
  name: string;
  host: string;
  port: number;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type QzApi = any;

let qzPromise: Promise<QzApi> | null = null;

async function loadQz(): Promise<QzApi> {
  if (!qzPromise) {
    qzPromise = import('qz-tray').then((mod: any) => {
      const qz = mod.default ?? mod;
      // No signing certificate: QZ Tray asks the user once to allow this website.
      qz.security.setCertificatePromise((resolve: (value?: string) => void) => resolve());
      qz.security.setSignaturePromise(() => (resolve: (value?: string) => void) => resolve());
      return qz;
    });
  }
  return qzPromise;
}

export async function connectQz(): Promise<QzApi> {
  const qz = await loadQz();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect({ retries: 1, delay: 1 });
  }
  return qz;
}

export async function disconnectQz(): Promise<void> {
  const qz = await loadQz();
  if (qz.websocket.isActive()) {
    await qz.websocket.disconnect();
  }
}

export function classifyPrinter(name: string, connection: string | null, driver: string | null): PrinterKind {
  const conn = String(connection ?? '').trim();
  const text = `${name} ${conn} ${driver ?? ''}`;
  if (/^(nul:|file:|portprompt:|xps|pdf)/i.test(conn) || /(microsoft print to pdf|xps document|onenote|fax|send to)/i.test(name)) {
    return 'virtual';
  }
  if (/(bluetooth|\bbt\b)/i.test(text) || /^bth/i.test(conn)) return 'bluetooth';
  if (/^(ip_|wsd|tcp|http|https|ipp|lpd|\\\\)/i.test(conn) || /\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(conn)) {
    return 'network';
  }
  if (/^usb/i.test(conn)) return 'usb';
  if (/^com\d+/i.test(conn)) return 'serial';
  return 'other';
}

export async function listInstalledPrinters(): Promise<InstalledPrinter[]> {
  const qz = await connectQz();
  let defaultName = '';
  try {
    defaultName = String((await qz.printers.getDefault()) ?? '');
  } catch {
    defaultName = '';
  }

  let rows: any[] = [];
  try {
    rows = (await qz.printers.details()) ?? [];
  } catch {
    const names: string[] = (await qz.printers.find()) ?? [];
    rows = names.map((name) => ({ name }));
  }

  return rows
    .map((row) => {
      const name = String(row?.name ?? '');
      const connection = row?.connection ? String(row.connection) : null;
      const driver = row?.driver ? String(row.driver) : null;
      return {
        name,
        driver,
        connection,
        isDefault: Boolean(row?.default) || (defaultName !== '' && name === defaultName),
        kind: classifyPrinter(name, connection, driver),
      };
    })
    .filter((row) => row.name !== '')
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

/* ---------- Saved network printers (this computer only) ---------- */

const NETWORK_KEY = 'mc_network_printers';

export function readSavedNetworkPrinters(): SavedNetworkPrinter[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(NETWORK_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((row) => row && row.host) : [];
  } catch {
    return [];
  }
}

export function writeSavedNetworkPrinters(rows: SavedNetworkPrinter[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(NETWORK_KEY, JSON.stringify(rows));
}

/* ---------- Web Bluetooth / Web Serial (Chrome, Edge) ---------- */

// Services used by common Bluetooth thermal printers.
export const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
];

// Bluetooth Serial Port Profile (classic Bluetooth printers).
export const BT_SPP_CLASS_ID = '00001101-0000-1000-8000-00805f9b34fb';

export function getBluetoothApi(): any | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as any).bluetooth ?? null;
}

export function getSerialApi(): any | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as any).serial ?? null;
}

/* ---------- Receipt text for receipt printers (ESC/POS) ---------- */

export type ReceiptLine =
  | { kind: 'text'; text: string; align?: 'left' | 'center'; bold?: boolean; big?: boolean }
  | { kind: 'row'; label: string; value: string; bold?: boolean }
  | { kind: 'divider' }
  | { kind: 'blank' };

function toAscii(value: string): string {
  return String(value ?? '')
    .replace(/[–—−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E]/g, '?');
}

function wrap(text: string, width: number): string[] {
  const words = toAscii(text).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = '';
  for (const word of words) {
    let w = word;
    while (w.length > width) {
      if (current) {
        out.push(current);
        current = '';
      }
      out.push(w.slice(0, width));
      w = w.slice(width);
    }
    if (!current) current = w;
    else if (current.length + 1 + w.length <= width) current += ` ${w}`;
    else {
      out.push(current);
      current = w;
    }
  }
  if (current) out.push(current);
  return out.length ? out : [''];
}

function rowLines(label: string, value: string, width: number): string[] {
  const l = toAscii(label);
  const v = toAscii(value);
  if (l.length + 1 + v.length <= width) {
    return [`${l}${' '.repeat(width - l.length - v.length)}${v}`];
  }
  // Too long for one line: label on its own line, value right aligned below.
  return [...wrap(l, width), ...wrap(v, width).map((part) => part.padStart(width))];
}

/** ESC/POS bytes for a receipt. columns = characters per line (80mm paper = 48, 58mm paper = 32). */
export function buildEscPos(lines: ReceiptLine[], columns: number): Uint8Array {
  const ESC = '\x1B';
  const GS = '\x1D';
  let out = `${ESC}@`;
  const setAlign = (align: 'left' | 'center') => `${ESC}a${align === 'center' ? '\x01' : '\x00'}`;
  const setBold = (on: boolean) => `${ESC}E${on ? '\x01' : '\x00'}`;
  const setBig = (on: boolean) => `${GS}!${on ? '\x11' : '\x00'}`;

  for (const item of lines) {
    if (item.kind === 'divider') {
      out += setAlign('left') + '-'.repeat(columns) + '\n';
    } else if (item.kind === 'blank') {
      out += '\n';
    } else if (item.kind === 'row') {
      out += setAlign('left') + setBold(Boolean(item.bold));
      out += rowLines(item.label, item.value, columns).join('\n') + '\n';
      out += setBold(false);
    } else {
      const width = item.big ? Math.floor(columns / 2) : columns;
      out += setAlign(item.align ?? 'left') + setBold(Boolean(item.bold)) + setBig(Boolean(item.big));
      out += wrap(item.text, width).join('\n') + '\n';
      out += setBig(false) + setBold(false);
    }
  }
  out += `${setAlign('left')}\n\n\n\n${GS}VA\x10`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

function testLines(companyName: string): ReceiptLine[] {
  return [
    { kind: 'text', text: companyName || 'MicroCredit', align: 'center', bold: true },
    { kind: 'text', text: 'Printer test', align: 'center' },
    { kind: 'text', text: new Date().toLocaleString(), align: 'center' },
    { kind: 'blank' },
    { kind: 'text', text: 'If you can read this, the printer works.', align: 'center' },
  ];
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

/* ---------- Sending to a device ---------- */

/** Print an HTML page on a printer installed in Windows (through QZ Tray). */
export async function printHtmlInstalled(printerName: string, html: string, paper: 'thermal' | 'page' = 'thermal'): Promise<void> {
  const qz = await connectQz();
  const config = qz.configs.create(
    printerName,
    paper === 'thermal' ? { units: 'mm', margins: 3, size: { width: 80, height: null } } : { units: 'mm', margins: 10 }
  );
  await qz.print(config, [
    { type: 'pixel', format: 'html', flavor: 'plain', data: html, options: { pageWidth: paper === 'thermal' ? 74 : 190 } },
  ]);
}

/** Send raw printer bytes to a network printer (IP:port) through QZ Tray. */
export async function sendRawNetwork(host: string, port: number, bytes: Uint8Array): Promise<void> {
  const qz = await connectQz();
  const config = qz.configs.create({ host, port });
  let data = '';
  bytes.forEach((b) => {
    data += String.fromCharCode(b);
  });
  await qz.print(config, [{ type: 'raw', format: 'command', flavor: 'plain', data }]);
}

export async function bleWrite(device: any, bytes: Uint8Array): Promise<void> {
  if (!device?.gatt) throw new Error('This device has no Bluetooth printing service.');
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  let characteristic: any = null;
  const services: any[] = await server.getPrimaryServices();
  for (const service of services) {
    const chars: any[] = await service.getCharacteristics();
    characteristic = chars.find((c) => c.properties?.write || c.properties?.writeWithoutResponse) ?? null;
    if (characteristic) break;
  }
  if (!characteristic) throw new Error('No writable printer channel found on this device.');

  const chunk = 100;
  for (let i = 0; i < bytes.length; i += chunk) {
    const part = bytes.slice(i, i + chunk);
    if (characteristic.properties?.writeWithoutResponse && characteristic.writeValueWithoutResponse) {
      await characteristic.writeValueWithoutResponse(part);
    } else {
      await characteristic.writeValue(part);
    }
  }
}

export async function serialWrite(port: any, bytes: Uint8Array, baudRate = 9600): Promise<void> {
  const alreadyOpen = Boolean(port.writable);
  if (!alreadyOpen) await port.open({ baudRate });
  try {
    const writer = port.writable.getWriter();
    try {
      await writer.write(bytes);
    } finally {
      writer.releaseLock();
    }
  } finally {
    if (!alreadyOpen) await port.close();
  }
}

/* ---------- Test prints (Connect device tab) ---------- */

export async function testPrintInstalled(printerName: string, companyName: string): Promise<void> {
  const body = testLines(companyName)
    .map((line) => (line.kind === 'text' ? escapeHtml(line.text) : ''))
    .join('<br/>');
  await printHtmlInstalled(printerName, `<html><body style="font-family:Arial,sans-serif;font-size:12px;text-align:center;">${body}</body></html>`);
}

export async function testPrintNetwork(host: string, port: number, companyName: string, columns = 48): Promise<void> {
  await sendRawNetwork(host, port, buildEscPos(testLines(companyName), columns));
}

export async function bleTestPrint(device: any, companyName: string, columns = 48): Promise<void> {
  await bleWrite(device, buildEscPos(testLines(companyName), columns));
}

export async function serialTestPrint(port: any, companyName: string, columns = 48): Promise<void> {
  await serialWrite(port, buildEscPos(testLines(companyName), columns));
}

/* ---------- Bill printer chosen for this computer ---------- */

export type BillPrinter =
  | { source: 'installed'; name: string; columns: number }
  | { source: 'network'; name: string; host: string; port: number; columns: number }
  | { source: 'bluetooth'; name: string; deviceId: string; columns: number }
  | {
      source: 'serial';
      name: string;
      index: number;
      usbVendorId?: number;
      usbProductId?: number;
      bluetoothServiceClassId?: string;
      columns: number;
    };

const BILL_PRINTER_KEY = 'mc_bill_printer';
export const BILL_PRINTER_EVENT = 'mc-bill-printer-changed';

export function readBillPrinter(): BillPrinter | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(BILL_PRINTER_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object' || !parsed.source || !parsed.name) return null;
    return { ...parsed, columns: Number(parsed.columns) === 32 ? 32 : 48 } as BillPrinter;
  } catch {
    return null;
  }
}

export function writeBillPrinter(printer: BillPrinter | null): void {
  if (typeof window === 'undefined') return;
  if (printer) window.localStorage.setItem(BILL_PRINTER_KEY, JSON.stringify(printer));
  else window.localStorage.removeItem(BILL_PRINTER_KEY);
  window.dispatchEvent(new Event(BILL_PRINTER_EVENT));
}

export function billPrinterTypeLabel(printer: BillPrinter): string {
  if (printer.source === 'installed') return 'Installed printer';
  if (printer.source === 'network') return `Network ${printer.host}:${printer.port}`;
  if (printer.source === 'bluetooth') return 'Bluetooth';
  return printer.bluetoothServiceClassId ? 'Bluetooth (COM port)' : 'USB / serial port';
}

// Bluetooth devices connected in this browser session (getDevices() is not available in every browser).
const bleSessionDevices = new Map<string, any>();

export function rememberBleDevice(device: any): void {
  if (device?.id) bleSessionDevices.set(String(device.id), device);
}

async function findBleDevice(deviceId: string): Promise<any | null> {
  const cached = bleSessionDevices.get(deviceId);
  if (cached) return cached;
  const bt = getBluetoothApi();
  if (bt && typeof bt.getDevices === 'function') {
    try {
      const devices: any[] = await bt.getDevices();
      const found = devices.find((d) => String(d.id) === deviceId) ?? null;
      if (found) rememberBleDevice(found);
      return found;
    } catch {
      return null;
    }
  }
  return null;
}

export function serialPortIdentity(port: any, index: number) {
  const info = typeof port?.getInfo === 'function' ? port.getInfo() : {};
  return {
    index,
    usbVendorId: info?.usbVendorId ?? undefined,
    usbProductId: info?.usbProductId ?? undefined,
    bluetoothServiceClassId: info?.bluetoothServiceClassId ?? undefined,
  };
}

async function findSerialPort(printer: Extract<BillPrinter, { source: 'serial' }>): Promise<any | null> {
  const serial = getSerialApi();
  if (!serial) return null;
  const ports: any[] = await serial.getPorts();
  const same = ports.filter((port, i) => {
    const id = serialPortIdentity(port, i);
    return (
      id.usbVendorId === printer.usbVendorId &&
      id.usbProductId === printer.usbProductId &&
      id.bluetoothServiceClassId === printer.bluetoothServiceClassId
    );
  });
  if (same.length === 1) return same[0];
  if (same.length > 1) return ports[printer.index] && same.includes(ports[printer.index]) ? ports[printer.index] : same[0];
  return null;
}

export type BillPrintJob = {
  /** Full HTML page, used for printers installed in Windows. */
  html: string;
  /** Text lines, used for receipt printers that take ESC/POS (network, Bluetooth, serial). */
  lines: ReceiptLine[];
  paper?: 'thermal' | 'page';
};

/** Send one or more bills to the bill printer chosen on this computer. */
export async function printToBillPrinter(printer: BillPrinter, jobs: BillPrintJob[]): Promise<void> {
  if (!jobs.length) return;
  if (printer.source === 'installed') {
    for (const job of jobs) await printHtmlInstalled(printer.name, job.html, job.paper ?? 'thermal');
    return;
  }

  const parts = jobs.map((job) => buildEscPos(job.lines, printer.columns));
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    bytes.set(p, offset);
    offset += p.length;
  }

  if (printer.source === 'network') {
    await sendRawNetwork(printer.host, printer.port, bytes);
    return;
  }
  if (printer.source === 'bluetooth') {
    const device = await findBleDevice(printer.deviceId);
    if (!device) {
      throw new Error(
        `${printer.name} is not connected in this browser. Open Company Settings → Connect device and click "Find Bluetooth printer" again.`
      );
    }
    await bleWrite(device, bytes);
    return;
  }
  const port = await findSerialPort(printer);
  if (!port) {
    throw new Error(`${printer.name} was not found. Check it is switched on, then add it again in Company Settings → Connect device.`);
  }
  await serialWrite(port, bytes);
}

export function describeSerialPort(port: any, index: number): { label: string; kind: 'bluetooth' | 'usb' | 'serial' } {
  const info = typeof port?.getInfo === 'function' ? port.getInfo() : {};
  if (info?.bluetoothServiceClassId) {
    return { label: `Bluetooth serial device ${index + 1}`, kind: 'bluetooth' };
  }
  if (info?.usbVendorId) {
    const vid = Number(info.usbVendorId).toString(16).padStart(4, '0').toUpperCase();
    const pid = Number(info.usbProductId ?? 0).toString(16).padStart(4, '0').toUpperCase();
    return { label: `USB serial device ${index + 1} (VID ${vid} / PID ${pid})`, kind: 'usb' };
  }
  return { label: `Serial port ${index + 1}`, kind: 'serial' };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
