using InventoryPack.Data;
using InventoryPack.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace InventoryPack.Features.RejectedRows.Handlers;

public class GetRejectedRowsHandler(AppDbContext db)
{
    public async Task<RejectedRowListResponse> HandleAsync(
        RejectedRowListQuery request,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentOutOfRangeException.ThrowIfLessThan(request.Page, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(request.PageSize, 1);

        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(request.Mvos);
        var normalizedSubaccounts = RejectedRowFilterExtensions.NormalizeValues(request.Subaccounts);
        var hasBaseFilters =
            !string.IsNullOrWhiteSpace(request.Search) ||
            normalizedMvos.Count > 0 ||
            normalizedSubaccounts.Count > 0;

        var baseQuery = RejectedRowQueryHelper.BuildBaseQuery(db, request.Search, normalizedMvos, normalizedSubaccounts);
        var (matchingWithoutReasonCount, reasonCounts) = await RejectedRowQueryHelper.LoadCountsSummaryAsync(baseQuery, ct);

        var totalCount = request.Reason is null
            ? matchingWithoutReasonCount
            : reasonCounts.GetValueOrDefault(request.Reason.Value.ToString(), 0);

        var (totalRejectedCount, totalReasonCounts) = hasBaseFilters
            ? await RejectedRowQueryHelper.LoadCountsSummaryAsync(db.RejectedRows.AsNoTracking(), ct)
            : (matchingWithoutReasonCount, reasonCounts);

        var offset = (long)(request.Page - 1) * request.PageSize;
        if (offset >= totalCount)
        {
            return new RejectedRowListResponse(
                [],
                request.Page,
                request.PageSize,
                totalCount,
                totalRejectedCount,
                totalReasonCounts,
                matchingWithoutReasonCount,
                reasonCounts);
        }

        var rows = await ApplySorting(FilterByReason(baseQuery, request.Reason), request.SortBy, request.SortDir)
            .Skip((int)offset)
            .Take(request.PageSize)
            .ToListAsync(ct);

        var items = await RejectedRowMapping.MapAsync(db, rows, ct);

        return new RejectedRowListResponse(
            items,
            request.Page,
            request.PageSize,
            totalCount,
            totalRejectedCount,
            totalReasonCounts,
            matchingWithoutReasonCount,
            reasonCounts);
    }

    internal IQueryable<RejectedRow> BuildOrderedQuery(RejectedRowListQuery request)
    {
        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(request.Mvos);
        var normalizedSubaccounts = RejectedRowFilterExtensions.NormalizeValues(request.Subaccounts);
        var baseQuery = RejectedRowQueryHelper.BuildBaseQuery(db, request.Search, normalizedMvos, normalizedSubaccounts);
        return ApplySorting(FilterByReason(baseQuery, request.Reason), request.SortBy, request.SortDir);
    }

    internal IQueryable<RejectedRowQueryHelper.RejectedRowReasonCountsProjection> BuildReasonCountsQuery(RejectedRowListQuery request)
    {
        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(request.Mvos);
        var normalizedSubaccounts = RejectedRowFilterExtensions.NormalizeValues(request.Subaccounts);
        var baseQuery = RejectedRowQueryHelper.BuildBaseQuery(db, request.Search, normalizedMvos, normalizedSubaccounts);
        return RejectedRowQueryHelper.BuildReasonCountsQuery(baseQuery);
    }

    private IQueryable<RejectedRow> ApplySorting(
        IQueryable<RejectedRow> query,
        RejectedRowSortBy sortBy,
        RejectedRowSortDirection sortDir)
    {
        var desc = sortDir == RejectedRowSortDirection.Desc;
        var isSqlite = db.Database.IsSqlite();

#pragma warning disable CA1304, CA1311 // EF Core Npgsql translates string.ToLower() to SQL lower(), whereas ToLowerInvariant() is rejected.
        var ordered = sortBy switch
        {
            RejectedRowSortBy.RowNumber => desc
                ? query.OrderByDescending(r => r.RowNumber)
                : query.OrderBy(r => r.RowNumber),
            RejectedRowSortBy.Subaccount => (desc, isSqlite) switch
            {
                (false, true) => query
                    .OrderBy(r => r.Subaccount == null || r.Subaccount.Trim() == "")
                    .ThenBy(r => EF.Functions.Collate(
                        r.Subaccount == null || r.Subaccount.Trim() == "" ? null : r.Subaccount.Trim(),
                        SqliteCustomFunctions.UkrainianNoCaseCollation)),
                (true, true) => query
                    .OrderBy(r => r.Subaccount == null || r.Subaccount.Trim() == "")
                    .ThenByDescending(r => EF.Functions.Collate(
                        r.Subaccount == null || r.Subaccount.Trim() == "" ? null : r.Subaccount.Trim(),
                        SqliteCustomFunctions.UkrainianNoCaseCollation)),
                (false, false) => query
                    .OrderBy(r => r.Subaccount == null || r.Subaccount.Trim() == "")
                    .ThenBy(r => r.Subaccount == null || r.Subaccount.Trim() == "" ? null : r.Subaccount.Trim().ToLower()),
                (true, false) => query
                    .OrderBy(r => r.Subaccount == null || r.Subaccount.Trim() == "")
                    .ThenByDescending(r => r.Subaccount == null || r.Subaccount.Trim() == "" ? null : r.Subaccount.Trim().ToLower())
            },
            RejectedRowSortBy.Name => (desc, isSqlite) switch
            {
                (false, true) => query
                    .OrderBy(r => r.RawText.Trim() == "")
                    .ThenBy(r => EF.Functions.Collate(
                        r.RawText.Trim() == "" ? null : r.RawText.Trim(),
                        SqliteCustomFunctions.UkrainianNoCaseCollation)),
                (true, true) => query
                    .OrderBy(r => r.RawText.Trim() == "")
                    .ThenByDescending(r => EF.Functions.Collate(
                        r.RawText.Trim() == "" ? null : r.RawText.Trim(),
                        SqliteCustomFunctions.UkrainianNoCaseCollation)),
                (false, false) => query
                    .OrderBy(r => r.RawText.Trim() == "")
                    .ThenBy(r => r.RawText.Trim() == "" ? null : r.RawText.Trim().ToLower()),
                (true, false) => query
                    .OrderBy(r => r.RawText.Trim() == "")
                    .ThenByDescending(r => r.RawText.Trim() == "" ? null : r.RawText.Trim().ToLower())
            },
            RejectedRowSortBy.Mvo => (desc, isSqlite) switch
            {
                (false, true) => query
                    .OrderBy(r => r.Mvo == null || r.Mvo.Trim() == "")
                    .ThenBy(r => EF.Functions.Collate(
                        r.Mvo == null || r.Mvo.Trim() == "" ? null : r.Mvo.Trim(),
                        SqliteCustomFunctions.UkrainianNoCaseCollation)),
                (true, true) => query
                    .OrderBy(r => r.Mvo == null || r.Mvo.Trim() == "")
                    .ThenByDescending(r => EF.Functions.Collate(
                        r.Mvo == null || r.Mvo.Trim() == "" ? null : r.Mvo.Trim(),
                        SqliteCustomFunctions.UkrainianNoCaseCollation)),
                (false, false) => query
                    .OrderBy(r => r.Mvo == null || r.Mvo.Trim() == "")
                    .ThenBy(r => r.Mvo == null || r.Mvo.Trim() == "" ? null : r.Mvo.Trim().ToLower()),
                (true, false) => query
                    .OrderBy(r => r.Mvo == null || r.Mvo.Trim() == "")
                    .ThenByDescending(r => r.Mvo == null || r.Mvo.Trim() == "" ? null : r.Mvo.Trim().ToLower())
            },
            RejectedRowSortBy.Quantity => (desc, isSqlite) switch
            {
                (false, true) => query.OrderBy(r => r.Quantity == null).ThenBy(r => (double?)r.Quantity),
                (true, true) => query.OrderBy(r => r.Quantity == null).ThenByDescending(r => (double?)r.Quantity),
                (false, false) => query.OrderBy(r => r.Quantity == null).ThenBy(r => r.Quantity),
                (true, false) => query.OrderBy(r => r.Quantity == null).ThenByDescending(r => r.Quantity)
            },
            _ => throw new ArgumentOutOfRangeException(nameof(sortBy), sortBy, null)
        };
#pragma warning restore CA1304, CA1311

        return sortBy == RejectedRowSortBy.RowNumber
            ? ordered.ThenBy(r => r.Id)
            : ordered.ThenBy(r => r.RowNumber).ThenBy(r => r.Id);
    }

    private static IQueryable<RejectedRow> FilterByReason(IQueryable<RejectedRow> query, RejectionReason? reason)
    {
        if (reason is null)
        {
            return query;
        }

        return query.Where(r => r.Issues.Any(link => link.RejectionIssue.Reason == reason.Value));
    }
}
