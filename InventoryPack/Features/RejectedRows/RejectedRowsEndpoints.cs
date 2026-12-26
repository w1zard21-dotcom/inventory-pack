using InventoryPack.Data.Entities;
using InventoryPack.Features.RejectedRows.Handlers;
using Microsoft.AspNetCore.Mvc;

namespace InventoryPack.Features.RejectedRows;

public static class RejectedRowsEndpoints
{
    internal const int MaxFilterValues = 100;

    public static void MapRejectedRowsEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/rejected-rows")
            .RequireAuthorization()
            .WithTags("RejectedRows");

        group.MapGet("/", GetPagedAsync)
            .WithSummary("Get paginated rejected rows with search, multi-filters, and sorting");

        group.MapGet("/conflicts", GetConflictingGroupsAsync)
            .WithSummary("Get paginated ConflictingNamesForCode rejected rows grouped by inventory code");

        group.MapGet("/mvos", GetMvosAsync)
            .WithSummary("Get distinct MVOs present in rejected rows");

        group.MapGet("/subaccounts", GetSubaccountsAsync)
            .WithSummary("Get distinct subaccounts present in rejected rows with optional MVO filter");

        group.MapGet("/{id:guid}", GetByIdAsync)
            .WithSummary("Get a rejected row by its ID");
    }

    internal static async Task<IResult> GetPagedAsync(
        string? search,
        string? reason,
        [FromQuery] string[]? mvo,
        [FromQuery] string[]? subaccount,
        string? sortBy,
        string? sortDir,
        int? page,
        int? pageSize,
        GetRejectedRowsHandler handler,
        CancellationToken ct)
    {
        var pageNumber = page ?? 1;
        var effectivePageSize = pageSize ?? 25;

        if (pageNumber < 1 || effectivePageSize is < 1 or > 100)
        {
            return Results.BadRequest("Page must be >= 1 and pageSize must be between 1 and 100.");
        }

        if (!TryParseReason(reason, out var filterReason))
        {
            return Results.BadRequest(
                $"Reason must be 'all' or one of: {string.Join(", ", Enum.GetNames<RejectionReason>())}.");
        }

        if (!TryParseSortBy(sortBy, out var parsedSortBy))
        {
            return Results.BadRequest("sortBy must be one of: rowNumber, subaccount, name, mvo, quantity.");
        }

        if (!TryParseSortDirection(sortDir, out var parsedSortDir))
        {
            return Results.BadRequest("sortDir must be 'asc' or 'desc'.");
        }

        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(mvo);
        var normalizedSubaccounts = RejectedRowFilterExtensions.NormalizeValues(subaccount);

        if (normalizedMvos.Count > MaxFilterValues || normalizedSubaccounts.Count > MaxFilterValues)
        {
            return Results.BadRequest($"At most {MaxFilterValues} distinct filter values are allowed per parameter.");
        }

        var query = new RejectedRowListQuery(
            search,
            filterReason,
            normalizedMvos,
            normalizedSubaccounts,
            parsedSortBy,
            parsedSortDir,
            pageNumber,
            effectivePageSize);

        var response = await handler.HandleAsync(query, ct);
        return Results.Ok(response);
    }

    internal static async Task<IResult> GetConflictingGroupsAsync(
        string? search,
        [FromQuery] string[]? mvo,
        [FromQuery] string[]? subaccount,
        int? page,
        int? pageSize,
        [FromServices] GetConflictingCodeGroupsHandler handler,
        CancellationToken ct)
    {
        var pageNumber = page ?? 1;
        var effectivePageSize = pageSize ?? 25;

        if (pageNumber < 1 || effectivePageSize is < 1 or > 100)
        {
            return Results.BadRequest("Page must be >= 1 and pageSize must be between 1 and 100.");
        }

        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(mvo);
        var normalizedSubaccounts = RejectedRowFilterExtensions.NormalizeValues(subaccount);

        if (normalizedMvos.Count > MaxFilterValues || normalizedSubaccounts.Count > MaxFilterValues)
        {
            return Results.BadRequest($"At most {MaxFilterValues} distinct filter values are allowed per parameter.");
        }

        var query = new ConflictingCodeGroupsQuery(
            search,
            normalizedMvos,
            normalizedSubaccounts,
            pageNumber,
            effectivePageSize);

        var response = await handler.HandleAsync(query, ct);
        return Results.Ok(response);
    }

    private static async Task<IResult> GetMvosAsync(
        GetRejectedRowMvosHandler handler,
        CancellationToken ct)
    {
        var mvos = await handler.HandleAsync(ct);
        return Results.Ok(mvos);
    }

    internal static async Task<IResult> GetSubaccountsAsync(
        [FromQuery] string[]? mvo,
        GetRejectedRowSubaccountsHandler handler,
        CancellationToken ct)
    {
        var normalizedMvos = RejectedRowFilterExtensions.NormalizeValues(mvo);
        if (normalizedMvos.Count > MaxFilterValues)
        {
            return Results.BadRequest($"At most {MaxFilterValues} distinct filter values are allowed per parameter.");
        }

        var subaccounts = await handler.HandleAsync(normalizedMvos, ct);
        return Results.Ok(subaccounts);
    }

    private static async Task<IResult> GetByIdAsync(
        Guid id,
        GetRejectedRowHandler handler,
        CancellationToken ct)
    {
        var row = await handler.HandleAsync(id, ct);
        return row is not null ? Results.Ok(row) : Results.NotFound();
    }

    private static bool TryParseReason(string? raw, out RejectionReason? reason)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            reason = null;
            return true;
        }

        switch (raw.Trim().ToLowerInvariant())
        {
            case "all":
                reason = null;
                return true;
            case "novalidcodes":
                reason = RejectionReason.NoValidCodes;
                return true;
            case "missingcontext":
                reason = RejectionReason.MissingContext;
                return true;
            case "repeatedcodewithinrow":
                reason = RejectionReason.RepeatedCodeWithinRow;
                return true;
            case "codequantitymismatch":
                reason = RejectionReason.CodeQuantityMismatch;
                return true;
            case "invalidquantity":
                reason = RejectionReason.InvalidQuantity;
                return true;
            case "conflictingnamesforcode":
                reason = RejectionReason.ConflictingNamesForCode;
                return true;
            default:
                reason = null;
                return false;
        }
    }

    private static bool TryParseSortBy(string? raw, out RejectedRowSortBy sortBy)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            sortBy = RejectedRowSortBy.RowNumber;
            return true;
        }

        switch (raw.Trim().ToLowerInvariant())
        {
            case "rownumber":
                sortBy = RejectedRowSortBy.RowNumber;
                return true;
            case "subaccount":
                sortBy = RejectedRowSortBy.Subaccount;
                return true;
            case "name":
                sortBy = RejectedRowSortBy.Name;
                return true;
            case "mvo":
                sortBy = RejectedRowSortBy.Mvo;
                return true;
            case "quantity":
                sortBy = RejectedRowSortBy.Quantity;
                return true;
            default:
                sortBy = default;
                return false;
        }
    }

    private static bool TryParseSortDirection(string? raw, out RejectedRowSortDirection sortDir)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            sortDir = RejectedRowSortDirection.Asc;
            return true;
        }

        switch (raw.Trim().ToLowerInvariant())
        {
            case "asc":
                sortDir = RejectedRowSortDirection.Asc;
                return true;
            case "desc":
                sortDir = RejectedRowSortDirection.Desc;
                return true;
            default:
                sortDir = default;
                return false;
        }
    }
}
