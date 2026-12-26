import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { RejectedRowsPage } from './rejected-rows-page';
import { RejectedRowsApiService } from '../../services/rejected-rows-api.service';
import { AssetImportResponse, AssetImportService } from '../../services/asset-import.service';
import {
  ConflictingCodeGroupListResponse,
  RejectedRowListResponse,
} from '../../models/rejected-row.model';

describe('RejectedRowsApiService', () => {
  it('serializes multi mvo/subaccount params, omits default sort, and calls facet endpoints', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(RejectedRowsApiService);
    const http = TestBed.inject(HttpTestingController);

    api
      .getRejectedRows({
        page: 1,
        pageSize: 25,
        search: '  #42  ',
        reason: 'InvalidQuantity',
        mvo: ['Косінов С.В.', ' ', 'Іванчук М.І.'],
        subaccount: ['1014', '1113'],
        sortBy: 'rowNumber',
        sortDir: 'asc',
      })
      .subscribe();

    const req1 = http.expectOne((r) => r.url === '/api/rejected-rows');
    expect(req1.request.params.get('search')).toBe('#42');
    expect(req1.request.params.get('reason')).toBe('InvalidQuantity');
    expect(req1.request.params.getAll('mvo')).toEqual(['Косінов С.В.', 'Іванчук М.І.']);
    expect(req1.request.params.getAll('subaccount')).toEqual(['1014', '1113']);
    expect(req1.request.params.has('sortBy')).toBe(false);
    expect(req1.request.params.has('sortDir')).toBe(false);
    req1.flush({
      items: [],
      page: 1,
      pageSize: 25,
      totalCount: 0,
      totalRejectedCount: 0,
      totalReasonCounts: {},
      matchingWithoutReasonCount: 0,
      reasonCounts: {},
    });

    api
      .getRejectedRows({ page: 2, pageSize: 50, sortBy: 'quantity', sortDir: 'desc' })
      .subscribe();
    const req2 = http.expectOne((r) => r.url === '/api/rejected-rows');
    expect(req2.request.params.get('sortBy')).toBe('quantity');
    expect(req2.request.params.get('sortDir')).toBe('desc');
    req2.flush({
      items: [],
      page: 2,
      pageSize: 50,
      totalCount: 0,
      totalRejectedCount: 0,
      totalReasonCounts: {},
      matchingWithoutReasonCount: 0,
      reasonCounts: {},
    });

    api.getMvos().subscribe();
    http.expectOne((r) => r.url === '/api/rejected-rows/mvos').flush([]);

    api.getSubaccounts(['Косінов С.В.', ' ', 'Іванчук М.І.']).subscribe();
    const subReq = http.expectOne((r) => r.url === '/api/rejected-rows/subaccounts');
    expect(subReq.request.params.getAll('mvo')).toEqual(['Косінов С.В.', 'Іванчук М.І.']);
    subReq.flush([]);

    api
      .getConflictingCodeGroups({
        page: 2,
        pageSize: 50,
        search: '  стіл  ',
        mvo: ['Іванчук М.І.', ''],
        subaccount: ['1014', '1113'],
      })
      .subscribe();
    const conflictsReq = http.expectOne((r) => r.url === '/api/rejected-rows/conflicts');
    expect(conflictsReq.request.params.get('page')).toBe('2');
    expect(conflictsReq.request.params.get('pageSize')).toBe('50');
    expect(conflictsReq.request.params.get('search')).toBe('стіл');
    expect(conflictsReq.request.params.getAll('mvo')).toEqual(['Іванчук М.І.']);
    expect(conflictsReq.request.params.getAll('subaccount')).toEqual(['1014', '1113']);
    conflictsReq.flush({
      groups: [],
      page: 2,
      pageSize: 50,
      totalGroupCount: 0,
      totalConflictingRowCount: 0,
      totalRejectedCount: 0,
      totalReasonCounts: {},
      matchingWithoutReasonCount: 0,
      reasonCounts: {},
    });

    http.verify();
  });
});

describe('RejectedRowsPage', () => {
  const sampleResponse: RejectedRowListResponse = {
    items: [
      {
        id: 'row-1',
        rowNumber: 42,
        rawText: 'Стіл письмовий (10140001)',
        quantity: null,
        unit: 'шт',
        mvo: 'Іванчук М.І.',
        subaccount: '1014',
        parsedName: 'Стіл письмовий',
        parsedCodeCount: 1,
        issues: [
          {
            id: 'issue-1',
            reason: 'InvalidQuantity',
            code: null,
            relatedRowNumbers: [42],
          },
          {
            id: 'issue-2',
            reason: 'ConflictingNamesForCode',
            code: '10140001',
            relatedRowNumbers: [42, 99],
          },
        ],
      },
    ],
    page: 1,
    pageSize: 25,
    totalCount: 1,
    totalRejectedCount: 3,
    totalReasonCounts: {
      InvalidQuantity: 1,
      ConflictingNamesForCode: 2,
    },
    matchingWithoutReasonCount: 3,
    reasonCounts: {
      InvalidQuantity: 1,
      ConflictingNamesForCode: 2,
    },
  };

  const sampleConflictsResponse: ConflictingCodeGroupListResponse = {
    groups: [
      {
        code: '10140001',
        distinctNameCount: 2,
        distinctNames: ['Стіл письмовий', "Стіл комп'ютерний"],
        matchedRowIds: ['row-12'],
        rows: [
          {
            id: 'row-12',
            rowNumber: 12,
            rawText: 'Стіл письмовий (10140001)',
            quantity: 1,
            unit: 'шт',
            mvo: 'Іванчук М.І.',
            subaccount: '1014',
            parsedName: 'Стіл письмовий',
            parsedCodeCount: 1,
            issues: [
              {
                id: 'issue-c1',
                reason: 'ConflictingNamesForCode',
                code: '10140001',
                relatedRowNumbers: [12, 845],
              },
              {
                id: 'issue-q1',
                reason: 'InvalidQuantity',
                code: null,
                relatedRowNumbers: [12],
              },
            ],
          },
          {
            id: 'row-845',
            rowNumber: 845,
            rawText: "Стіл комп'ютерний (10140001)",
            quantity: 2,
            unit: 'шт',
            mvo: 'Петренко О.В.',
            subaccount: '1113',
            parsedName: "Стіл комп'ютерний",
            parsedCodeCount: 1,
            issues: [
              {
                id: 'issue-c1',
                reason: 'ConflictingNamesForCode',
                code: '10140001',
                relatedRowNumbers: [12, 845],
              },
            ],
          },
        ],
      },
    ],
    page: 1,
    pageSize: 25,
    totalGroupCount: 1,
    totalConflictingRowCount: 2,
    totalRejectedCount: 3,
    totalReasonCounts: {
      InvalidQuantity: 1,
      ConflictingNamesForCode: 2,
    },
    matchingWithoutReasonCount: 3,
    reasonCounts: {
      InvalidQuantity: 1,
      ConflictingNamesForCode: 2,
    },
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup(overrides?: {
    getRejectedRows?: ReturnType<typeof vi.fn>;
    getConflictingCodeGroups?: ReturnType<typeof vi.fn>;
    getMvos?: ReturnType<typeof vi.fn>;
    getSubaccounts?: ReturnType<typeof vi.fn>;
    response?: RejectedRowListResponse;
    conflictsResponse?: ConflictingCodeGroupListResponse;
  }) {
    const response = overrides?.response ?? sampleResponse;
    const conflictsResponse = overrides?.conflictsResponse ?? sampleConflictsResponse;
    const getRejectedRows = overrides?.getRejectedRows ?? vi.fn().mockReturnValue(of(response));
    const getConflictingCodeGroups =
      overrides?.getConflictingCodeGroups ?? vi.fn().mockReturnValue(of(conflictsResponse));
    const getMvos =
      overrides?.getMvos ??
      vi.fn().mockReturnValue(
        of([
          { mvo: 'Іванчук М.І.', rejectedRowCount: 2 },
          { mvo: 'Косінов С.В.', rejectedRowCount: 1 },
        ]),
      );
    const getSubaccounts =
      overrides?.getSubaccounts ??
      vi.fn().mockReturnValue(
        of([
          { subaccount: '1014', rejectedRowCount: 2 },
          { subaccount: '1113', rejectedRowCount: 1 },
        ]),
      );
    const imported$ = new Subject<AssetImportResponse>();

    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'rejected', component: RejectedRowsPage }]),
        {
          provide: RejectedRowsApiService,
          useValue: { getRejectedRows, getConflictingCodeGroups, getMvos, getSubaccounts },
        },
        {
          provide: AssetImportService,
          useValue: { imported$: imported$.asObservable() },
        },
      ],
    });

    return { getRejectedRows, getConflictingCodeGroups, getMvos, getSubaccounts, imported$ };
  }

  it('renders desktop table, rejection reasons, filter sidebar with border-l, DesktopOnlyGate, and updates URL on filters & sort', async () => {
    const { getRejectedRows, getSubaccounts } = setup();

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/rejected', RejectedRowsPage);
    const router = TestBed.inject(Router);
    component.sidebarOpen.set(true);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';

    expect(el.querySelector('app-desktop-only-gate')).not.toBeNull();
    const sidebar = el.querySelector('[data-filter-sidebar]') as HTMLElement;
    expect(sidebar.className).toContain('border-l');
    expect(sidebar.className).toContain('border-[#E5E5E5]');

    expect(getRejectedRows).toHaveBeenCalledWith({
      page: 1,
      pageSize: 25,
      search: '',
      reason: 'all',
      mvo: [],
      subaccount: [],
      sortBy: 'rowNumber',
      sortDir: 'asc',
    });
    expect(text).toContain('#42');
    expect(text).toContain('Стіл письмовий (10140001)');
    expect(text).toContain('Некоректна кількість');
    expect(text).toContain('Конфлікт назв коду');
    expect(text).toContain('10140001');
    expect(text).toContain('#99');

    // Reason filter
    component.setReason('InvalidQuantity');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected?reason=InvalidQuantity');

    // Multi-MVO cascades subaccounts and updates URL
    getSubaccounts.mockClear();
    component.onMvosChange(['Іванчук М.І.', 'іванчук м.і.']);
    await harness.fixture.whenStable();
    expect(component.selectedMvos()).toEqual(['Іванчук М.І.']);
    expect(getSubaccounts).toHaveBeenCalledWith(['Іванчук М.І.']);
    expect(component.activeFilterCount()).toBe(2);

    // Multi-subaccount
    component.onSubaccountsChange(['1014', '1113']);
    await harness.fixture.whenStable();
    expect(component.selectedSubaccounts()).toEqual(['1014', '1113']);
    expect(component.activeFilterCount()).toBe(4);

    // Sorting cycle: name asc -> desc -> default (rowNumber asc omitted from URL)
    component.toggleSort('name');
    await harness.fixture.whenStable();
    expect(router.url).toContain('sortBy=name&sortDir=asc');
    expect(component.ariaSortFor('name')).toBe('ascending');

    component.toggleSort('name');
    await harness.fixture.whenStable();
    expect(router.url).toContain('sortBy=name&sortDir=desc');
    expect(component.ariaSortFor('name')).toBe('descending');

    component.toggleSort('name');
    await harness.fixture.whenStable();
    expect(router.url).not.toContain('sortBy=');
    expect(component.ariaSortFor('rowNumber')).toBe('ascending');
  });

  it('normalizes dirty/case-variant/Int32-overflow URL params even when state is unchanged', async () => {
    const { getRejectedRows } = setup();

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(
      '/rejected?reason=invalidquantity&sortBy=Quantity&sortDir=DESC&page=99999999999',
      RejectedRowsPage,
    );
    const router = TestBed.inject(Router);
    await harness.fixture.whenStable();

    expect(component.reason()).toBe('InvalidQuantity');
    expect(component.sortBy()).toBe('quantity');
    expect(component.sortDir()).toBe('desc');
    expect(component.page()).toBe(1);
    expect(router.url).toBe('/rejected?reason=InvalidQuantity&sortBy=quantity&sortDir=desc');

    // Redundant params with unchanged state clean URL without reloading rows
    const callsBefore = getRejectedRows.mock.calls.length;
    await harness.navigateByUrl(
      '/rejected?reason=InvalidQuantity&sortBy=quantity&sortDir=desc&page=1',
      RejectedRowsPage,
    );
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected?reason=InvalidQuantity&sortBy=quantity&sortDir=desc');
    expect(getRejectedRows.mock.calls.length).toBe(callsBefore);
  });

  it('supports debounced search, cancels pending search on clear/filter, and clickable #rowNumber & code reset filters', async () => {
    const { getRejectedRows } = setup();
    const waitDebounce = () => new Promise((resolve) => setTimeout(resolve, 350));

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/rejected?mvo=%D0%86%D0%B2%D0%B0%D0%BD%D1%87%D1%83%D0%BA', RejectedRowsPage);
    const router = TestBed.inject(Router);
    harness.detectChanges();

    const input = harness.fixture.nativeElement.querySelector(
      '[data-rejected-search]',
    ) as HTMLInputElement;

    // Type and wait 300ms
    input.value = 'zzzznotfound';
    input.dispatchEvent(new Event('input'));
    await waitDebounce();
    await harness.fixture.whenStable();
    expect(component.search()).toBe('zzzznotfound');

    // Type again, then click clear before 300ms -> pending term must not fire
    input.value = 'stale';
    input.dispatchEvent(new Event('input'));
    component.clearSearch();
    await waitDebounce();
    await harness.fixture.whenStable();
    expect(component.search()).toBe('');

    // Clicking related row resets reason/mvo/subaccount and searches #99
    component.searchRowNumber(99);
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected?search=%2399');
    expect(component.selectedMvos()).toEqual([]);
    expect(getRejectedRows).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: '#99', reason: 'all', mvo: [], subaccount: [] }),
    );

    // Clicking issue code searches that code
    component.searchCode('10140001');
    await harness.fixture.whenStable();
    expect(component.search()).toBe('10140001');
  });

  it('renders table skeleton without pagination flash, retries all endpoints on error, handles HttpErrorResponse variants, and restores focus', async () => {
    const first$ = new Subject<RejectedRowListResponse>();
    const second$ = new Subject<RejectedRowListResponse>();
    let callIndex = 0;
    const getRejectedRows = vi.fn().mockImplementation(() => (++callIndex === 1 ? first$ : second$));
    const { getMvos, getSubaccounts, imported$ } = setup({ getRejectedRows });

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/rejected', RejectedRowsPage);
    component.sidebarOpen.set(true);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-table-skeleton')).not.toBeNull();
    // Pagination must not flash while initial skeleton is visible
    expect(el.querySelector('app-table-pagination')).toBeNull();
    // Reason counts show "—" before initial load
    const initialCounts = Array.from(
      el.querySelectorAll('[data-reason-count]') as NodeListOf<HTMLElement>,
    ).map((n) => n.textContent?.trim());
    expect(initialCounts.every((v) => v === '—')).toBe(true);

    // Out-of-order response protection: trigger second load, resolve second then stale first
    component.loadRows();
    second$.next(sampleResponse);
    first$.next({ ...sampleResponse, items: [], totalCount: 0, matchingWithoutReasonCount: 0 });
    harness.detectChanges();
    expect(component.items().length).toBe(1);
    expect(el.querySelector('app-table-pagination')).not.toBeNull();

    const loadedCounts = Array.from(
      el.querySelectorAll('[data-reason-count]') as NodeListOf<HTMLElement>,
    ).map((n) => n.textContent?.trim());
    expect(loadedCounts[0]).toBe('3');
    expect(loadedCounts[5]).toBe('1'); // InvalidQuantity
    expect(loadedCounts[6]).toBe('2'); // ConflictingNamesForCode

    // HttpErrorResponse variants: status 0, 400 plain string, JSON detail, 502 HTML fallback
    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' })),
    );
    component.loadRows();
    harness.detectChanges();
    expect(el.querySelector('app-table-error-state')).not.toBeNull();
    expect(el.textContent).toContain('Сервер не відповідає або зникло підключення до інтернету.');
    expect(
      (el.querySelector('[data-reason-count]') as HTMLElement).textContent?.trim(),
    ).toBe('—');

    // Retry button triggers refreshAll (reloading mvos, subaccounts, and rows)
    getMvos.mockClear();
    getSubaccounts.mockClear();
    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 400, error: 'Invalid query.' })),
    );
    (el.querySelector('app-table-error-state button') as HTMLButtonElement).click();
    harness.detectChanges();
    expect(getMvos).toHaveBeenCalledTimes(1);
    expect(getSubaccounts).toHaveBeenCalledTimes(1);
    expect(component.error()).toBe('Invalid query.');

    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Некоректна причина' } })),
    );
    component.loadRows();
    expect(component.error()).toBe('Некоректна причина');

    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 502, error: '<html><body>502 Bad Gateway</body></html>' })),
    );
    component.loadRows();
    expect(component.error()).toBe('Не вдалося завантажити відхилені рядки імпорту.');

    // Completely empty state (0 rejected rows total)
    getRejectedRows.mockReturnValueOnce(
      of({
        items: [],
        page: 1,
        pageSize: 25,
        totalCount: 0,
        totalRejectedCount: 0,
        totalReasonCounts: {},
        matchingWithoutReasonCount: 0,
        reasonCounts: {},
      }),
    );
    component.loadRows();
    harness.detectChanges();
    expect(el.querySelector('[data-rejected-empty]')).not.toBeNull();
    expect(el.textContent).toContain('Відхилених рядків немає');

    // closeSidebar returns focus to toggle button; clearSearch button returns focus to search input
    const toggleBtn = el.querySelector('[data-toggle-filters]') as HTMLButtonElement;
    component.closeSidebar();
    harness.detectChanges();
    expect(document.activeElement).toBe(toggleBtn);

    const searchInput = el.querySelector('[data-rejected-search]') as HTMLInputElement;
    searchInput.value = 'abc';
    searchInput.dispatchEvent(new Event('input'));
    harness.detectChanges();
    (el.querySelector('[data-clear-search]') as HTMLButtonElement).click();
    harness.detectChanges();
    expect(document.activeElement).toBe(searchInput);

    // Import clears pending searchDraft even when URL has no active filters
    searchInput.value = 'draft';
    searchInput.dispatchEvent(new Event('input'));
    getRejectedRows.mockReturnValue(of(sampleResponse));
    imported$.next({ importedLedgerEntries: 100, rejectedRows: 5 });
    await harness.fixture.whenStable();
    expect(component.searchDraft()).toBe('');
  });

  it('handles out-of-range page WITH active filters via "На першу сторінку" and filtered-empty via "Скинути фільтри"', async () => {
    const { getRejectedRows } = setup({
      response: {
        items: [],
        page: 5,
        pageSize: 25,
        totalCount: 10,
        totalRejectedCount: 10,
        totalReasonCounts: {},
        matchingWithoutReasonCount: 10,
        reasonCounts: {},
      },
    });

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(
      '/rejected?mvo=%D0%9A%D0%BE%D1%81%D1%96%D0%BD%D0%BE%D0%B2&page=5',
      RejectedRowsPage,
    );
    const router = TestBed.inject(Router);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;
    expect(component.rangeStart()).toBe(0);
    expect(component.rangeEnd()).toBe(0);
    expect(el.textContent).toContain('На цій сторінці рядків немає');

    // Clicking "На першу сторінку" navigates to page 1 while keeping active MVO filter
    const goFirstBtn = el.querySelector('[data-go-first-page]') as HTMLButtonElement;
    expect(goFirstBtn).not.toBeNull();
    goFirstBtn.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected?mvo=%D0%9A%D0%BE%D1%81%D1%96%D0%BD%D0%BE%D0%B2');
    expect(component.selectedMvos()).toEqual(['Косінов']);

    // Mid-debounce filter change cancels pending search and resets searchDraft
    const searchInput = el.querySelector('[data-rejected-search]') as HTMLInputElement;
    searchInput.value = 'uncommitted';
    searchInput.dispatchEvent(new Event('input'));
    component.setReason('InvalidQuantity');
    await harness.fixture.whenStable();
    expect(component.searchDraft()).toBe('');

    // Filtered-empty (totalCount === 0 with active filters) -> "Скинути фільтри" clears URL
    getRejectedRows.mockReturnValue(
      of({
        items: [],
        page: 1,
        pageSize: 25,
        totalCount: 0,
        totalRejectedCount: 10,
        totalReasonCounts: {},
        matchingWithoutReasonCount: 0,
        reasonCounts: {},
      }),
    );
    component.loadRows();
    harness.detectChanges();
    expect(el.textContent).toContain('Рядків не знайдено');
    const resetBtn = el.querySelector('[data-reset-filters-empty]') as HTMLButtonElement;
    expect(resetBtn).not.toBeNull();
    resetBtn.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected');
  });

  it('passes heading input to DesktopOnlyGate and caps >100 mvo/subaccount URL params with replaceUrl canonicalization', async () => {
    const { getRejectedRows, getSubaccounts } = setup();

    const mvos = Array.from({ length: 105 }, (_, i) => `MVO-${i + 1}`);
    const subaccounts = Array.from({ length: 103 }, (_, i) => `SUB-${i + 1}`);
    const query = [
      ...mvos.map((m) => `mvo=${encodeURIComponent(m)}`),
      ...subaccounts.map((s) => `subaccount=${encodeURIComponent(s)}`),
    ].join('&');

    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate');
    const component = await harness.navigateByUrl(`/rejected?${query}`, RejectedRowsPage);
    await harness.fixture.whenStable();
    harness.detectChanges();

    // Fix 1: DesktopOnlyGate renders heading input
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-desktop-only-gate] h1')?.textContent?.trim()).toBe(
      '«Відхилені рядки» призначені для ПК',
    );

    // Fix 2: capped to 100 values and canonicalized via replaceUrl: true
    expect(component.selectedMvos().length).toBe(100);
    expect(component.selectedMvos()[0]).toBe('MVO-1');
    expect(component.selectedMvos()[99]).toBe('MVO-100');
    expect(component.selectedSubaccounts().length).toBe(100);
    expect(component.selectedSubaccounts()[0]).toBe('SUB-1');
    expect(component.selectedSubaccounts()[99]).toBe('SUB-100');

    expect(navigateSpy).toHaveBeenCalledWith(
      ['/rejected'],
      expect.objectContaining({
        replaceUrl: true,
        queryParams: expect.objectContaining({
          mvo: mvos.slice(0, 100),
          subaccount: subaccounts.slice(0, 100),
        }),
      }),
    );

    expect(getSubaccounts).toHaveBeenCalledWith(mvos.slice(0, 100));
    expect(getRejectedRows).toHaveBeenCalledWith(
      expect.objectContaining({
        mvo: mvos.slice(0, 100),
        subaccount: subaccounts.slice(0, 100),
      }),
    );

    const parsedTree = router.parseUrl(router.url);
    expect((parsedTree.queryParams['mvo'] as string[]).length).toBe(100);
    expect((parsedTree.queryParams['subaccount'] as string[]).length).toBe(100);
  });

  it('supports <1024px overlay sidebar, aria-controls, resize auto-collapse, and Escape/dialog/search interactions', async () => {
    const originalInnerWidth = window.innerWidth;
    const setViewportWidth = (width: number) => {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: width,
      });
    };

    try {
      setViewportWidth(1280);
      setup();

      const harness = await RouterTestingHarness.create();
      const component = await harness.navigateByUrl('/rejected', RejectedRowsPage);
      harness.detectChanges();

      const el = harness.fixture.nativeElement as HTMLElement;
      const toggleBtn = el.querySelector('[data-toggle-filters]') as HTMLButtonElement;
      const sidebar = el.querySelector('[data-filter-sidebar]') as HTMLElement;

      expect(component.sidebarOpen()).toBe(true);
      expect(sidebar.id).toBe('rejected-filter-sidebar');
      expect(sidebar.className).toContain('absolute');
      expect(sidebar.className).toContain('z-20');
      expect(sidebar.className).toContain('lg:static');
      expect(toggleBtn.getAttribute('aria-controls')).toBe('rejected-filter-sidebar');

      // Escape at >= 1024px does NOT close the docked sidebar
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      harness.detectChanges();
      expect(component.sidebarOpen()).toBe(true);

      // Resizing from >= 1024px to < 1024px auto-collapses the sidebar
      setViewportWidth(900);
      window.dispatchEvent(new Event('resize'));
      harness.detectChanges();
      expect(component.sidebarOpen()).toBe(false);
      expect(toggleBtn.getAttribute('aria-controls')).toBeNull();

      // Open overlay sidebar below 1024px; Escape is ignored while [role="dialog"] or [role="alertdialog"] is present
      component.sidebarOpen.set(true);
      harness.detectChanges();
      expect(toggleBtn.getAttribute('aria-controls')).toBe('rejected-filter-sidebar');

      const dialogEl = document.createElement('div');
      dialogEl.setAttribute('role', 'dialog');
      document.body.appendChild(dialogEl);
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        harness.detectChanges();
        expect(component.sidebarOpen()).toBe(true);
      } finally {
        dialogEl.remove();
      }

      const alertDialogEl = document.createElement('div');
      alertDialogEl.setAttribute('role', 'alertdialog');
      document.body.appendChild(alertDialogEl);
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        harness.detectChanges();
        expect(component.sidebarOpen()).toBe(true);
      } finally {
        alertDialogEl.remove();
      }

      // Pressing Escape inside non-empty search input clears search WITHOUT closing the < 1024px sidebar
      const searchInput = el.querySelector('[data-rejected-search]') as HTMLInputElement;
      searchInput.focus();
      searchInput.value = 'шафа';
      searchInput.dispatchEvent(new Event('input'));
      harness.detectChanges();

      searchInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      harness.detectChanges();
      expect(component.searchDraft()).toBe('');
      expect(component.sidebarOpen()).toBe(true);

      // Pressing Escape inside already-empty search input bubbles to document and closes the < 1024px sidebar, focusing toggle button
      searchInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      harness.detectChanges();
      expect(component.sidebarOpen()).toBe(false);
      expect(document.activeElement).toBe(toggleBtn);
    } finally {
      setViewportWidth(originalInnerWidth);
    }
  });

  it('suppresses 401 UI error on loadRows, clears stale subaccounts on facet error, and guards 5xx/HTML error bodies', async () => {
    const { getRejectedRows, getSubaccounts } = setup();

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/rejected', RejectedRowsPage);
    harness.detectChanges();

    expect(component.subaccounts().length).toBe(2);

    // 401 on loadRows does NOT set error()
    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 401, error: 'Unauthorized' })),
    );
    component.loadRows();
    harness.detectChanges();
    expect(component.error()).toBeNull();
    expect(harness.fixture.nativeElement.querySelector('app-table-error-state')).toBeNull();

    // Error on loadSubaccounts clears stale subaccounts to []
    getSubaccounts.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 500, error: 'Server error' })),
    );
    component.loadSubaccounts();
    expect(component.subaccounts()).toEqual([]);

    // 500 and 502 plain-text bodies fall back to DEFAULT_LOAD_ERROR
    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 500, error: 'System.NullReferenceException: stack trace' })),
    );
    component.loadRows();
    expect(component.error()).toBe('Не вдалося завантажити відхилені рядки імпорту.');

    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 502, error: 'Bad Gateway upstream' })),
    );
    component.loadRows();
    expect(component.error()).toBe('Не вдалося завантажити відхилені рядки імпорту.');

    // HTML inside JSON detail falls back to DEFAULT_LOAD_ERROR
    getRejectedRows.mockReturnValueOnce(
      throwError(
        () => new HttpErrorResponse({ status: 400, error: { detail: '  <html><body>Error</body></html>' } }),
      ),
    );
    component.loadRows();
    expect(component.error()).toBe('Не вдалося завантажити відхилені рядки імпорту.');

    // 400 plain-text string body still displays
    getRejectedRows.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 400, error: 'Невірний параметр запиту.' })),
    );
    component.loadRows();
    expect(component.error()).toBe('Невірний параметр запиту.');
  });

  it('implements roving tabindex and ArrowDown/ArrowUp/Home/End keyboard navigation for reason radiogroup', async () => {
    setup();

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/rejected', RejectedRowsPage);
    component.sidebarOpen.set(true);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;
    const getRadios = () =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]'));

    const radios = getRadios();
    expect(radios.length).toBe(component.reasonOptions().length);
    expect(radios[0].tabIndex).toBe(0);
    expect(radios.slice(1).every((r) => r.tabIndex === -1)).toBe(true);

    // ArrowDown moves from index 0 ('all') to index 1
    const secondValue = component.reasonOptions()[1].value;
    radios[0].focus();
    radios[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(component.reason()).toBe(secondValue);
    expect(document.activeElement).toBe(el.querySelector(`[data-reason-option="${secondValue}"]`));
    expect(getRadios()[0].tabIndex).toBe(-1);
    expect(getRadios()[1].tabIndex).toBe(0);

    // End jumps to last option
    const lastIdx = component.reasonOptions().length - 1;
    const lastValue = component.reasonOptions()[lastIdx].value;
    getRadios()[1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }),
    );
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(component.reason()).toBe(lastValue);
    expect(document.activeElement).toBe(el.querySelector(`[data-reason-option="${lastValue}"]`));
    expect(getRadios()[lastIdx].tabIndex).toBe(0);

    // Home jumps back to index 0 ('all')
    getRadios()[lastIdx].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
    );
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(component.reason()).toBe('all');
    expect(document.activeElement).toBe(el.querySelector('[data-reason-option="all"]'));
    expect(getRadios()[0].tabIndex).toBe(0);

    // ArrowUp from index 0 wraps around to last option
    getRadios()[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
    );
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(component.reason()).toBe(lastValue);
    expect(document.activeElement).toBe(el.querySelector(`[data-reason-option="${lastValue}"]`));
    expect(getRadios()[lastIdx].tabIndex).toBe(0);
  });

  it('does not flash pagination when refreshing a completely empty list and dims pagination when refreshing a non-empty list', async () => {
    const rows$ = new Subject<RejectedRowListResponse>();
    const getRejectedRows = vi.fn().mockImplementation(() => rows$.asObservable());
    setup({ getRejectedRows });

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/rejected', RejectedRowsPage);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;

    // Resolve completely empty response (totalRejectedCount: 0, no active filters)
    rows$.next({
      items: [],
      page: 1,
      pageSize: 25,
      totalCount: 0,
      totalRejectedCount: 0,
      totalReasonCounts: {},
      matchingWithoutReasonCount: 0,
      reasonCounts: {},
    });
    harness.detectChanges();
    expect(el.querySelector('app-table-pagination')).toBeNull();

    // Refresh while completely empty -> pagination stays hidden (no flash)
    component.refreshAll();
    harness.detectChanges();
    expect(component.loading()).toBe(true);
    expect(el.querySelector('app-table-pagination')).toBeNull();

    // Resolve non-empty response -> pagination renders without dimming
    rows$.next(sampleResponse);
    harness.detectChanges();
    let paginationNav = el.querySelector<HTMLElement>('app-table-pagination nav');
    expect(paginationNav).not.toBeNull();
    expect(paginationNav!.classList.contains('opacity-40')).toBe(false);

    // Refresh non-empty list -> pagination stays mounted and dimmed
    component.refreshAll();
    harness.detectChanges();
    expect(component.loading()).toBe(true);
    paginationNav = el.querySelector<HTMLElement>('app-table-pagination nav');
    expect(paginationNav).not.toBeNull();
    expect(paginationNav!.classList.contains('opacity-40')).toBe(true);
  });

  it('groups ConflictingNamesForCode rows by inventory code by default, supports flat view toggle, partial filter indicator, and code/row navigation', async () => {
    const { getRejectedRows, getConflictingCodeGroups } = setup();

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(
      '/rejected?reason=ConflictingNamesForCode&mvo=%D0%86%D0%B2%D0%B0%D0%BD%D1%87%D1%83%D0%BA%20%D0%9C.%D0%86.',
      RejectedRowsPage,
    );
    const router = TestBed.inject(Router);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;
    expect(component.isGroupedConflictView()).toBe(true);
    expect(getConflictingCodeGroups).toHaveBeenCalledWith({
      page: 1,
      pageSize: 25,
      search: '',
      mvo: ['Іванчук М.І.'],
      subaccount: [],
    });
    expect(getRejectedRows).not.toHaveBeenCalled();

    // Renders grouped conflict card with both distant rows (#12 and #845) side-by-side
    const groupCards = el.querySelectorAll('[data-conflict-group]');
    expect(groupCards.length).toBe(1);
    const groupText = groupCards[0].textContent ?? '';
    expect(groupText).toContain('10140001');
    expect(groupText).toContain('2 різні назви');
    expect(groupText).toContain('2 рядки');
    expect(groupText).toContain('#12');
    expect(groupText).toContain('#845');
    expect(groupText).toContain('Стіл письмовий');
    expect(groupText).toContain("Стіл комп'ютерний");
    expect(groupText).toContain('Некоректна кількість');
    // Partial filter match indicator appears because only row #12 directly matched MVO filter
    expect(el.querySelector('[data-conflict-partial-match]')?.textContent).toContain(
      'Збіг фільтра: 1 із 2',
    );
    expect(el.querySelectorAll('[data-conflict-direct-match]').length).toBe(1);

    // Switch to flat table view -> syncs view=flat in URL and calls getRejectedRows
    const flatBtn = el.querySelector<HTMLButtonElement>('[data-conflict-view-flat]')!;
    flatBtn.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toContain('view=flat');
    expect(component.isGroupedConflictView()).toBe(false);
    expect(component.isRenderedGroupedView()).toBe(false);
    expect(getRejectedRows).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'ConflictingNamesForCode', mvo: ['Іванчук М.І.'] }),
    );
    expect(el.querySelector('[data-conflict-groups-list]')).toBeNull();

    // Switch back to grouped view -> omits view=flat from URL and calls getConflictingCodeGroups
    const groupedBtn = el.querySelector<HTMLButtonElement>('[data-conflict-view-grouped]')!;
    getConflictingCodeGroups.mockClear();
    groupedBtn.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).not.toContain('view=');
    expect(component.isGroupedConflictView()).toBe(true);
    expect(component.isRenderedGroupedView()).toBe(true);
    expect(getConflictingCodeGroups).toHaveBeenCalledTimes(1);

    // Clicking a row number inside a conflict group navigates cleanly to #845 and leaves grouped mode
    const rowButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-conflict-row-number]'),
    );
    rowButtons[1].click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected?search=%23845');
    expect(component.isConflictFilterActive()).toBe(false);
    expect(component.conflictViewMode()).toBe('grouped');
    expect(el.querySelector('[data-conflict-view-toggle]')).toBeNull();
  });

  it('dims smoothly without skeleton/0-0 flash during view transitions, canonicalizes view & sort URL params, and handles out-of-range/401/import reset in conflict mode', async () => {
    const flat$ = new Subject<RejectedRowListResponse>();
    const conflicts$ = new Subject<ConflictingCodeGroupListResponse>();
    const getRejectedRows = vi.fn().mockImplementation(() => flat$.asObservable());
    const getConflictingCodeGroups = vi.fn().mockImplementation(() => conflicts$.asObservable());
    const { imported$ } = setup({ getRejectedRows, getConflictingCodeGroups });

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(
      '/rejected?sortBy=name&sortDir=desc',
      RejectedRowsPage,
    );
    const router = TestBed.inject(Router);
    harness.detectChanges();

    const el = harness.fixture.nativeElement as HTMLElement;
    flat$.next(sampleResponse);
    harness.detectChanges();
    expect(component.isRenderedGroupedView()).toBe(false);
    expect(component.rangeStart()).toBe(1);
    expect(component.rangeEnd()).toBe(1);

    // Switch from flat (with sortBy=name&sortDir=desc) -> ConflictingNamesForCode (grouped):
    // 1) sortBy/sortDir are stripped from grouped URL
    // 2) While conflicts$ is pending, NO skeleton flash and NO 0-0 pagination flash occur!
    component.setReason('ConflictingNamesForCode');
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(router.url).toBe('/rejected?reason=ConflictingNamesForCode');
    expect(component.loading()).toBe(true);
    expect(component.isRenderedGroupedView()).toBe(false);
    expect(el.querySelector('app-table-skeleton')).toBeNull();
    expect(component.rangeStart()).toBe(1);
    expect(component.rangeEnd()).toBe(1);

    // Resolve conflicts$ -> atomically swaps to grouped view
    conflicts$.next(sampleConflictsResponse);
    harness.detectChanges();
    expect(component.isRenderedGroupedView()).toBe(true);
    expect(el.querySelectorAll('[data-conflict-group]').length).toBe(1);

    // Switch to flat on page 2, then back to grouped -> resets to page 1 and dims without skeleton flash
    const nextFlat$ = new Subject<RejectedRowListResponse>();
    getRejectedRows.mockReturnValueOnce(nextFlat$.asObservable());
    component.setConflictViewMode('flat');
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toBe('/rejected?reason=ConflictingNamesForCode&view=flat');
    expect(el.querySelector('app-table-skeleton')).toBeNull();
    expect(el.querySelectorAll('[data-conflict-group]').length).toBe(1);

    nextFlat$.next({ ...sampleResponse, totalCount: 50, page: 1, pageSize: 25 });
    harness.detectChanges();
    expect(component.isRenderedGroupedView()).toBe(false);

    const flatPage2$ = new Subject<RejectedRowListResponse>();
    getRejectedRows.mockReturnValueOnce(flatPage2$.asObservable());
    component.goToPage(2);
    await harness.fixture.whenStable();
    flatPage2$.next({ ...sampleResponse, totalCount: 50, page: 2, pageSize: 25 });
    harness.detectChanges();
    expect(router.url).toBe('/rejected?reason=ConflictingNamesForCode&view=flat&page=2');

    // Out-of-range grouped page recovery & 401 safety
    const outOfRangeConflicts$ = new Subject<ConflictingCodeGroupListResponse>();
    getConflictingCodeGroups.mockReturnValueOnce(outOfRangeConflicts$.asObservable());
    await harness.navigateByUrl('/rejected?reason=ConflictingNamesForCode&page=5');
    outOfRangeConflicts$.next({ ...sampleConflictsResponse, groups: [], page: 5, totalGroupCount: 1 });
    harness.detectChanges();
    expect(el.textContent).toContain('На цій сторінці конфліктних кодів немає');

    const page1Recovery$ = new Subject<ConflictingCodeGroupListResponse>();
    getConflictingCodeGroups.mockReturnValueOnce(page1Recovery$.asObservable());
    component.goToFirstPage();
    await harness.fixture.whenStable();
    page1Recovery$.next(sampleConflictsResponse);
    harness.detectChanges();
    expect(component.page()).toBe(1);
    expect(el.querySelectorAll('[data-conflict-group]').length).toBe(1);

    // 401 in conflict mode leaves error null and keeps rendered view intact
    getConflictingCodeGroups.mockReturnValueOnce(
      throwError(() => new HttpErrorResponse({ status: 401 })),
    );
    component.loadRows();
    harness.detectChanges();
    expect(component.error()).toBeNull();
    expect(el.querySelectorAll('[data-conflict-group]').length).toBe(1);

    // New Excel import resets filters and view mode back to default /rejected
    const afterImport$ = new Subject<RejectedRowListResponse>();
    getRejectedRows.mockReturnValueOnce(afterImport$.asObservable());
    imported$.next({ importedLedgerEntries: 10, rejectedRows: 0 });
    await harness.fixture.whenStable();
    expect(router.url).toBe('/rejected');
    expect(component.conflictViewMode()).toBe('grouped');
  });
});
