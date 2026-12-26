using InventoryPack.Data;
using InventoryPack.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace InventoryPack.Features.RejectedRows.Handlers;

public sealed class GetConflictingCodeGroupsHandler(AppDbContext db)
{
    public async Task<ConflictingCodeGroupListResponse> HandleAsync(
        ConflictingCodeGroupsQuery request,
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

        var (totalRejectedCount, totalReasonCounts) = hasBaseFilters
            ? await RejectedRowQueryHelper.LoadCountsSummaryAsync(db.RejectedRows.AsNoTracking(), ct)
            : (matchingWithoutReasonCount, reasonCounts);

        var totalConflictingRowCount = reasonCounts.GetValueOrDefault(nameof(RejectionReason.ConflictingNamesForCode), 0);
        if (totalConflictingRowCount == 0)
        {
            return new ConflictingCodeGroupListResponse(
                [],
                request.Page,
                request.PageSize,
                0,
                0,
                totalRejectedCount,
                totalReasonCounts,
                matchingWithoutReasonCount,
                reasonCounts);
        }

        var matchingPairs = await BuildMatchingConflictPairsQuery(baseQuery).ToListAsync(ct);

        var matchedRowsByCode = new Dictionary<string, (string DisplayCode, HashSet<Guid> MatchedRowIds)>(
            StringComparer.OrdinalIgnoreCase);

        foreach (var pair in matchingPairs)
        {
            var trimmedCode = pair.Code.Trim();
            if (trimmedCode.Length == 0)
            {
                continue;
            }

            if (!matchedRowsByCode.TryGetValue(trimmedCode, out var entry))
            {
                entry = (trimmedCode, []);
                matchedRowsByCode[trimmedCode] = entry;
            }
            else if (StringComparer.Ordinal.Compare(trimmedCode, entry.DisplayCode) < 0)
            {
                entry = (trimmedCode, entry.MatchedRowIds);
                matchedRowsByCode[trimmedCode] = entry;
            }

            entry.MatchedRowIds.Add(pair.RowId);
        }

        var orderedCodes = matchedRowsByCode.Values
            .OrderBy(item => item.DisplayCode, StringComparer.OrdinalIgnoreCase)
            .ThenBy(item => item.DisplayCode, StringComparer.Ordinal)
            .ToList();

        var totalGroupCount = orderedCodes.Count;
        var offset = (long)(request.Page - 1) * request.PageSize;
        if (offset >= totalGroupCount)
        {
            return new ConflictingCodeGroupListResponse(
                [],
                request.Page,
                request.PageSize,
                totalGroupCount,
                totalConflictingRowCount,
                totalRejectedCount,
                totalReasonCounts,
                matchingWithoutReasonCount,
                reasonCounts);
        }

        var pageCodes = orderedCodes
            .Skip((int)offset)
            .Take(request.PageSize)
            .ToList();

        var pageCodeValues = pageCodes.Select(c => c.DisplayCode).ToList();

        var groupLinks = await BuildGroupRowsQuery(pageCodeValues).ToListAsync(ct);

        var uniqueRows = groupLinks
            .Select(link => link.Row)
            .DistinctBy(row => row.Id)
            .ToList();

        var mappedDtos = await RejectedRowMapping.MapAsync(db, uniqueRows, ct);
        var dtoByRowId = mappedDtos.ToDictionary(dto => dto.Id);

        var rowsByCode = new Dictionary<string, Dictionary<Guid, RejectedRowDto>>(StringComparer.OrdinalIgnoreCase);
        foreach (var link in groupLinks)
        {
            var trimmedCode = link.Code.Trim();
            if (trimmedCode.Length == 0 || !dtoByRowId.TryGetValue(link.Row.Id, out var dto))
            {
                continue;
            }

            if (!rowsByCode.TryGetValue(trimmedCode, out var rowMap))
            {
                rowMap = [];
                rowsByCode[trimmedCode] = rowMap;
            }

            rowMap.TryAdd(dto.Id, dto);
        }

        List<ConflictingCodeGroupDto> groups = new(pageCodes.Count);
        foreach (var (displayCode, matchedRowIdSet) in pageCodes)
        {
            var rows = rowsByCode.TryGetValue(displayCode, out var rowMap)
                ? rowMap.Values
                    .OrderBy(r => r.RowNumber)
                    .ThenBy(r => r.Id)
                    .ToList()
                : [];

            var distinctNames = ExtractDistinctNames(rows);
            var matchedRowIds = rows
                .Where(r => matchedRowIdSet.Contains(r.Id))
                .Select(r => r.Id)
                .ToList();

            groups.Add(new ConflictingCodeGroupDto(
                displayCode,
                distinctNames.Count,
                distinctNames,
                rows,
                matchedRowIds));
        }

        return new ConflictingCodeGroupListResponse(
            groups,
            request.Page,
            request.PageSize,
            totalGroupCount,
            totalConflictingRowCount,
            totalRejectedCount,
            totalReasonCounts,
            matchingWithoutReasonCount,
            reasonCounts);
    }

    internal IQueryable<MatchingConflictPairProjection> BuildMatchingConflictPairsQuery(
        ConflictingCodeGroupsQuery request)
    {
        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(request.Mvos);
        var normalizedSubaccounts = RejectedRowFilterExtensions.NormalizeValues(request.Subaccounts);
        var baseQuery = RejectedRowQueryHelper.BuildBaseQuery(db, request.Search, normalizedMvos, normalizedSubaccounts);
        return BuildMatchingConflictPairsQuery(baseQuery);
    }

    internal IQueryable<GroupRowLinkProjection> BuildGroupRowsQuery(IReadOnlyList<string> pageCodeValues)
    {
        return db.RejectedRowIssues
            .AsNoTracking()
            .Where(link => link.RejectionIssue.Reason == RejectionReason.ConflictingNamesForCode)
            .WhereEqualsAnyIgnoreCase(link => link.RejectionIssue.Code, pageCodeValues, checkNotNull: true)
            .Select(link => new GroupRowLinkProjection(link.RejectionIssue.Code!, link.RejectedRow));
    }

    private IQueryable<MatchingConflictPairProjection> BuildMatchingConflictPairsQuery(
        IQueryable<RejectedRow> baseQuery)
    {
        return from link in db.RejectedRowIssues.AsNoTracking()
               join row in baseQuery on link.RejectedRowId equals row.Id
               where link.RejectionIssue.Reason == RejectionReason.ConflictingNamesForCode
                   && link.RejectionIssue.Code != null
                   && link.RejectionIssue.Code != ""
               select new MatchingConflictPairProjection(row.Id, link.RejectionIssue.Code!);
    }

    private static List<string> ExtractDistinctNames(IReadOnlyList<RejectedRowDto> rows)
    {
        List<string> result = [];
        HashSet<string> seen = new(StringComparer.OrdinalIgnoreCase);

        foreach (var row in rows)
        {
            var candidate = !string.IsNullOrWhiteSpace(row.ParsedName)
                ? row.ParsedName.Trim()
                : row.RawText.Trim();

            if (candidate.Length == 0)
            {
                continue;
            }

            if (seen.Add(candidate))
            {
                result.Add(candidate);
            }
        }

        return result;
    }

    internal sealed record MatchingConflictPairProjection(Guid RowId, string Code);

    internal sealed record GroupRowLinkProjection(string Code, RejectedRow Row);
}
