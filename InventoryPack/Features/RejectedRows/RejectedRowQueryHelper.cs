using System.Globalization;
using InventoryPack.Data;
using InventoryPack.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace InventoryPack.Features.RejectedRows;

internal static class RejectedRowQueryHelper
{
    public static IQueryable<RejectedRow> BuildBaseQuery(
        AppDbContext db,
        string? search,
        IReadOnlyList<string> normalizedMvos,
        IReadOnlyList<string> normalizedSubaccounts)
    {
        var query = FilterBySearch(db.RejectedRows.AsNoTracking(), search);
        query = query.WhereEqualsAnyIgnoreCase(r => r.Mvo, normalizedMvos, checkNotNull: true);
        query = query.WhereEqualsAnyIgnoreCase(r => r.Subaccount, normalizedSubaccounts, checkNotNull: true);
        return query;
    }

    public static IQueryable<RejectedRowReasonCountsProjection> BuildReasonCountsQuery(IQueryable<RejectedRow> query) =>
        query
            .Select(r => new
            {
                HasNoValidCodes = r.Issues.Any(link => link.RejectionIssue.Reason == RejectionReason.NoValidCodes),
                HasMissingContext = r.Issues.Any(link => link.RejectionIssue.Reason == RejectionReason.MissingContext),
                HasRepeatedCodeWithinRow = r.Issues.Any(link => link.RejectionIssue.Reason == RejectionReason.RepeatedCodeWithinRow),
                HasCodeQuantityMismatch = r.Issues.Any(link => link.RejectionIssue.Reason == RejectionReason.CodeQuantityMismatch),
                HasInvalidQuantity = r.Issues.Any(link => link.RejectionIssue.Reason == RejectionReason.InvalidQuantity),
                HasConflictingNamesForCode = r.Issues.Any(link => link.RejectionIssue.Reason == RejectionReason.ConflictingNamesForCode)
            })
            .GroupBy(_ => 1)
            .Select(g => new RejectedRowReasonCountsProjection(
                g.Count(),
                g.Sum(x => x.HasNoValidCodes ? 1 : 0),
                g.Sum(x => x.HasMissingContext ? 1 : 0),
                g.Sum(x => x.HasRepeatedCodeWithinRow ? 1 : 0),
                g.Sum(x => x.HasCodeQuantityMismatch ? 1 : 0),
                g.Sum(x => x.HasInvalidQuantity ? 1 : 0),
                g.Sum(x => x.HasConflictingNamesForCode ? 1 : 0)));

    public static async Task<(int Total, IReadOnlyDictionary<string, int> ReasonCounts)> LoadCountsSummaryAsync(
        IQueryable<RejectedRow> query,
        CancellationToken ct)
    {
        var projection = await BuildReasonCountsQuery(query).FirstOrDefaultAsync(ct);
        if (projection is null)
        {
            return (0, new Dictionary<string, int>());
        }

        var counts = new Dictionary<string, int>(capacity: 6);
        if (projection.NoValidCodes > 0)
        {
            counts[nameof(RejectionReason.NoValidCodes)] = projection.NoValidCodes;
        }

        if (projection.MissingContext > 0)
        {
            counts[nameof(RejectionReason.MissingContext)] = projection.MissingContext;
        }

        if (projection.RepeatedCodeWithinRow > 0)
        {
            counts[nameof(RejectionReason.RepeatedCodeWithinRow)] = projection.RepeatedCodeWithinRow;
        }

        if (projection.CodeQuantityMismatch > 0)
        {
            counts[nameof(RejectionReason.CodeQuantityMismatch)] = projection.CodeQuantityMismatch;
        }

        if (projection.InvalidQuantity > 0)
        {
            counts[nameof(RejectionReason.InvalidQuantity)] = projection.InvalidQuantity;
        }

        if (projection.ConflictingNamesForCode > 0)
        {
            counts[nameof(RejectionReason.ConflictingNamesForCode)] = projection.ConflictingNamesForCode;
        }

        return (projection.Total, counts);
    }

    private static IQueryable<RejectedRow> FilterBySearch(IQueryable<RejectedRow> query, string? search)
    {
        if (string.IsNullOrWhiteSpace(search))
        {
            return query;
        }

        var term = search.Trim();

        if (term.Length > 1 && term[0] == '#' &&
            int.TryParse(term.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out var exactRowNum))
        {
            return query.Where(r => r.RowNumber == exactRowNum);
        }

        if (int.TryParse(term, NumberStyles.Integer, CultureInfo.InvariantCulture, out var rowNum))
        {
            return query.Where(r =>
                r.RowNumber == rowNum ||
                SqliteCustomFunctions.ContainsIgnoreCase(r.RawText, term) ||
                (r.Mvo != null && SqliteCustomFunctions.ContainsIgnoreCase(r.Mvo, term)) ||
                (r.Subaccount != null && SqliteCustomFunctions.ContainsIgnoreCase(r.Subaccount, term)) ||
                (r.Unit != null && SqliteCustomFunctions.ContainsIgnoreCase(r.Unit, term)) ||
                r.Issues.Any(link =>
                    link.RejectionIssue.Code != null &&
                    SqliteCustomFunctions.ContainsIgnoreCase(link.RejectionIssue.Code, term)));
        }

        return query.Where(r =>
            SqliteCustomFunctions.ContainsIgnoreCase(r.RawText, term) ||
            (r.Mvo != null && SqliteCustomFunctions.ContainsIgnoreCase(r.Mvo, term)) ||
            (r.Subaccount != null && SqliteCustomFunctions.ContainsIgnoreCase(r.Subaccount, term)) ||
            (r.Unit != null && SqliteCustomFunctions.ContainsIgnoreCase(r.Unit, term)) ||
            r.Issues.Any(link =>
                link.RejectionIssue.Code != null &&
                SqliteCustomFunctions.ContainsIgnoreCase(link.RejectionIssue.Code, term)));
    }

    internal sealed record RejectedRowReasonCountsProjection(
        int Total,
        int NoValidCodes,
        int MissingContext,
        int RepeatedCodeWithinRow,
        int CodeQuantityMismatch,
        int InvalidQuantity,
        int ConflictingNamesForCode);
}
