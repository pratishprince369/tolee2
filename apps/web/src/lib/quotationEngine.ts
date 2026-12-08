import { jsPDF } from 'jspdf';
import { numberToWords } from '@/lib/gstBillingEngine';

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export const DEFAULT_QUOTATION_TERMS =
  'No Warranty on Burn / Physical Damage.\nWarranty as per MFG\'s Terms & Condition.\nGoods once sold will not be taken back.';

export interface QuotationLineInput {
  name: string;
  description?: string | null;
  quantity: number;
  unit?: string;
  rate: number;
}

export function calculateQuotation(items: QuotationLineInput[]) {
  const normalized = items
    .filter((i) => String(i.name || '').trim())
    .map((i, idx) => {
      const qty = Math.max(0, Number(i.quantity) || 0);
      const rate = Math.max(0, Number(i.rate) || 0);
      const amount = r2(qty * rate);
      return {
        sortOrder: idx,
        name: String(i.name).trim(),
        description: i.description ? String(i.description).trim() : null,
        quantity: r2(qty),
        unit: String(i.unit || 'Pcs').trim() || 'Pcs',
        rate: r2(rate),
        amount,
      };
    });

  const subtotal = r2(normalized.reduce((sum, i) => sum + i.amount, 0));
  const grandTotal = subtotal;
  const amountInWords = numberToWords(grandTotal);

  return {
    items: normalized,
    subtotal,
    grandTotal,
    amountInWords,
  };
}

export function deriveQuotationPrefix(brandName: string, customPrefix?: string | null): string {
  const cleanCustom = String(customPrefix || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (cleanCustom) return cleanCustom;

  const words = String(brandName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || 'Q'}${words[1][0] || 'T'}`.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'QT';
  }
  return (String(brandName || 'QT').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2) || 'QT');
}

export function buildNextQuotationNumber(prefix: string, existingNumbers: string[]): string {
  let maxSeq = 0;
  for (const num of existingNumbers) {
    const m = String(num || '').match(/(\d+)\s*$/);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > maxSeq) maxSeq = val;
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(3, '0');
  return `${prefix}/${nextSeq}`;
}

function fmtINR(n: number): string {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDateDDMMYYYY(d: Date | string): string {
  const dt = new Date(d);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

async function loadImageAsDataUrl(urlOrPath?: string | null): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  const raw = String(urlOrPath || '').trim();
  if (!raw || typeof window !== 'undefined') return null;
  try {
    if (raw.startsWith('/')) {
      const nodeRequire = eval('require') as NodeRequire;
      const fs = nodeRequire('fs') as typeof import('fs');
      const path = nodeRequire('path') as typeof import('path');
      const rel = raw.replace(/^\/+/, '');
      for (const base of [process.cwd(), path.join(process.cwd(), 'apps', 'web')]) {
        const full = path.join(base, 'public', rel);
        if (fs.existsSync(full)) {
          const buf = fs.readFileSync(full);
          const format = /\.png$/i.test(raw) ? 'PNG' : 'JPEG';
          return { dataUrl: `data:image/${format === 'PNG' ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`, format };
        }
      }
      return null;
    }
    if (/^https?:\/\//i.test(raw)) {
      const res = await fetch(raw, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      const buf = Buffer.from(await res.arrayBuffer());
      const format = ct.includes('png') || /\.png(\?|$)/i.test(raw) ? 'PNG' : 'JPEG';
      return { dataUrl: `data:image/${format === 'PNG' ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`, format };
    }
  } catch {
    return null;
  }
  return null;
}

export async function generateQuotationPdfBase64(q: {
  quotationNumber: string;
  quotationDate: Date | string;
  sellerName: string;
  sellerAddress?: string | null;
  sellerPhone?: string | null;
  sellerEmail?: string | null;
  sellerWebsite?: string | null;
  sellerGstin?: string | null;
  sellerLogoUrl?: string | null;
  billToName: string;
  billToAddress?: string | null;
  billToPhone: string;
  shipToName?: string | null;
  shipToPhone?: string | null;
  subtotal: number;
  grandTotal: number;
  amountInWords: string;
  pleaseNote?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  bankIfsc?: string | null;
  proprietorName?: string | null;
  items: Array<{
    name: string;
    description?: string | null;
    quantity: number;
    unit?: string | null;
    rate: number;
    amount: number;
  }>;
}): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  const M = 14;
  const BLUE: [number, number, number] = [59, 125, 221];
  const DARK: [number, number, number] = [20, 24, 31];
  const MUTED: [number, number, number] = [90, 98, 110];

  // 1. HEADER: Logo (left) + Business Info (right of logo)
  let y = 14;
  const logoImg = await loadImageAsDataUrl(q.sellerLogoUrl);
  const textX = logoImg ? M + 36 : M;
  if (logoImg) {
    try {
      doc.addImage(logoImg.dataUrl, logoImg.format, M, y, 30, 30);
    } catch {
      // skip broken logo cleanly
    }
  }

  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(q.sellerName || '', textX, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  let hy = y + 10;
  const headerLines = [
    q.sellerAddress || '',
    q.sellerPhone || '',
    q.sellerEmail || '',
    q.sellerWebsite || '',
    q.sellerGstin ? `GSTIN : ${q.sellerGstin}` : '',
  ].filter(Boolean);

  for (const line of headerLines) {
    const wrapped = doc.splitTextToSize(line, W - textX - M);
    doc.text(wrapped, textX, hy);
    hy += wrapped.length * 4.2;
  }

  y = Math.max(y + 34, hy + 4);
  doc.setDrawColor(215, 220, 228);
  doc.line(M, y, W - M, y);

  // 2. TITLE: QUOTATION
  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...DARK);
  doc.text('QUOTATION', W / 2, y, { align: 'center' });
  y += 8;

  // 3. BILL TO / SHIP TO / QUOTATION NO + DATE
  const col1X = M;
  const col2X = M + 66;
  const col3X = W - M;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text('Bill To', col1X, y);
  doc.text('Ship To', col2X, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...BLUE);
  doc.text(q.quotationNumber, col3X, y + 2, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(fmtDateDDMMYYYY(q.quotationDate), col3X, y + 7.5, { align: 'right' });

  let by = y + 5;
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const billNameLines = doc.splitTextToSize(q.billToName || '', 60);
  doc.text(billNameLines, col1X, by);
  by += billNameLines.length * 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  if (q.billToAddress) {
    const addrLines = doc.splitTextToSize(q.billToAddress, 60);
    doc.text(addrLines, col1X, by);
    by += addrLines.length * 4;
  }
  doc.text(q.billToPhone || '', col1X, by);
  by += 4.5;

  let sy = y + 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const shipName = q.shipToName || q.billToName;
  const shipNameLines = doc.splitTextToSize(shipName || '', 60);
  doc.text(shipNameLines, col2X, sy);
  sy += shipNameLines.length * 4.2;
  doc.setFontSize(8.5);
  doc.text(q.shipToPhone || q.billToPhone || '', col2X, sy + 1);
  sy += 5.5;

  y = Math.max(by, sy, y + 14) + 5;

  // 4. ITEMS TABLE
  const tableW = W - M * 2;
  const cSr = M;
  const cProd = M + 16;
  const cQty = M + 106;
  const cRate = M + 142;
  const cAmt = W - M - 2;

  doc.setFillColor(...BLUE);
  doc.rect(M, y, tableW, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Sr No.', cSr + 4, y + 5.3);
  doc.text('Product', cProd, y + 5.3);
  doc.text('Quantity', cQty, y + 5.3, { align: 'right' });
  doc.text('Rate', cRate, y + 5.3, { align: 'right' });
  doc.text('Amount', cAmt, y + 5.3, { align: 'right' });
  y += 8;

  doc.setTextColor(...DARK);
  for (let i = 0; i < q.items.length; i++) {
    const it = q.items[i];
    const nameLines = doc.splitTextToSize(it.name || '', 74);
    const descLines = it.description ? doc.splitTextToSize(it.description, 74) : [];
    const rowH = Math.max(11, 5 + nameLines.length * 4 + descLines.length * 3.6 + 3);

    if (y + rowH > 245) {
      doc.addPage();
      y = 16;
    }

    doc.setDrawColor(225, 230, 236);
    doc.rect(M, y, tableW, rowH);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(String(i + 1), cSr + 6, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.text(nameLines, cProd, y + 5.5);
    if (descLines.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(descLines, cProd, y + 5.5 + nameLines.length * 4);
      doc.setTextColor(...DARK);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(Number(it.quantity).toFixed(2), cQty, y + 5.5, { align: 'right' });
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(it.unit || 'Pcs', cQty, y + 9.5, { align: 'right' });
    doc.setTextColor(...DARK);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(fmtINR(it.rate), cRate, y + 5.5, { align: 'right' });
    doc.text(fmtINR(it.amount), cAmt, y + 5.5, { align: 'right' });

    y += rowH;
  }

  y += 6;

  // 5. PLEASE NOTE (left) + SUBTOTAL / GRAND TOTAL (right)
  const noteLines = String(q.pleaseNote || DEFAULT_QUOTATION_TERMS)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Please Note', M, y);

  let ny = y + 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  for (let idx = 0; idx < noteLines.length; idx++) {
    const prefix = idx === 0 ? '•  ' : '   ';
    const wrapped = doc.splitTextToSize(`${prefix}${noteLines[idx]}`, 96);
    doc.text(wrapped, M, ny);
    ny += wrapped.length * 4;
  }

  const sumX = M + 104;
  const sumW = tableW - 104;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Subtotal', sumX + 2, y);
  doc.setFont('helvetica', 'normal');
  doc.text(fmtINR(q.subtotal), W - M - 2, y, { align: 'right' });

  doc.setFillColor(...BLUE);
  doc.rect(sumX, y + 3, sumW, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Grand Total', sumX + 3, y + 8.3);
  doc.text(fmtINR(q.grandTotal), W - M - 3, y + 8.3, { align: 'right' });

  y = Math.max(ny + 4, y + 18);

  // 6. AMOUNT IN WORDS
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const wordsPrefix = 'Amount In Words : ';
  doc.text(wordsPrefix, M, y);
  const prefixW = doc.getTextWidth(wordsPrefix);
  doc.setFont('helvetica', 'bold');
  doc.text(doc.splitTextToSize(q.amountInWords, tableW - prefixW), M + prefixW, y);
  y += 14;

  // 7. SIGN-OFF: Proprietor Name + Proprietor
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  if (q.proprietorName) {
    doc.text(q.proprietorName, W - M, y, { align: 'right' });
  }
  doc.setFont('helvetica', 'bold');
  doc.text('Proprietor', W - M, y + 4.5, { align: 'right' });
  y += 10;

  // 8. PAYABLE TO + BANKING DETAILS BOX
  const boxH = 24;
  doc.setDrawColor(215, 220, 228);
  doc.rect(M, y, tableW, boxH);
  doc.line(M + tableW / 2, y, M + tableW / 2, y + boxH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Payable To', M + 3, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(q.sellerName || '', M + 3, y + 11);

  const bx = M + tableW / 2 + 3;
  doc.setFont('helvetica', 'bold');
  doc.text('Banking Details', bx, y + 6);
  doc.setFont('helvetica', 'normal');
  let byBank = y + 11;
  if (q.bankName) {
    doc.text(q.bankName, bx, byBank);
    byBank += 4.3;
  }
  if (q.bankAccount) {
    doc.text(`Account No. ${q.bankAccount}`, bx, byBank);
    byBank += 4.3;
  }
  if (q.bankIfsc) {
    doc.text(`IFSC : ${q.bankIfsc}`, bx, byBank);
  }

  return doc.output('datauristring').split(',')[1] || '';
}
