using InventoryPack.Data.Entities;

namespace InventoryPack.Features.RejectedRows;

public enum RejectedRowSortBy
{
    RowNumber,
    Subaccount,
    Name,
    Mvo,
    Quantity
}

public enum RejectedRowSortDirection
{
    Asc,
    Desc
}

public record RejectedRowListQuery(
    string? Search = null,
    RejectionReason? Reason = null,
    IReadOnlyList<string>? Mvos = null,
    IReadOnlyList<string>? Subaccounts = null,
    RejectedRowSortBy SortBy = RejectedRowSortBy.RowNumber,
    RejectedRowSortDirection SortDir = RejectedRowSortDirection.Asc,
    int Page = 1,
    int PageSize = 25
);

public record ConflictingCodeGroupsQuery(
    string? Search = null,
    IReadOnlyList<string>? Mvos = null,
    IReadOnlyList<string>? Subaccounts = null,
    int Page = 1,
    int PageSize = 25
);
