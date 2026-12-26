export type RejectionReason =
  | 'NoValidCodes'
  | 'MissingContext'
  | 'RepeatedCodeWithinRow'
  | 'CodeQuantityMismatch'
  | 'InvalidQuantity'
  | 'ConflictingNamesForCode';

export type RejectionReasonFilter = 'all' | RejectionReason;

export type RejectedRowSortBy = 'rowNumber' | 'subaccount' | 'name' | 'mvo' | 'quantity';
export type RejectedRowSortDirection = 'asc' | 'desc';

export interface RejectionIssueDto {
  id: string;
  reason: RejectionReason;
  code: string | null;
  relatedRowNumbers: number[];
}

export interface RejectedRowDto {
  id: string;
  rowNumber: number;
  rawText: string;
  quantity: number | null;
  unit: string | null;
  mvo: string | null;
  subaccount: string | null;
  parsedName: string | null;
  parsedCodeCount: number;
  issues: RejectionIssueDto[];
}

export interface RejectedRowListResponse {
  items: RejectedRowDto[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalRejectedCount: number;
  totalReasonCounts: Record<string, number>;
  matchingWithoutReasonCount: number;
  reasonCounts: Record<string, number>;
}

export interface RejectedRowMvoSummaryDto {
  mvo: string;
  rejectedRowCount: number;
}

export interface RejectedRowSubaccountSummaryDto {
  subaccount: string;
  rejectedRowCount: number;
}

export interface ConflictingCodeGroupDto {
  code: string;
  distinctNameCount: number;
  distinctNames: string[];
  rows: RejectedRowDto[];
  matchedRowIds: string[];
}

export interface ConflictingCodeGroupListResponse {
  groups: ConflictingCodeGroupDto[];
  page: number;
  pageSize: number;
  totalGroupCount: number;
  totalConflictingRowCount: number;
  totalRejectedCount: number;
  totalReasonCounts: Record<string, number>;
  matchingWithoutReasonCount: number;
  reasonCounts: Record<string, number>;
}

export const REJECTION_REASON_LABELS: Record<RejectionReason, string> = {
  NoValidCodes: 'Немає кодів',
  MissingContext: 'Відсутній контекст',
  RepeatedCodeWithinRow: 'Повтор коду в рядку',
  CodeQuantityMismatch: 'Невідповідність кількості',
  InvalidQuantity: 'Некоректна кількість',
  ConflictingNamesForCode: 'Конфлікт назв коду',
};

export const REJECTION_REASON_ORDER: readonly RejectionReason[] = [
  'NoValidCodes',
  'MissingContext',
  'RepeatedCodeWithinRow',
  'CodeQuantityMismatch',
  'InvalidQuantity',
  'ConflictingNamesForCode',
];
