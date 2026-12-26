import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import {
  LucideCheckCircle2,
  LucideChevronDown,
  LucideChevronsUpDown,
  LucideChevronUp,
  LucideFilter,
  LucideRotateCw,
  LucideSearch,
  LucideX,
} from '@lucide/angular';
import {
  ConflictingCodeGroupDto,
  REJECTION_REASON_LABELS,
  REJECTION_REASON_ORDER,
  RejectedRowDto,
  RejectedRowMvoSummaryDto,
  RejectedRowSortBy,
  RejectedRowSortDirection,
  RejectedRowSubaccountSummaryDto,
  RejectionIssueDto,
  RejectionReason,
  RejectionReasonFilter,
} from '../../models/rejected-row.model';
import { RejectedRowsApiService } from '../../services/rejected-rows-api.service';
import { AssetImportService } from '../../services/asset-import.service';
import { FilterSidebar } from '../../components/filter-sidebar/filter-sidebar';
import {
  MultiSelect,
  MultiSelectOption,
} from '../../components/multi-select/multi-select';
import { TablePagination } from '../../components/table-pagination/table-pagination';
import { TableErrorState, TableSkeleton } from '../../components/table-states/table-states';
import { DesktopOnlyGate } from '../../components/desktop-only-gate/desktop-only-gate';

interface ReasonRadioOption {
  value: RejectionReasonFilter;
  label: string;
  count: number;
}

const VALID_PAGE_SIZES: readonly number[] = [25, 50, 100];
const DEFAULT_PAGE_SIZE = 25;
const DEFAULT_SORT_BY: RejectedRowSortBy = 'rowNumber';
const DEFAULT_SORT_DIR: RejectedRowSortDirection = 'asc';
const MAX_FILTER_VALUES = 100;
const MAX_INT32 = 2_147_483_647;
const DEFAULT_NETWORK_ERROR = 'Сервер не відповідає або зникло підключення до інтернету.';
const DEFAULT_LOAD_ERROR = 'Не вдалося завантажити відхилені рядки імпорту.';

const REASON_BY_LOWER = new Map<string, RejectionReasonFilter>([
  ['all', 'all'],
  ...REJECTION_REASON_ORDER.map((r): [string, RejectionReasonFilter] => [r.toLowerCase(), r]),
]);

const SORT_BY_LOWER = new Map<string, RejectedRowSortBy>([
  ['rownumber', 'rowNumber'],
  ['subaccount', 'subaccount'],
  ['name', 'name'],
  ['mvo', 'mvo'],
  ['quantity', 'quantity'],
]);

const SORT_DIR_BY_LOWER = new Map<string, RejectedRowSortDirection>([
  ['asc', 'asc'],
  ['desc', 'desc'],
]);

@Component({
  selector: 'app-rejected-rows-page',
  imports: [
    DecimalPipe,
    DesktopOnlyGate,
    FilterSidebar,
    MultiSelect,
    TablePagination,
    TableSkeleton,
    TableErrorState,
    LucideSearch,
    LucideX,
    LucideRotateCw,
    LucideFilter,
    LucideCheckCircle2,
    LucideChevronUp,
    LucideChevronDown,
    LucideChevronsUpDown,
  ],
  templateUrl: './rejected-rows-page.html',
  host: {
    class: 'flex-1 flex flex-col min-h-0 overflow-hidden bg-white',
    '(document:keydown.escape)': 'onEscape($event)',
    '(window:resize)': 'onWindowResize()',
  },
})
export class RejectedRowsPage {
  private readonly api = inject(RejectedRowsApiService);
  private readonly assetImportService = inject(AssetImportService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly toggleSidebarBtn =
    viewChild<ElementRef<HTMLButtonElement>>('toggleSidebarBtn');
  private readonly searchInputEl =
    viewChild<ElementRef<HTMLInputElement>>('searchInput');

  // Data state
  readonly items = signal<RejectedRowDto[]>([]);
  readonly conflictGroups = signal<ConflictingCodeGroupDto[]>([]);
  readonly conflictViewMode = signal<'grouped' | 'flat'>('grouped');
  readonly loadedViewMode = signal<'grouped' | 'flat'>('flat');
  readonly totalCount = signal(0);
  readonly totalConflictingRowCount = signal(0);
  readonly totalRejectedCount = signal(0);
  readonly matchingWithoutReasonCount = signal(0);
  readonly reasonCounts = signal<Record<string, number>>({});
  readonly hasLoadedOnce = signal(false);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // Query state
  readonly page = signal(1);
  readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  readonly search = signal('');
  readonly searchDraft = linkedSignal(() => this.search());
  readonly reason = signal<RejectionReasonFilter>('all');
  readonly selectedMvos = signal<string[]>([]);
  readonly selectedSubaccounts = signal<string[]>([]);
  readonly sortBy = signal<RejectedRowSortBy>(DEFAULT_SORT_BY);
  readonly sortDir = signal<RejectedRowSortDirection>(DEFAULT_SORT_DIR);

  // Facets & UI state
  readonly mvos = signal<RejectedRowMvoSummaryDto[]>([]);
  readonly mvosLoading = signal(false);
  readonly subaccounts = signal<RejectedRowSubaccountSummaryDto[]>([]);
  readonly subaccountsLoading = signal(false);
  readonly sidebarOpen = signal<boolean>(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );

  private loadSub: Subscription | null = null;
  private mvosSub: Subscription | null = null;
  private subaccountsSub: Subscription | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private initialized = false;
  private wasLgViewport = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;

  readonly isConflictFilterActive = computed(() => this.reason() === 'ConflictingNamesForCode');
  readonly isGroupedConflictView = computed(
    () => this.isConflictFilterActive() && this.conflictViewMode() === 'grouped',
  );
  readonly isRenderedGroupedView = computed(() =>
    this.hasLoadedOnce() ? this.loadedViewMode() === 'grouped' : this.isGroupedConflictView(),
  );
  readonly hasNonReasonBaseFilters = computed(
    () =>
      this.search().trim().length > 0 ||
      this.selectedMvos().length > 0 ||
      this.selectedSubaccounts().length > 0,
  );
  readonly displayedCount = computed(() =>
    this.isRenderedGroupedView() ? this.conflictGroups().length : this.items().length,
  );

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize())));
  readonly rangeStart = computed(() =>
    this.displayedCount() === 0 ? 0 : (this.page() - 1) * this.pageSize() + 1,
  );
  readonly rangeEnd = computed(() =>
    this.displayedCount() === 0
      ? 0
      : Math.min((this.page() - 1) * this.pageSize() + this.displayedCount(), this.totalCount()),
  );

  readonly activeFilterCount = computed(
    () =>
      (this.reason() !== 'all' ? 1 : 0) +
      this.selectedMvos().length +
      this.selectedSubaccounts().length,
  );

  readonly hasActiveFilters = computed(
    () => this.activeFilterCount() > 0 || this.search().trim().length > 0,
  );

  readonly isCompletelyEmpty = computed(
    () =>
      this.hasLoadedOnce() &&
      !this.loading() &&
      !this.error() &&
      !this.hasActiveFilters() &&
      this.totalRejectedCount() === 0,
  );

  readonly showPagination = computed(
    () =>
      this.hasLoadedOnce() &&
      !this.isCompletelyEmpty() &&
      !this.error() &&
      (this.totalRejectedCount() > 0 || this.hasActiveFilters()),
  );

  readonly mvoOptions = computed<MultiSelectOption[]>(() =>
    this.mvos().map((item) => ({
      value: item.mvo,
      label: item.mvo,
      count: item.rejectedRowCount,
    })),
  );

  readonly subaccountOptions = computed<MultiSelectOption[]>(() =>
    this.subaccounts().map((item) => ({
      value: item.subaccount,
      label: item.subaccount,
      count: item.rejectedRowCount,
    })),
  );

  readonly reasonOptions = computed<readonly ReasonRadioOption[]>(() => {
    const counts = this.reasonCounts();
    return [
      {
        value: 'all',
        label: 'Усі причини',
        count: this.matchingWithoutReasonCount(),
      },
      ...REJECTION_REASON_ORDER.map((r) => ({
        value: r as RejectionReasonFilter,
        label: REJECTION_REASON_LABELS[r],
        count: counts[r] ?? 0,
      })),
    ];
  });

  constructor() {
    this.loadMvos();

    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.syncQueryParams(params);
    });

    this.assetImportService.imported$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.resetAfterImport();
      });

    this.destroyRef.onDestroy(() => {
      this.cancelPendingSearch();
      this.loadSub?.unsubscribe();
      this.mvosSub?.unsubscribe();
      this.subaccountsSub?.unsubscribe();
    });
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchDraft.set(value);
    this.cancelPendingSearch();
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      const trimmed = value.trim();
      if (this.search() !== trimmed) {
        this.updateUrl({ search: trimmed, page: 1 });
      }
    }, 300);
  }

  clearSearch(focusInput = false): void {
    this.cancelPendingSearch();
    this.searchDraft.set('');
    if (this.search() !== '') {
      this.updateUrl({ search: '', page: 1 });
    }
    if (focusInput) {
      this.searchInputEl()?.nativeElement.focus();
    }
  }

  onSearchEscape(event: Event): void {
    if (this.searchDraft().length === 0 && this.search().length === 0) {
      return;
    }
    event.stopPropagation();
    this.clearSearch();
  }

  setReason(nextReason: RejectionReasonFilter): void {
    if (this.reason() !== nextReason) {
      this.updateUrl({
        reason: nextReason,
        conflictViewMode: 'grouped',
        sortBy: nextReason === 'ConflictingNamesForCode' ? DEFAULT_SORT_BY : this.sortBy(),
        sortDir: nextReason === 'ConflictingNamesForCode' ? DEFAULT_SORT_DIR : this.sortDir(),
        page: 1,
      });
    }
  }

  setConflictViewMode(mode: 'grouped' | 'flat'): void {
    if (!this.isConflictFilterActive() || this.conflictViewMode() === mode) {
      return;
    }
    this.updateUrl({
      conflictViewMode: mode,
      sortBy: mode === 'grouped' ? DEFAULT_SORT_BY : this.sortBy(),
      sortDir: mode === 'grouped' ? DEFAULT_SORT_DIR : this.sortDir(),
      page: 1,
    });
  }

  onReasonRadioKeydown(event: KeyboardEvent, index: number): void {
    const options = this.reasonOptions();
    const count = options.length;
    if (count === 0) {
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (index + 1) % count;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const nextOption = options[nextIndex];
    this.setReason(nextOption.value);
    this.hostEl.nativeElement
      .querySelector<HTMLButtonElement>(`[data-reason-option="${nextOption.value}"]`)
      ?.focus();
  }

  onMvosChange(mvos: readonly string[]): void {
    const normalized = normalizeStringList(mvos);
    if (!stringArraysEqual(this.selectedMvos(), normalized)) {
      this.updateUrl({ mvos: normalized, page: 1 });
    }
  }

  onSubaccountsChange(subaccounts: readonly string[]): void {
    const normalized = normalizeStringList(subaccounts);
    if (!stringArraysEqual(this.selectedSubaccounts(), normalized)) {
      this.updateUrl({ subaccounts: normalized, page: 1 });
    }
  }

  toggleSort(column: RejectedRowSortBy): void {
    if (this.sortBy() === column) {
      if (this.sortDir() === 'asc') {
        this.updateUrl({ sortBy: column, sortDir: 'desc', page: 1 });
      } else {
        this.updateUrl({ sortBy: DEFAULT_SORT_BY, sortDir: DEFAULT_SORT_DIR, page: 1 });
      }
      return;
    }
    this.updateUrl({ sortBy: column, sortDir: 'asc', page: 1 });
  }

  ariaSortFor(column: RejectedRowSortBy): 'ascending' | 'descending' | 'none' {
    if (this.sortBy() !== column) {
      return 'none';
    }
    return this.sortDir() === 'asc' ? 'ascending' : 'descending';
  }

  isSortActive(column: RejectedRowSortBy): boolean {
    return this.sortBy() === column;
  }

  toggleSidebar(): void {
    this.sidebarOpen.update((open) => !open);
  }

  closeSidebar(): void {
    this.sidebarOpen.set(false);
    this.toggleSidebarBtn()?.nativeElement.focus();
  }

  onWindowResize(): void {
    const isLg = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    if (this.wasLgViewport && !isLg && this.sidebarOpen()) {
      this.sidebarOpen.set(false);
    }
    this.wasLgViewport = isLg;
  }

  onEscape(event: Event): void {
    if (
      typeof document !== 'undefined' &&
      document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
    ) {
      return;
    }
    if (this.sidebarOpen() && typeof window !== 'undefined' && window.innerWidth < 1024) {
      event.stopImmediatePropagation();
      this.closeSidebar();
    }
  }

  searchRowNumber(rowNumber: number): void {
    const term = `#${rowNumber}`;
    this.cancelPendingSearch();
    this.searchDraft.set(term);
    this.updateUrl({ search: term, reason: 'all', mvos: [], subaccounts: [], page: 1 });
  }

  searchCode(code: string): void {
    const term = code.trim();
    if (!term) {
      return;
    }
    this.cancelPendingSearch();
    this.searchDraft.set(term);
    this.updateUrl({ search: term, reason: 'all', mvos: [], subaccounts: [], page: 1 });
  }

  resetFilters(): void {
    this.cancelPendingSearch();
    this.searchDraft.set('');
    if (!this.hasActiveFilters()) {
      return;
    }
    this.updateUrl({
      search: '',
      reason: 'all',
      mvos: [],
      subaccounts: [],
      page: 1,
    });
  }

  goToFirstPage(): void {
    if (this.page() > 1) {
      this.goToPage(1);
    } else {
      this.loadRows();
    }
  }

  goToPage(nextPage: number): void {
    const validPage = Math.max(1, Math.min(nextPage, this.totalPages()));
    if (this.page() !== validPage) {
      this.updateUrl({ page: validPage });
    }
  }

  setPageSize(size: number): void {
    if (VALID_PAGE_SIZES.includes(size) && this.pageSize() !== size) {
      this.updateUrl({ pageSize: size, page: 1 });
    }
  }

  refreshAll(): void {
    this.loadMvos();
    this.loadSubaccounts();
    this.loadRows();
  }

  loadMvos(): void {
    this.mvosSub?.unsubscribe();
    this.mvosLoading.set(true);
    this.mvosSub = this.api.getMvos().subscribe({
      next: (items) => {
        this.mvos.set(items);
        this.mvosLoading.set(false);
      },
      error: () => {
        this.mvosLoading.set(false);
      },
    });
  }

  loadSubaccounts(mvos: readonly string[] = this.selectedMvos()): void {
    this.subaccountsSub?.unsubscribe();
    this.subaccountsLoading.set(true);
    this.subaccountsSub = this.api.getSubaccounts(mvos).subscribe({
      next: (items) => {
        this.subaccounts.set(items);
        this.subaccountsLoading.set(false);
      },
      error: (err: unknown) => {
        this.subaccountsLoading.set(false);
        this.subaccounts.set([]);
        if (err instanceof HttpErrorResponse && err.status === 401) {
          this.initialized = false;
        }
      },
    });
  }

  loadRows(): void {
    this.loadSub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);

    if (this.isGroupedConflictView()) {
      this.loadSub = this.api
        .getConflictingCodeGroups({
          page: this.page(),
          pageSize: this.pageSize(),
          search: this.search(),
          mvo: this.selectedMvos(),
          subaccount: this.selectedSubaccounts(),
        })
        .subscribe({
          next: (response) => {
            this.conflictGroups.set(response.groups);
            this.items.set([]);
            this.loadedViewMode.set('grouped');
            this.totalCount.set(response.totalGroupCount);
            this.totalConflictingRowCount.set(response.totalConflictingRowCount);
            this.totalRejectedCount.set(response.totalRejectedCount);
            this.matchingWithoutReasonCount.set(
              response.matchingWithoutReasonCount ?? response.totalRejectedCount,
            );
            this.reasonCounts.set(response.reasonCounts ?? response.totalReasonCounts ?? {});
            this.page.set(response.page);
            this.pageSize.set(response.pageSize);
            this.hasLoadedOnce.set(true);
            this.loading.set(false);
          },
          error: (err: unknown) => {
            this.loading.set(false);
            if (err instanceof HttpErrorResponse && err.status === 401) {
              this.initialized = false;
              return;
            }
            this.error.set(extractLoadErrorMessage(err));
          },
        });
      return;
    }

    this.loadSub = this.api
      .getRejectedRows({
        page: this.page(),
        pageSize: this.pageSize(),
        search: this.search(),
        reason: this.reason(),
        mvo: this.selectedMvos(),
        subaccount: this.selectedSubaccounts(),
        sortBy: this.sortBy(),
        sortDir: this.sortDir(),
      })
      .subscribe({
        next: (response) => {
          this.items.set(response.items);
          this.conflictGroups.set([]);
          this.loadedViewMode.set('flat');
          this.totalCount.set(response.totalCount);
          this.totalConflictingRowCount.set(
            response.reasonCounts?.['ConflictingNamesForCode'] ?? 0,
          );
          this.totalRejectedCount.set(response.totalRejectedCount);
          this.matchingWithoutReasonCount.set(
            response.matchingWithoutReasonCount ?? response.totalRejectedCount,
          );
          this.reasonCounts.set(response.reasonCounts ?? response.totalReasonCounts ?? {});
          this.page.set(response.page);
          this.pageSize.set(response.pageSize);
          this.hasLoadedOnce.set(true);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.initialized = false;
            return;
          }
          this.error.set(extractLoadErrorMessage(err));
        },
      });
  }

  isDirectConflictMatch(group: ConflictingCodeGroupDto, rowId: string): boolean {
    return group.matchedRowIds.includes(rowId);
  }

  secondaryIssuesForConflictGroup(
    row: RejectedRowDto,
    groupCode: string,
  ): readonly RejectionIssueDto[] {
    const normalizedCode = groupCode.trim().toLowerCase();
    return row.issues.filter(
      (issue) =>
        !(
          issue.reason === 'ConflictingNamesForCode' &&
          issue.code?.trim().toLowerCase() === normalizedCode
        ),
    );
  }

  formatDistinctNamesLabel(count: number): string {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) {
      return `${count} назва`;
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `${count} різні назви`;
    }
    return `${count} різних назв`;
  }

  formatRowsCountLabel(count: number): string {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) {
      return `${count} рядок`;
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `${count} рядки`;
    }
    return `${count} рядків`;
  }

  getReasonLabel(reason: RejectionReason): string {
    return REJECTION_REASON_LABELS[reason] ?? reason;
  }

  getReasonTextClass(reason: RejectionReason): string {
    switch (reason) {
      case 'ConflictingNamesForCode':
      case 'RepeatedCodeWithinRow':
        return 'text-[#DC2626]';
      case 'NoValidCodes':
        return 'text-[#525252]';
      case 'InvalidQuantity':
      case 'CodeQuantityMismatch':
      case 'MissingContext':
      default:
        return 'text-[#B45309]';
    }
  }

  otherRelatedRows(relatedRowNumbers: readonly number[], currentRowNumber: number): number[] {
    return relatedRowNumbers.filter((n) => n !== currentRowNumber);
  }

  private resetAfterImport(): void {
    this.cancelPendingSearch();
    this.searchDraft.set('');
    this.loadMvos();

    const willResetUrl =
      this.hasActiveFilters() ||
      this.conflictViewMode() !== 'grouped' ||
      this.sortBy() !== DEFAULT_SORT_BY ||
      this.sortDir() !== DEFAULT_SORT_DIR ||
      this.page() !== 1;

    if (!willResetUrl || this.selectedMvos().length === 0) {
      this.loadSubaccounts([]);
    }

    if (willResetUrl) {
      this.updateUrl({
        search: '',
        reason: 'all',
        conflictViewMode: 'grouped',
        mvos: [],
        subaccounts: [],
        sortBy: DEFAULT_SORT_BY,
        sortDir: DEFAULT_SORT_DIR,
        page: 1,
      });
      return;
    }

    this.loadRows();
  }

  private syncQueryParams(params: Params): void {
    this.cancelPendingSearch();

    const rawSearch = (typeof params['search'] === 'string' ? params['search'] : '').trim();

    const rawReason =
      typeof params['reason'] === 'string' ? params['reason'].trim().toLowerCase() : '';
    const nextReason: RejectionReasonFilter = REASON_BY_LOWER.get(rawReason) ?? 'all';

    const rawView =
      typeof params['view'] === 'string' ? params['view'].trim().toLowerCase() : '';
    const nextConflictViewMode: 'grouped' | 'flat' =
      nextReason === 'ConflictingNamesForCode' && rawView === 'flat' ? 'flat' : 'grouped';
    const isNextGrouped =
      nextReason === 'ConflictingNamesForCode' && nextConflictViewMode === 'grouped';

    const nextMvos = parseStringListParam(params['mvo']);
    const nextSubaccounts = parseStringListParam(params['subaccount']);

    const rawSortBy =
      typeof params['sortBy'] === 'string' ? params['sortBy'].trim().toLowerCase() : '';
    const nextSortBy: RejectedRowSortBy = isNextGrouped
      ? DEFAULT_SORT_BY
      : (SORT_BY_LOWER.get(rawSortBy) ?? DEFAULT_SORT_BY);

    const rawSortDir =
      typeof params['sortDir'] === 'string' ? params['sortDir'].trim().toLowerCase() : '';
    const nextSortDir: RejectedRowSortDirection = isNextGrouped
      ? DEFAULT_SORT_DIR
      : (SORT_DIR_BY_LOWER.get(rawSortDir) ?? DEFAULT_SORT_DIR);

    const nextPage = parsePositiveIntParam(params['page'], 1);

    const parsedPageSize = parsePositiveIntParam(params['pageSize'], DEFAULT_PAGE_SIZE);
    const nextPageSize = VALID_PAGE_SIZES.includes(parsedPageSize)
      ? parsedPageSize
      : DEFAULT_PAGE_SIZE;

    const isDefaultSort = nextSortBy === DEFAULT_SORT_BY && nextSortDir === DEFAULT_SORT_DIR;
    const hasRedundantDefaults =
      (params['search'] !== undefined && (!rawSearch || params['search'] !== rawSearch)) ||
      (params['reason'] !== undefined &&
        (nextReason === 'all' || params['reason'] !== nextReason)) ||
      (params['view'] !== undefined &&
        (nextConflictViewMode !== 'flat' || params['view'] !== 'flat')) ||
      (params['mvo'] !== undefined && hasRedundantListParam(params['mvo'], nextMvos)) ||
      (params['subaccount'] !== undefined &&
        hasRedundantListParam(params['subaccount'], nextSubaccounts)) ||
      (params['sortBy'] !== undefined && (isDefaultSort || params['sortBy'] !== nextSortBy)) ||
      (params['sortDir'] !== undefined && (isDefaultSort || params['sortDir'] !== nextSortDir)) ||
      (params['page'] !== undefined && (nextPage === 1 || params['page'] !== String(nextPage))) ||
      (params['pageSize'] !== undefined &&
        (nextPageSize === DEFAULT_PAGE_SIZE || params['pageSize'] !== String(nextPageSize)));

    if (hasRedundantDefaults) {
      void this.router.navigate(['/rejected'], {
        queryParams: this.buildQueryParams({
          search: rawSearch,
          reason: nextReason,
          conflictViewMode: nextConflictViewMode,
          mvos: nextMvos,
          subaccounts: nextSubaccounts,
          sortBy: nextSortBy,
          sortDir: nextSortDir,
          page: nextPage,
          pageSize: nextPageSize,
        }),
        replaceUrl: true,
      });
    }

    const mvosChanged = !this.initialized || !stringArraysEqual(this.selectedMvos(), nextMvos);
    const changed =
      !this.initialized ||
      this.search() !== rawSearch ||
      this.reason() !== nextReason ||
      this.conflictViewMode() !== nextConflictViewMode ||
      mvosChanged ||
      !stringArraysEqual(this.selectedSubaccounts(), nextSubaccounts) ||
      this.sortBy() !== nextSortBy ||
      this.sortDir() !== nextSortDir ||
      this.page() !== nextPage ||
      this.pageSize() !== nextPageSize;

    if (!changed) {
      this.searchDraft.set(this.search());
      return;
    }

    this.initialized = true;
    this.search.set(rawSearch);
    this.searchDraft.set(rawSearch);
    this.reason.set(nextReason);
    this.conflictViewMode.set(nextConflictViewMode);
    this.selectedMvos.set(nextMvos);
    this.selectedSubaccounts.set(nextSubaccounts);
    this.sortBy.set(nextSortBy);
    this.sortDir.set(nextSortDir);
    this.page.set(nextPage);
    this.pageSize.set(nextPageSize);

    if (mvosChanged) {
      this.loadSubaccounts(nextMvos);
    }

    this.loadRows();
  }

  private updateUrl(changes: {
    search?: string;
    reason?: RejectionReasonFilter;
    conflictViewMode?: 'grouped' | 'flat';
    mvos?: string[];
    subaccounts?: string[];
    sortBy?: RejectedRowSortBy;
    sortDir?: RejectedRowSortDirection;
    page?: number;
    pageSize?: number;
  }): void {
    const queryParams = this.buildQueryParams({
      search: changes.search !== undefined ? changes.search : this.search(),
      reason: changes.reason !== undefined ? changes.reason : this.reason(),
      conflictViewMode:
        changes.conflictViewMode !== undefined ? changes.conflictViewMode : this.conflictViewMode(),
      mvos: changes.mvos !== undefined ? changes.mvos : this.selectedMvos(),
      subaccounts:
        changes.subaccounts !== undefined ? changes.subaccounts : this.selectedSubaccounts(),
      sortBy: changes.sortBy !== undefined ? changes.sortBy : this.sortBy(),
      sortDir: changes.sortDir !== undefined ? changes.sortDir : this.sortDir(),
      page: changes.page !== undefined ? changes.page : this.page(),
      pageSize: changes.pageSize !== undefined ? changes.pageSize : this.pageSize(),
    });

    void this.router.navigate(['/rejected'], { queryParams });
  }

  private buildQueryParams(state: {
    search: string;
    reason: RejectionReasonFilter;
    conflictViewMode: 'grouped' | 'flat';
    mvos: string[];
    subaccounts: string[];
    sortBy: RejectedRowSortBy;
    sortDir: RejectedRowSortDirection;
    page: number;
    pageSize: number;
  }): Record<string, string | string[] | number | null> {
    const isGroupedConflict =
      state.reason === 'ConflictingNamesForCode' && state.conflictViewMode === 'grouped';
    const isDefaultSort =
      isGroupedConflict || (state.sortBy === DEFAULT_SORT_BY && state.sortDir === DEFAULT_SORT_DIR);
    return {
      search: state.search.trim() || null,
      reason: state.reason !== 'all' ? state.reason : null,
      view:
        state.reason === 'ConflictingNamesForCode' && state.conflictViewMode === 'flat'
          ? 'flat'
          : null,
      mvo: state.mvos.length > 0 ? state.mvos : null,
      subaccount: state.subaccounts.length > 0 ? state.subaccounts : null,
      sortBy: !isDefaultSort ? state.sortBy : null,
      sortDir: !isDefaultSort ? state.sortDir : null,
      page: state.page > 1 ? state.page : null,
      pageSize: state.pageSize !== DEFAULT_PAGE_SIZE ? state.pageSize : null,
    };
  }

  private cancelPendingSearch(): void {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
  }
}

function extractLoadErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return DEFAULT_NETWORK_ERROR;
    }

    if (error.status >= 400 && error.status < 500 && typeof error.error === 'string') {
      const trimmed = error.error.trim();
      if (trimmed.length > 0 && !/^\s*</.test(trimmed)) {
        return trimmed;
      }
    }

    if (error.error && typeof error.error === 'object') {
      const body = error.error as {
        error?: unknown;
        detail?: unknown;
        message?: unknown;
        title?: unknown;
      };
      for (const candidate of [body.error, body.detail, body.message, body.title]) {
        if (typeof candidate === 'string') {
          const trimmed = candidate.trim();
          if (trimmed.length > 0 && !/^\s*</.test(trimmed)) {
            return trimmed;
          }
        }
      }
    }

    return DEFAULT_LOAD_ERROR;
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }

  return DEFAULT_LOAD_ERROR;
}

function parsePositiveIntParam(raw: unknown, fallback: number): number {
  if (typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= MAX_INT32 ? parsed : fallback;
}

function parseStringListParam(raw: unknown): string[] {
  if (typeof raw === 'string') {
    return normalizeStringList([raw]);
  }
  if (Array.isArray(raw)) {
    return normalizeStringList(raw.filter((v): v is string => typeof v === 'string'));
  }
  return [];
}

function normalizeStringList(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
      if (result.length >= MAX_FILTER_VALUES) {
        break;
      }
    }
  }
  return result;
}

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i].toLowerCase() !== b[i].toLowerCase()) {
      return false;
    }
  }
  return true;
}

function hasRedundantListParam(raw: unknown, normalized: readonly string[]): boolean {
  if (typeof raw !== 'string' && !Array.isArray(raw)) {
    return true;
  }
  const rawList = typeof raw === 'string' ? [raw] : raw;
  if (rawList.length !== normalized.length) {
    return true;
  }
  return rawList.some((v, i) => v !== normalized[i]);
}
