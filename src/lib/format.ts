import type { Timestamp } from 'firebase/firestore';
import { TRANSACTION_TYPE_LABELS, type TransactionLedger } from '../types/auction';

export interface SampleImageOption {
  label: string;
  url: string;
}

export const SAMPLE_GALLERY: SampleImageOption[] = [
  {
    label: 'Câmera Vintage 35mm',
    url: '/src/assets/images/auction_camera_vintage_1798714024833.jpg',
  },
  {
    label: 'Fone Studio Wireless',
    url: '/src/assets/images/auction_headphones_studio_1798714025430.jpg',
  },
  {
    label: 'Kit Café Pour-Over',
    url: '/src/assets/images/auction_coffee_set_1798714025479.jpg',
  },
  {
    label: 'Tabuleiro Xadrez Nogueira',
    url: '/src/assets/images/auction_chess_set_1798714026317.jpg',
  },
];

export function resolveAssetUrl(url: string): string {
  if (url.startsWith('/src/assets/')) {
    const base = import.meta.env.BASE_URL || '/';
    return `${base.replace(/\/$/, '')}${url}`;
  }
  return url;
}

export function normalizePersonName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export async function computeAccountLookupId(
  displayName: string,
  birthDate: string
): Promise<string> {
  const normalized = `${normalizePersonName(displayName)}|${birthDate.trim()}`;
  const data = new TextEncoder().encode(`lanceamigo-v1:${normalized}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function computeLoginAliasId(displayName: string): Promise<string> {
  const normalized = normalizePersonName(displayName);
  const data = new TextEncoder().encode(`lanceamigo-alias-v1:${normalized}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatCoins(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return new Intl.NumberFormat('pt-BR').format(safe);
}

export function formatBirthDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function formatTimestamp(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Agora';
  try {
    const date = ts.toDate();
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '—';
  }
}

export function generateMatricula(seq: number): string {
  const year = new Date().getFullYear();
  const padded = String(seq).padStart(4, '0');
  // Deterministic check digit (mod 10 weighted sum) matching ^LA-[0-9]{4}-[0-9]{4,6}-[0-9]$
  const digits = `${year}${padded}`;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    sum += Number(digits[i]) * (i + 3);
  }
  const checkDigit = sum % 10;
  return `LA-${year}-${padded}-${checkDigit}`;
}

export function createSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function isValidImageUrlInput(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed === '') return true;
  if (trimmed.length > 600) return false;
  return (
    /^https:\/\/.+/.test(trimmed) ||
    /^http:\/\/.+/.test(trimmed) ||
    /^\/src\/assets\/images\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(trimmed)
  );
}

export function sanitizeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const escaped = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${escaped.replace(/"/g, '""')}"`;
}

export function exportTransactionsToCsv(rows: TransactionLedger[]): void {
  const header = [
    'ID',
    'Data',
    'Tipo',
    'Usuario',
    'Matricula',
    'Valor',
    'Saldo Antes',
    'Saldo Depois',
    'Item',
    'Motivo',
    'Responsavel',
    'Chave Idempotencia',
  ];

  const lines = rows.map((tx) =>
    [
      tx.id,
      formatTimestamp(tx.createdAt),
      TRANSACTION_TYPE_LABELS[tx.type],
      tx.targetName,
      tx.targetMatricula,
      tx.amount,
      tx.balanceBefore,
      tx.balanceAfter,
      tx.itemTitle || '—',
      tx.reason,
      tx.actorName,
      tx.idempotencyKey,
    ]
      .map(sanitizeCsvCell)
      .join(';')
  );

  const csvContent = `\uFEFF${header.map(sanitizeCsvCell).join(';')}\n${lines.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `lanceamigo_transacoes_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function compressImageToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  const bitmapUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Arquivo de imagem corrompido ou incompatível.'));
    el.src = bitmapUrl;
  });

  const maxDim = 800;
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Falha ao processar a imagem no navegador.');
  ctx.fillStyle = '#f6f6f3';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.78;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > 350000 && quality > 0.35) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  if (dataUrl.length > 395000) {
    throw new Error('A imagem é muito grande mesmo após compressão. Tente outra foto.');
  }

  return dataUrl;
}
