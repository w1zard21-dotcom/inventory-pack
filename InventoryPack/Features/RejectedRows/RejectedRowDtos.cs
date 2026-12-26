namespace InventoryPack.Features.RejectedRows;

public record RejectedRowDto(
    Guid Id,
    int RowNumber,
    string RawText,
    decimal? Quantity,
    string? Unit,
    string? Mvo,
    string? Subaccount,
    string? ParsedName,
    int ParsedCodeCount,
    IReadOnlyList<RejectionIssueDto> Issues
);

public record RejectionIssueDto(
    Guid Id,
    string Reason,
    string? Code,
    IReadOnlyList<int> RelatedRowNumbers
);

public record RejectedRowListResponse(
    IReadOnlyList<RejectedRowDto> Items,
    int Page,
    int PageSize,
    int TotalCount,
    int TotalRejectedCount,
    IReadOnlyDictionary<string, int> TotalReasonCounts,
    int MatchingWithoutReasonCount,
    IReadOnlyDictionary<string, int> ReasonCounts
);

public record RejectedRowMvoSummaryDto(
    string Mvo,
    int RejectedRowCount
);

public record RejectedRowSubaccountSummaryDto(
    string Subaccount,
    int RejectedRowCount
);

public record ConflictingCodeGroupDto(
    string Code,
    int DistinctNameCount,
    IReadOnlyList<string> DistinctNames,
    IReadOnlyList<RejectedRowDto> Rows,
    IReadOnlyList<Guid> MatchedRowIds
);

public record ConflictingCodeGroupListResponse(
    IReadOnlyList<ConflictingCodeGroupDto> Groups,
    int Page,
    int PageSize,
    int TotalGroupCount,
    int TotalConflictingRowCount,
    int TotalRejectedCount,
    IReadOnlyDictionary<string, int> TotalReasonCounts,
    int MatchingWithoutReasonCount,
    IReadOnlyDictionary<string, int> ReasonCounts
);
