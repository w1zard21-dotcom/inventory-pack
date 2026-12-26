import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  ConflictingCodeGroupListResponse,
  RejectedRowListResponse,
  RejectedRowMvoSummaryDto,
  RejectedRowSortBy,
  RejectedRowSortDirection,
  RejectedRowSubaccountSummaryDto,
  RejectionReasonFilter,
} from '../models/rejected-row.model';

export interface RejectedRowsQueryParams {
  page: number;
  pageSize: number;
  search?: string;
  reason?: RejectionReasonFilter;
  mvo?: readonly string[];
  subaccount?: readonly string[];
  sortBy?: RejectedRowSortBy;
  sortDir?: RejectedRowSortDirection;
}

export interface ConflictingCodeGroupsQueryParams {
  page: number;
  pageSize: number;
  search?: string;
  mvo?: readonly string[];
  subaccount?: readonly string[];
}

@Injectable({
  providedIn: 'root',
})
export class RejectedRowsApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api/rejected-rows';

  getRejectedRows(query: RejectedRowsQueryParams): Observable<RejectedRowListResponse> {
    let params = new HttpParams()
      .set('page', query.page.toString())
      .set('pageSize', query.pageSize.toString());

    const trimmedSearch = query.search?.trim();
    if (trimmedSearch) {
      params = params.set('search', trimmedSearch);
    }

    if (query.reason && query.reason !== 'all') {
      params = params.set('reason', query.reason);
    }

    if (query.mvo) {
      for (const value of query.mvo) {
        const trimmed = value.trim();
        if (trimmed) {
          params = params.append('mvo', trimmed);
        }
      }
    }

    if (query.subaccount) {
      for (const value of query.subaccount) {
        const trimmed = value.trim();
        if (trimmed) {
          params = params.append('subaccount', trimmed);
        }
      }
    }

    const sortBy = query.sortBy ?? 'rowNumber';
    const sortDir = query.sortDir ?? 'asc';
    if (sortBy !== 'rowNumber' || sortDir !== 'asc') {
      params = params.set('sortBy', sortBy).set('sortDir', sortDir);
    }

    return this.http.get<RejectedRowListResponse>(this.baseUrl, { params });
  }

  getConflictingCodeGroups(
    query: ConflictingCodeGroupsQueryParams,
  ): Observable<ConflictingCodeGroupListResponse> {
    let params = new HttpParams()
      .set('page', query.page.toString())
      .set('pageSize', query.pageSize.toString());

    const trimmedSearch = query.search?.trim();
    if (trimmedSearch) {
      params = params.set('search', trimmedSearch);
    }

    if (query.mvo) {
      for (const value of query.mvo) {
        const trimmed = value.trim();
        if (trimmed) {
          params = params.append('mvo', trimmed);
        }
      }
    }

    if (query.subaccount) {
      for (const value of query.subaccount) {
        const trimmed = value.trim();
        if (trimmed) {
          params = params.append('subaccount', trimmed);
        }
      }
    }

    return this.http.get<ConflictingCodeGroupListResponse>(`${this.baseUrl}/conflicts`, { params });
  }

  getMvos(): Observable<RejectedRowMvoSummaryDto[]> {
    return this.http.get<RejectedRowMvoSummaryDto[]>(`${this.baseUrl}/mvos`);
  }

  getSubaccounts(mvo?: readonly string[]): Observable<RejectedRowSubaccountSummaryDto[]> {
    let params = new HttpParams();
    if (mvo) {
      for (const value of mvo) {
        const trimmed = value.trim();
        if (trimmed) {
          params = params.append('mvo', trimmed);
        }
      }
    }
    return this.http.get<RejectedRowSubaccountSummaryDto[]>(`${this.baseUrl}/subaccounts`, {
      params,
    });
  }
}
