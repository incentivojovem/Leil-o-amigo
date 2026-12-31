import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'user' | 'admin' | 'adm';
export type UserStatus = 'ativo' | 'active' | 'blocked' | 'adm';
export type ItemStatus = 'archived' | 'active' | 'payment_open' | 'paid' | 'cancelled';
export type TransactionType =
  | 'initial_bonus'
  | 'auction_payment'
  | 'debit_payment'
  | 'admin_credit'
  | 'admin_debit'
  | 'treasury_sync';

export type DebitRequestStatus = 'pending' | 'paid' | 'cancelled';

export interface DebitRequest {
  id: string;
  targetUid: string;
  targetName: string;
  targetMatricula: string;
  amount: number;
  title: string;
  reason: string;
  status: DebitRequestStatus;
  createdByUid: string;
  createdByName: string;
  paymentTransactionId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TreasuryWallet {
  balance: number;
  totalReceived: number;
  totalDistributed: number;
  lastTransactionId: string;
  updatedAt: Timestamp | null;
}

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  birthDate: string; // YYYY-MM-DD
  matricula: string; // LA-YYYY-XXXX-D
  registrationSeq: number;
  balance: number;
  role: UserRole;
  status: UserStatus;
  lastTransactionId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  matricula: string;
  registrationSeq: number;
  createdAt: Timestamp | null;
}

export interface AccountLookup {
  lookupId: string;
  uid: string;
  matricula: string;
  displayName: string;
  authMethod: 'direct' | 'password' | 'google';
  createdAt: Timestamp | null;
}

export interface LoginAlias {
  aliasId: string;
  uid: string;
  email: string;
  displayName: string;
  matricula: string;
  authMethod: 'password' | 'google';
  createdAt: Timestamp | null;
}

export interface AuctionItem {
  id: string;
  title: string;
  description: string;
  category: string;
  imageUrl: string;
  hasUploadedImage: boolean;
  startingPrice: number;
  minIncrement: number;
  currentBid: number;
  bidCount: number;
  currentWinnerUid: string;
  currentWinnerName: string;
  currentWinnerMatricula: string;
  status: ItemStatus;
  createdByUid: string;
  paymentReleasedByUid: string;
  paymentTransactionId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface BidRecord {
  bidNumber: number;
  itemId: string;
  bidderUid: string;
  bidderName: string;
  bidderMatricula: string;
  amount: number;
  createdAt: Timestamp | null;
}

export interface TransactionLedger {
  id: string;
  type: TransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  targetUid: string;
  targetName: string;
  targetMatricula: string;
  actorUid: string;
  actorName: string;
  itemId: string;
  itemTitle: string;
  reason: string;
  idempotencyKey: string;
  createdAt: Timestamp | null;
}

export const AUCTION_CATEGORIES = [
  'Colecionáveis',
  'Eletrônicos',
  'Casa & Café',
  'Jogos',
  'Esportes',
  'Outros',
] as const;

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  archived: 'Arquivado',
  active: 'Aberto para lances',
  payment_open: 'Liberado para pagamento',
  paid: 'Pago · Arquivado',
  cancelled: 'Cancelado',
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  initial_bonus: 'Bônus de cadastro',
  auction_payment: 'Pagamento (Carteira ADM)',
  debit_payment: 'Cobrança ADM paga',
  admin_credit: 'Crédito pelo ADM',
  admin_debit: 'Débito pelo ADM',
  treasury_sync: 'Conciliação Carteira ADM',
};

export function isUserAdmin(user: UserAccount | null | undefined): boolean {
  if (!user) return false;
  return (
    user.status === 'adm' ||
    user.role === 'admin' ||
    user.role === 'adm'
  );
}

export function isUserBlocked(user: UserAccount | null | undefined): boolean {
  if (!user) return false;
  return user.status === 'blocked';
}

export function getUserStatusLabel(status: UserStatus): string {
  switch (status) {
    case 'adm':
      return 'ADM';
    case 'blocked':
      return 'Bloqueado';
    case 'ativo':
    case 'active':
    default:
      return 'Ativo';
  }
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'juniorfran777@gmail.com';
export const INITIAL_USER_BONUS = 1000;
