/**
 * Tolee GST Billing Engine
 * Ported from Free-GST-Billing-Software (MIT License)
 * Source: https://github.com/IamRamgarhia/Free-GST-Billing-Software
 */

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
] as const;

const GST_STATE_CODES: Record<string, string> = {
  'jammu and kashmir': '01', 'jammu & kashmir': '01',
  'himachal pradesh': '02',
  'punjab': '03',
  'chandigarh': '04',
  'uttarakhand': '05',
  'haryana': '06',
  'delhi': '07', 'new delhi': '07', 'nct of delhi': '07',
  'rajasthan': '08',
  'uttar pradesh': '09',
  'bihar': '10',
  'sikkim': '11',
  'arunachal pradesh': '12',
  'nagaland': '13',
  'manipur': '14',
  'mizoram': '15',
  'tripura': '16',
  'meghalaya': '17',
  'assam': '18',
  'west bengal': '19',
  'jharkhand': '20',
  'odisha': '21', 'orissa': '21',
  'chhattisgarh': '22',
  'madhya pradesh': '23',
  'gujarat': '24',
  'daman and diu': '26', 'dadra and nagar haveli': '26', 'dadra and nagar haveli and daman and diu': '26',
  'maharashtra': '27',
  'andhra pradesh': '37',
  'karnataka': '29',
  'goa': '30',
  'lakshadweep': '31',
  'kerala': '32',
  'tamil nadu': '33',
  'puducherry': '34', 'pondicherry': '34',
  'andaman and nicobar islands': '35',
  'telangana': '36',
  'ladakh': '38',
};

const LEGACY_STATE_CODE_MAP: Record<string, string> = { '28': '37', '25': '26' };
const UTS_WITHOUT_LEGISLATURE = new Set(['04', '26', '31', '35', '38']);
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function cleanGstin(value: string | null | undefined): string {
  const raw = String(value ?? '');
  const tight = raw.toUpperCase().replace(/[^0-9A-Z]/g, '');
  return tight.length === 15 ? tight : raw.trim().toUpperCase();
}

export function gstinFormatOk(gstin: string | null | undefined): boolean {
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d][A-Z][A-Z\d]$/.test(cleanGstin(gstin));
}

export function gstinChecksumOk(value: string | null | undefined): boolean {
  const gstin = cleanGstin(value);
  if (!gstinFormatOk(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const product = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

export function getStateCode(stateOrGstin: string | null | undefined): string {
  if (!stateOrGstin) return '';
  const s = stateOrGstin.trim();
  if (/^\d{2}[A-Z0-9]{13}$/i.test(s)) {
    const prefix = s.substring(0, 2);
    return LEGACY_STATE_CODE_MAP[prefix] || prefix;
  }
  const code = GST_STATE_CODES[s.toLowerCase()] || '';
  return LEGACY_STATE_CODE_MAP[code] || code;
}

export function stateNameForCode(code: string | null | undefined): string {
  const normalized = String(code || '').trim().padStart(2, '0');
  const match = INDIAN_STATES.find((name) => GST_STATE_CODES[name.toLowerCase()] === normalized);
  return match || '';
}

export function isUnionTerritoryWithoutLegislature(stateCode: string | null | undefined): boolean {
  if (!stateCode) return false;
  return UTS_WITHOUT_LEGISLATURE.has(String(stateCode).padStart(2, '0'));
}

export function cleanHsn(value: string | null | undefined): string {
  const raw = String(value ?? '').trim();
  return /^[\d\s.]+$/.test(raw) ? raw.replace(/[\s.]/g, '') : raw;
}

export function numberToWords(num: number): string {
  if (!num || Math.abs(num) < 0.005) return 'Zero Rupees Only';

  const a = [
    '', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ',
    'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen ',
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertToWords = (n: number): string => {
    if (n < 20) return a[n];
    return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
  };

  const getIndianFormatString = (n: number): string => {
    let res = '';
    const crore = Math.floor(n / 10000000);
    n -= crore * 10000000;
    const lakh = Math.floor(n / 100000);
    n -= lakh * 100000;
    const thousand = Math.floor(n / 1000);
    n -= thousand * 1000;
    const hundred = Math.floor(n / 100);
    n -= hundred * 100;

    if (crore > 99) res += getIndianFormatString(crore) + ' Crore ';
    else if (crore > 0) res += convertToWords(crore) + ' Crore ';
    if (lakh > 0) res += convertToWords(lakh) + ' Lakh ';
    if (thousand > 0) res += convertToWords(thousand) + ' Thousand ';
    if (hundred > 0) res += convertToWords(hundred) + ' Hundred ';
    if (n > 0) res += (res !== '' ? 'and ' : '') + convertToWords(n);
    return res.trim();
  };

  const roundedNum = Math.round(Math.abs(num) * 100) / 100;
  const rupees = Math.floor(roundedNum);
  const paise = Math.round((roundedNum - rupees) * 100);

  let result = (rupees > 0 ? getIndianFormatString(rupees) + ' Rupees' : '');
  if (paise > 0) {
    result += (result ? ' and ' : '') + getIndianFormatString(paise) + ' Paise';
  }
  return ((result || 'Zero Rupees') + ' Only').replace(/\s+/g, ' ');
}

export interface GstLineInput {
  productId?: string | null;
  name: string;
  hsnSac?: string;
  quantity: number;
  unit?: string;
  rate: number;
  discount?: number;
  taxPercent: number;
}

export interface ComputedGstLine extends GstLineInput {
  hsnSac: string;
  unit: string;
  discount: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  utgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface GstCalculationResult {
  sellerStateCode: string;
  customerStateCode: string;
  isInterstate: boolean;
  isIntraUT: boolean;
  items: ComputedGstLine[];
  subtotal: number;
  totalDiscount: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  utgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  roundOff: number;
  grandTotal: number;
  amountInWords: string;
}

export function calculateGstInvoice(params: {
  sellerGstin: string;
  sellerState: string;
  customerGstin?: string | null;
  customerState?: string | null;
  items: GstLineInput[];
}): GstCalculationResult {
  const sellerStateCode = getStateCode(params.sellerGstin) || getStateCode(params.sellerState) || '27';
  const customerStateCode =
    getStateCode(params.customerGstin || '') ||
    getStateCode(params.customerState || '') ||
    sellerStateCode;

  const isInterstate = sellerStateCode !== customerStateCode;
  const isIntraUT = !isInterstate && isUnionTerritoryWithoutLegislature(sellerStateCode);

  let oddRows = 0;
  let subtotal = 0;
  let totalDiscount = 0;
  let taxableAmount = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let utgstTotal = 0;
  let igstTotal = 0;

  const computedItems: ComputedGstLine[] = (params.items || []).map((raw) => {
    const quantity = Math.max(0, Number(raw.quantity) || 0);
    const rate = Math.max(0, Number(raw.rate) || 0);
    const gross = r2(quantity * rate);
    const discount = Math.min(gross, Math.max(0, Number(raw.discount) || 0));
    const taxableValue = r2(Math.max(0, gross - discount));
    const taxPercent = Math.max(0, Number(raw.taxPercent) || 0);

    const rawTaxPaise = Math.round((taxableValue * taxPercent / 100) * 100);
    const lineTax = rawTaxPaise / 100;

    let cgstAmount = 0;
    let sgstAmount = 0;
    let utgstAmount = 0;
    let igstAmount = 0;

    if (isInterstate) {
      igstAmount = lineTax;
    } else {
      const odd = rawTaxPaise % 2 !== 0;
      const cgstPaise = Math.floor(rawTaxPaise / 2) + (odd && oddRows++ % 2 === 0 ? 1 : 0);
      const restPaise = rawTaxPaise - cgstPaise;
      cgstAmount = cgstPaise / 100;
      if (isIntraUT) utgstAmount = restPaise / 100;
      else sgstAmount = restPaise / 100;
    }

    const lineTotal = r2(taxableValue + cgstAmount + sgstAmount + utgstAmount + igstAmount);

    subtotal = r2(subtotal + gross);
    totalDiscount = r2(totalDiscount + discount);
    taxableAmount = r2(taxableAmount + taxableValue);
    cgstTotal = r2(cgstTotal + cgstAmount);
    sgstTotal = r2(sgstTotal + sgstAmount);
    utgstTotal = r2(utgstTotal + utgstAmount);
    igstTotal = r2(igstTotal + igstAmount);

    return {
      productId: raw.productId || null,
      name: String(raw.name || '').trim(),
      hsnSac: cleanHsn(raw.hsnSac),
      quantity,
      unit: (raw.unit || 'PCS').trim() || 'PCS',
      rate,
      discount,
      taxPercent,
      taxableValue,
      cgstAmount,
      sgstAmount,
      utgstAmount,
      igstAmount,
      lineTotal,
    };
  });

  const taxTotal = r2(cgstTotal + sgstTotal + utgstTotal + igstTotal);
  const rawTotal = r2(taxableAmount + taxTotal);
  const grandTotal = Math.round(rawTotal);
  const roundOff = r2(grandTotal - rawTotal);

  return {
    sellerStateCode,
    customerStateCode,
    isInterstate,
    isIntraUT,
    items: computedItems,
    subtotal,
    totalDiscount,
    taxableAmount,
    cgstTotal,
    sgstTotal,
    utgstTotal,
    igstTotal,
    taxTotal,
    roundOff,
    grandTotal,
    amountInWords: numberToWords(grandTotal),
  };
}

export function buildNextInvoiceNumber(existingNumbers: string[], date = new Date()): string {
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  const fyStart = month >= 4 ? year : year - 1;
  const fyLabel = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
  const prefix = `INV/${fyLabel}/`;
  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (num.startsWith(prefix)) {
      const seq = Number(num.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

function formatDateGST(d: Date | string): string {
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function stripEmpty(value: any): any {
  if (Array.isArray(value)) {
    const list = value.map(stripEmpty).filter((v) => v !== undefined);
    return list.length ? list : undefined;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      const s = stripEmpty(v);
      if (s !== undefined) out[k] = s;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value === '' || value === null || value === undefined ? undefined : value;
}

export function buildGstr1Json(params: {
  gstin: string;
  fp: string; // MMYYYY
  invoices: Array<{
    invoiceNumber: string;
    invoiceDate: Date | string;
    isB2B: boolean;
    isInterstate: boolean;
    customerGstin?: string | null;
    customerStateCode: string;
    taxableAmount: number;
    cgstTotal: number;
    sgstTotal: number;
    utgstTotal: number;
    igstTotal: number;
    roundOff: number;
    grandTotal: number;
    items: Array<{
      name: string;
      hsnSac: string;
      quantity: number;
      unit: string;
      taxPercent: number;
      taxableValue: number;
      cgstAmount: number;
      sgstAmount: number;
      utgstAmount: number;
      igstAmount: number;
    }>;
  }>;
}) {
  const b2bMap: Record<string, { ctin: string; inv: any[] }> = {};
  const b2clMap: Record<string, { pos: string; inv: any[] }> = {};
  const b2csMap: Record<string, any> = {};
  const nilMap: Record<string, { sply_ty: string; nil_amt: number; expt_amt: number; ngsup_amt: number }> = {};
  const hsnB2bMap: Record<string, any> = {};
  const hsnB2cMap: Record<string, any> = {};

  for (const inv of params.invoices) {
    const taxableItems = inv.items.filter((i) => Number(i.taxPercent) > 0);
    const nilItems = inv.items.filter((i) => Number(i.taxPercent) === 0);

    for (const ni of nilItems) {
      const ty = `${inv.isInterstate ? 'INTR' : 'INTRA'}${inv.isB2B && inv.customerGstin ? 'B2B' : 'B2C'}`;
      if (!nilMap[ty]) nilMap[ty] = { sply_ty: ty, nil_amt: 0, expt_amt: 0, ngsup_amt: 0 };
      nilMap[ty].nil_amt = r2(nilMap[ty].nil_amt + ni.taxableValue);
    }

    const pos = String(inv.customerStateCode || '27').padStart(2, '0');
    const docVal = r2(inv.grandTotal - inv.roundOff);

    if (inv.isB2B && inv.customerGstin) {
      const ctin = cleanGstin(inv.customerGstin);
      const rateMap: Record<number, { txval: number; iamt: number; camt: number; samt: number }> = {};
      for (const it of taxableItems) {
        const rt = Number(it.taxPercent) || 0;
        if (!rateMap[rt]) rateMap[rt] = { txval: 0, iamt: 0, camt: 0, samt: 0 };
        rateMap[rt].txval = r2(rateMap[rt].txval + it.taxableValue);
        rateMap[rt].iamt = r2(rateMap[rt].iamt + it.igstAmount);
        rateMap[rt].camt = r2(rateMap[rt].camt + it.cgstAmount);
        rateMap[rt].samt = r2(rateMap[rt].samt + it.sgstAmount + it.utgstAmount);
      }
      if (Object.keys(rateMap).length > 0) {
        if (!b2bMap[ctin]) b2bMap[ctin] = { ctin, inv: [] };
        b2bMap[ctin].inv.push({
          inum: inv.invoiceNumber,
          idt: formatDateGST(inv.invoiceDate),
          val: docVal,
          pos,
          rchrg: 'N',
          inv_typ: 'R',
          itms: Object.entries(rateMap).map(([rt, d], idx) => ({
            num: idx + 1,
            itm_det: { rt: Number(rt), txval: d.txval, iamt: d.iamt, camt: d.camt, samt: d.samt, csamt: 0 },
          })),
        });
      }
    } else if (inv.isInterstate && inv.grandTotal > 100000) {
      const rateMap: Record<number, { txval: number; iamt: number }> = {};
      for (const it of taxableItems) {
        const rt = Number(it.taxPercent) || 0;
        if (!rateMap[rt]) rateMap[rt] = { txval: 0, iamt: 0 };
        rateMap[rt].txval = r2(rateMap[rt].txval + it.taxableValue);
        rateMap[rt].iamt = r2(rateMap[rt].iamt + it.igstAmount);
      }
      if (Object.keys(rateMap).length > 0) {
        if (!b2clMap[pos]) b2clMap[pos] = { pos, inv: [] };
        b2clMap[pos].inv.push({
          inum: inv.invoiceNumber,
          idt: formatDateGST(inv.invoiceDate),
          val: docVal,
          itms: Object.entries(rateMap).map(([rt, d], idx) => ({
            num: idx + 1,
            itm_det: { rt: Number(rt), txval: d.txval, iamt: d.iamt, csamt: 0 },
          })),
        });
      }
    } else {
      const splyTy = inv.isInterstate ? 'INTER' : 'INTRA';
      for (const it of taxableItems) {
        const rt = Number(it.taxPercent) || 0;
        const key = `${splyTy}_${pos}_${rt}`;
        if (!b2csMap[key]) {
          b2csMap[key] = { sply_ty: splyTy, pos, typ: 'OE', rt, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        }
        b2csMap[key].txval = r2(b2csMap[key].txval + it.taxableValue);
        b2csMap[key].iamt = r2(b2csMap[key].iamt + it.igstAmount);
        b2csMap[key].camt = r2(b2csMap[key].camt + it.cgstAmount);
        b2csMap[key].samt = r2(b2csMap[key].samt + it.sgstAmount + it.utgstAmount);
      }
    }

    // Table 12 HSN Summary (split B2B vs B2C)
    const targetHsnMap = inv.isB2B && inv.customerGstin ? hsnB2bMap : hsnB2cMap;
    for (const it of inv.items) {
      const hsn = cleanHsn(it.hsnSac) || '0000';
      const uqc = (it.unit || 'PCS').toUpperCase();
      const rt = Number(it.taxPercent) || 0;
      const key = `${hsn}_${uqc}_${rt}`;
      if (!targetHsnMap[key]) {
        targetHsnMap[key] = {
          hsn_sc: hsn,
          desc: String(it.name || '').trim().slice(0, 30),
          uqc,
          qty: 0,
          rt,
          txval: 0,
          iamt: 0,
          camt: 0,
          samt: 0,
          csamt: 0,
        };
      }
      targetHsnMap[key].qty = r2(targetHsnMap[key].qty + it.quantity);
      targetHsnMap[key].txval = r2(targetHsnMap[key].txval + it.taxableValue);
      targetHsnMap[key].iamt = r2(targetHsnMap[key].iamt + it.igstAmount);
      targetHsnMap[key].camt = r2(targetHsnMap[key].camt + it.cgstAmount);
      targetHsnMap[key].samt = r2(targetHsnMap[key].samt + it.sgstAmount + it.utgstAmount);
    }
  }

  const sortedNums = params.invoices.map((i) => i.invoiceNumber).sort();
  const docIssue = sortedNums.length
    ? {
        doc_det: [
          {
            doc_num: 1,
            docs: [
              {
                num: 1,
                from: sortedNums[0],
                to: sortedNums[sortedNums.length - 1],
                totnum: sortedNums.length,
                cancel: 0,
                net_issue: sortedNums.length,
              },
            ],
          },
        ],
      }
    : undefined;

  const hsnB2b = Object.values(hsnB2bMap).map((r, i) => ({ num: i + 1, ...r }));
  const hsnB2c = Object.values(hsnB2cMap).map((r, i) => ({ num: i + 1, ...r }));

  return stripEmpty({
    gstin: cleanGstin(params.gstin),
    fp: params.fp,
    version: 'GST3.0.4',
    hash: 'hash',
    b2b: Object.values(b2bMap),
    b2cl: Object.values(b2clMap),
    b2cs: Object.values(b2csMap),
    nil: Object.keys(nilMap).length ? { inv: Object.values(nilMap) } : undefined,
    hsn: hsnB2b.length || hsnB2c.length ? { hsn_b2b: hsnB2b, hsn_b2c: hsnB2c } : undefined,
    doc_issue: docIssue,
  });
}

export function buildGstr3bSummary(
  invoices: Array<{
    taxableAmount: number;
    cgstTotal: number;
    sgstTotal: number;
    utgstTotal: number;
    igstTotal: number;
    grandTotal: number;
    items: Array<{ taxPercent: number; taxableValue: number }>;
  }>
) {
  let taxableOutward = 0;
  let nilExemptOutward = 0;
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let utgst = 0;
  let grandTotal = 0;

  for (const inv of invoices) {
    grandTotal = r2(grandTotal + inv.grandTotal);
    igst = r2(igst + inv.igstTotal);
    cgst = r2(cgst + inv.cgstTotal);
    sgst = r2(sgst + inv.sgstTotal);
    utgst = r2(utgst + inv.utgstTotal);
    for (const it of inv.items) {
      if (Number(it.taxPercent) === 0) nilExemptOutward = r2(nilExemptOutward + it.taxableValue);
      else taxableOutward = r2(taxableOutward + it.taxableValue);
    }
  }

  return {
    invoiceCount: invoices.length,
    table3_1_a_taxableValue: taxableOutward,
    table3_1_c_nilExemptValue: nilExemptOutward,
    igst,
    cgst,
    sgst: r2(sgst + utgst),
    totalTax: r2(igst + cgst + sgst + utgst),
    grandTotal,
  };
}

export async function generateGstInvoicePdfBase64(invoice: {
  invoiceNumber: string;
  invoiceDate: Date | string;
  sellerName: string;
  sellerGstin: string;
  sellerState: string;
  sellerStateCode: string;
  sellerAddress?: string | null;
  sellerPhone?: string | null;
  sellerUpiId?: string | null;
  customerName: string;
  customerPhone: string;
  customerGstin?: string | null;
  customerState: string;
  customerStateCode: string;
  placeOfSupply: string;
  isInterstate: boolean;
  isIntraUT: boolean;
  subtotal: number;
  totalDiscount: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  utgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  amountInWords: string;
  terms?: string | null;
  items: Array<{
    name: string;
    hsnSac: string;
    quantity: number;
    unit: string;
    rate: number;
    discount: number;
    taxPercent: number;
    taxableValue: number;
    cgstAmount: number;
    sgstAmount: number;
    utgstAmount: number;
    igstAmount: number;
    lineTotal: number;
  }>;
}): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  let y = 14;

  // Header band
  doc.setFillColor(13, 148, 136);
  doc.rect(12, y, W - 24, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(invoice.sellerName.slice(0, 42), 16, y + 8);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`GSTIN: ${invoice.sellerGstin}  |  State: ${invoice.sellerState} (${invoice.sellerStateCode})`, 16, y + 14);
  if (invoice.sellerAddress || invoice.sellerPhone) {
    doc.text(`${invoice.sellerAddress || ''} ${invoice.sellerPhone ? `| Ph: ${invoice.sellerPhone}` : ''}`.trim().slice(0, 80), 16, y + 19);
  }
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('TAX INVOICE', W - 16, y + 9, { align: 'right' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`No: ${invoice.invoiceNumber}`, W - 16, y + 14.5, { align: 'right' });
  doc.text(`Date: ${formatDateGST(invoice.invoiceDate)}`, W - 16, y + 19.5, { align: 'right' });

  y += 28;
  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.rect(12, y, W - 24, 20);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Bill To:', 15, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${invoice.customerName}  (${invoice.customerPhone})`, 15, y + 10.5);
  doc.text(
    `Place of Supply: ${invoice.placeOfSupply} (${invoice.customerStateCode})${invoice.customerGstin ? `  |  GSTIN: ${invoice.customerGstin}` : '  |  Unregistered (B2C)'}`,
    15,
    y + 16
  );

  y += 26;

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.rect(12, y, W - 24, 8, 'FD');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('#', 14, y + 5.3);
  doc.text('Item / Description', 20, y + 5.3);
  doc.text('HSN/SAC', 84, y + 5.3);
  doc.text('Qty', 105, y + 5.3, { align: 'right' });
  doc.text('Rate', 124, y + 5.3, { align: 'right' });
  doc.text('Taxable', 147, y + 5.3, { align: 'right' });
  doc.text('GST%', 161, y + 5.3, { align: 'right' });
  doc.text('Tax', 177, y + 5.3, { align: 'right' });
  doc.text('Total', 196, y + 5.3, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  for (let idx = 0; idx < invoice.items.length; idx++) {
    const it = invoice.items[idx];
    if (y > 240) {
      doc.addPage();
      y = 16;
    }
    const lineTax = r2(it.cgstAmount + it.sgstAmount + it.utgstAmount + it.igstAmount);
    doc.rect(12, y, W - 24, 7.5);
    doc.text(String(idx + 1), 14, y + 5);
    doc.text(it.name.slice(0, 34), 20, y + 5);
    doc.text(it.hsnSac || '-', 84, y + 5);
    doc.text(`${it.quantity} ${it.unit}`, 105, y + 5, { align: 'right' });
    doc.text(it.rate.toFixed(2), 124, y + 5, { align: 'right' });
    doc.text(it.taxableValue.toFixed(2), 147, y + 5, { align: 'right' });
    doc.text(`${it.taxPercent}%`, 161, y + 5, { align: 'right' });
    doc.text(lineTax.toFixed(2), 177, y + 5, { align: 'right' });
    doc.text(it.lineTotal.toFixed(2), 196, y + 5, { align: 'right' });
    y += 7.5;
  }

  y += 5;
  const totalsX = 128;
  doc.setFontSize(8.5);
  const rows: Array<[string, string]> = [
    ['Subtotal', `INR ${invoice.subtotal.toFixed(2)}`],
    ['Discount', `- INR ${invoice.totalDiscount.toFixed(2)}`],
    ['Taxable Value', `INR ${invoice.taxableAmount.toFixed(2)}`],
  ];
  if (invoice.isInterstate) {
    rows.push(['IGST', `INR ${invoice.igstTotal.toFixed(2)}`]);
  } else if (invoice.isIntraUT) {
    rows.push(['CGST', `INR ${invoice.cgstTotal.toFixed(2)}`]);
    rows.push(['UTGST', `INR ${invoice.utgstTotal.toFixed(2)}`]);
  } else {
    rows.push(['CGST', `INR ${invoice.cgstTotal.toFixed(2)}`]);
    rows.push(['SGST', `INR ${invoice.sgstTotal.toFixed(2)}`]);
  }
  if (invoice.roundOff !== 0) {
    rows.push(['Round Off', `INR ${invoice.roundOff.toFixed(2)}`]);
  }

  for (const [label, val] of rows) {
    doc.text(label, totalsX, y);
    doc.text(val, 196, y, { align: 'right' });
    y += 5;
  }

  doc.setFillColor(240, 253, 250);
  doc.rect(totalsX - 2, y - 1, 72, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Grand Total', totalsX, y + 4.5);
  doc.text(`INR ${invoice.grandTotal.toFixed(2)}`, 196, y + 4.5, { align: 'right' });

  // Amount in words & UPI QR on left
  let leftY = y - rows.length * 5;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Amount in Words:', 12, leftY);
  doc.setFont('helvetica', 'normal');
  const wordLines = doc.splitTextToSize(invoice.amountInWords, 105);
  doc.text(wordLines, 12, leftY + 4.5);

  if (invoice.sellerUpiId) {
    try {
      const upiUrl = `upi://pay?pa=${encodeURIComponent(invoice.sellerUpiId)}&pn=${encodeURIComponent(invoice.sellerName)}&am=${invoice.grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoice.invoiceNumber)}`;
      const qrDataUrl = await QRCode.toDataURL(upiUrl, { width: 160, margin: 1 });
      const qrY = Math.max(leftY + 14, y + 12);
      doc.addImage(qrDataUrl, 'PNG', 12, qrY, 26, 26);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.text('Scan to Pay via UPI', 41, qrY + 8);
      doc.setFont('helvetica', 'normal');
      doc.text(`UPI ID: ${invoice.sellerUpiId}`, 41, qrY + 13);
      doc.text(`Amount: INR ${invoice.grandTotal.toFixed(2)}`, 41, qrY + 18);
    } catch {
      // Skip QR if malformed UPI ID
    }
  }

  if (invoice.terms) {
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Terms: ${invoice.terms}`.slice(0, 140), 12, 282);
  }
  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text('Generated on Tolee GST Billing (MIT GST engine ported from Free-GST-Billing-Software)', 12, 288);

  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';
  return base64;
}
