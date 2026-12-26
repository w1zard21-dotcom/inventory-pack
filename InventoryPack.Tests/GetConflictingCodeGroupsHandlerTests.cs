using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using InventoryPack.Data;
using InventoryPack.Data.Entities;
using InventoryPack.Features.RejectedRows;
using InventoryPack.Features.RejectedRows.Handlers;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace InventoryPack.Tests;

public sealed class GetConflictingCodeGroupsHandlerTests
{
    [Fact]
    public async Task GroupsDistantConflictingRowsByCode_OrdersGroupsAndRows_AndComputesDistinctNames()
    {
        await using var fixture = await SqliteTestFixture.CreateAsync();
        await SeedConflictScenarioAsync(fixture.Db);

        var handler = new GetConflictingCodeGroupsHandler(fixture.Db);
        var response = await handler.HandleAsync(new ConflictingCodeGroupsQuery());

        Assert.Equal(2, response.TotalGroupCount);
        Assert.Equal(4, response.TotalConflictingRowCount); // rows 12, 50, 200, 845
        Assert.Equal(5, response.TotalRejectedCount); // + row 99 (NoValidCodes only)
        Assert.Equal(5, response.MatchingWithoutReasonCount);
        Assert.Equal(4, response.ReasonCounts[nameof(RejectionReason.ConflictingNamesForCode)]);
        Assert.Equal(1, response.ReasonCounts[nameof(RejectionReason.NoValidCodes)]);

        Assert.Equal(["10140001", "10160099"], response.Groups.Select(g => g.Code).ToArray());

        // Code 10140001 groups rows #12, #200, #845 (hundreds of rows apart!) together in ascending RowNumber order
        var group1 = response.Groups[0];
        Assert.Equal([12, 200, 845], group1.Rows.Select(r => r.RowNumber).ToArray());
        // Row #12 and #200 have same name differing only in case -> deduplicated to 2 distinct names
        Assert.Equal(2, group1.DistinctNameCount);
        Assert.Equal(["Стіл письмовий", "Стіл комп'ютерний"], group1.DistinctNames);
        Assert.Equal(group1.Rows.Select(r => r.Id).ToArray(), group1.MatchedRowIds);

        // Code 10160099 groups rows #50 and #845 (row #845 participates in BOTH conflicting codes!)
        var group2 = response.Groups[1];
        Assert.Equal([50, 845], group2.Rows.Select(r => r.RowNumber).ToArray());
        // Row #50 has null ParsedName -> falls back to RawText
        Assert.Equal(2, group2.DistinctNameCount);
        Assert.Equal(["Шафа металева (10160099)", "Стіл комп'ютерний"], group2.DistinctNames);
        Assert.Equal(group2.Rows.Select(r => r.Id).ToArray(), group2.MatchedRowIds);
    }

    [Fact]
    public async Task FiltersGroupsByBaseFilters_KeepsAllSiblingConflictingRows_AndTracksMatchedRowIds()
    {
        await using var fixture = await SqliteTestFixture.CreateAsync();
        await SeedConflictScenarioAsync(fixture.Db);

        var handler = new GetConflictingCodeGroupsHandler(fixture.Db);

        // Filter by MVO "Іванчук М.І." (only row #12 has this MVO on code 10140001):
        // Group 10140001 must appear with ALL 3 sibling rows (#12, #200, #845) so names can be compared side-by-side,
        // while MatchedRowIds identifies row #12 specifically.
        var byMvo = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Mvos: ["іванчук м.і."]));
        var group = Assert.Single(byMvo.Groups);
        Assert.Equal("10140001", group.Code);
        Assert.Equal([12, 200, 845], group.Rows.Select(r => r.RowNumber).ToArray());
        var matchedRowId = Assert.Single(group.MatchedRowIds);
        Assert.Equal(12, group.Rows.Single(r => r.Id == matchedRowId).RowNumber);
        Assert.Equal(1, byMvo.TotalGroupCount);
        Assert.Equal(1, byMvo.TotalConflictingRowCount);
        Assert.Equal(5, byMvo.TotalRejectedCount);

        // Filter by exact row search "#50" -> matches code 10160099 and still returns sibling row #845
        var byRowNum = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Search: "#50"));
        var group50 = Assert.Single(byRowNum.Groups);
        Assert.Equal("10160099", group50.Code);
        Assert.Equal([50, 845], group50.Rows.Select(r => r.RowNumber).ToArray());
        Assert.Equal([50], group50.Rows.Where(r => group50.MatchedRowIds.Contains(r.Id)).Select(r => r.RowNumber).ToArray());

        // Filter by subaccount "1113" (only row #845, which participates in both codes) -> returns both groups
        var bySub = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Subaccounts: ["1113"]));
        Assert.Equal(["10140001", "10160099"], bySub.Groups.Select(g => g.Code).ToArray());
        Assert.All(bySub.Groups, g =>
        {
            var matched = Assert.Single(g.MatchedRowIds);
            Assert.Equal(845, g.Rows.Single(r => r.Id == matched).RowNumber);
        });
    }

    [Fact]
    public async Task PaginatesByConflictGroupsWithoutSplittingRows_AndHandlesOutOfRangePages()
    {
        await using var fixture = await SqliteTestFixture.CreateAsync();
        await SeedConflictScenarioAsync(fixture.Db);

        var handler = new GetConflictingCodeGroupsHandler(fixture.Db);

        var page1 = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Page: 1, PageSize: 1));
        Assert.Equal(2, page1.TotalGroupCount);
        var p1Group = Assert.Single(page1.Groups);
        Assert.Equal("10140001", p1Group.Code);
        Assert.Equal([12, 200, 845], p1Group.Rows.Select(r => r.RowNumber).ToArray());

        var page2 = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Page: 2, PageSize: 1));
        Assert.Equal(2, page2.TotalGroupCount);
        var p2Group = Assert.Single(page2.Groups);
        Assert.Equal("10160099", p2Group.Code);
        Assert.Equal([50, 845], p2Group.Rows.Select(r => r.RowNumber).ToArray());

        var page99 = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Page: 99, PageSize: 1));
        Assert.Empty(page99.Groups);
        Assert.Equal(2, page99.TotalGroupCount);
        Assert.Equal(4, page99.TotalConflictingRowCount);
        Assert.Equal(5, page99.TotalRejectedCount);
    }

    [Fact]
    public async Task Endpoint_ValidatesParameters_BindsRepeatedQueryParams_AndRequiresAuth()
    {
        await using var fixture = await SqliteTestFixture.CreateAsync();
        await SeedConflictScenarioAsync(fixture.Db);
        var handler = new GetConflictingCodeGroupsHandler(fixture.Db);

        Assert.IsType<BadRequest<string>>(
            await RejectedRowsEndpoints.GetConflictingGroupsAsync(null, null, null, 0, 25, handler, CancellationToken.None));
        Assert.IsType<BadRequest<string>>(
            await RejectedRowsEndpoints.GetConflictingGroupsAsync(null, null, null, 1, 101, handler, CancellationToken.None));

        var tooManyMvos = Enumerable.Range(1, RejectedRowsEndpoints.MaxFilterValues + 1)
            .Select(i => $"МВО {i}")
            .ToArray();
        Assert.IsType<BadRequest<string>>(
            await RejectedRowsEndpoints.GetConflictingGroupsAsync(null, tooManyMvos, null, 1, 25, handler, CancellationToken.None));

        var tooManySubaccounts = Enumerable.Range(1, RejectedRowsEndpoints.MaxFilterValues + 1)
            .Select(i => $"10{i:D2}")
            .ToArray();
        Assert.IsType<BadRequest<string>>(
            await RejectedRowsEndpoints.GetConflictingGroupsAsync(null, null, tooManySubaccounts, 1, 25, handler, CancellationToken.None));

        // Authenticated HTTP integration test
        await using var app = await StartTestServerAsync(fixture.Db, authenticated: true);
        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };

        var url = $"/api/rejected-rows/conflicts?mvo={Uri.EscapeDataString("Іванчук М.І.")}&page=1&pageSize=25";
        var httpResponse = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, httpResponse.StatusCode);

        var body = await httpResponse.Content.ReadFromJsonAsync<ConflictingCodeGroupListResponse>();
        Assert.NotNull(body);
        Assert.Equal(1, body.TotalGroupCount);
        var group = Assert.Single(body.Groups);
        Assert.Equal("10140001", group.Code);
        Assert.Equal([12, 200, 845], group.Rows.Select(r => r.RowNumber).ToArray());

        // Unauthenticated HTTP integration test -> 401
        await using var unauthApp = await StartTestServerAsync(fixture.Db, authenticated: false);
        using var unauthClient = new HttpClient { BaseAddress = new Uri(unauthApp.Urls.Single()) };
        var unauthResponse = await unauthClient.GetAsync("/api/rejected-rows/conflicts");
        Assert.Equal(HttpStatusCode.Unauthorized, unauthResponse.StatusCode);
    }

    [Fact]
    public void Queries_TranslateCleanlyForPostgreSql()
    {
        var pgOptions = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=localhost;Database=inventory_pack_test;Username=postgres;Password=postgres")
            .Options;

        using var pgDb = new AppDbContext(pgOptions);
        var handler = new GetConflictingCodeGroupsHandler(pgDb);

        var pairsSql = handler
            .BuildMatchingConflictPairsQuery(new ConflictingCodeGroupsQuery(
                Search: "стіл",
                Mvos: ["Іванчук М.І.", "Косінов С.В."],
                Subaccounts: ["1014"]))
            .ToQueryString();
        Assert.Contains("RejectionIssues", pairsSql, StringComparison.Ordinal);
        Assert.Contains("contains_ignore_case", pairsSql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("equals_ignore_case", pairsSql, StringComparison.OrdinalIgnoreCase);

        var groupRowsSql = handler
            .BuildGroupRowsQuery(["10140001", "10160099"])
            .ToQueryString();
        Assert.Contains("RejectedRowIssues", groupRowsSql, StringComparison.Ordinal);
        Assert.Contains("equals_ignore_case", groupRowsSql, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task MergesCaseAndWhitespaceCodeVariants_AndDefensivelySkipsNullOrWhitespaceConflictCodes()
    {
        await using var fixture = await SqliteTestFixture.CreateAsync();
        var db = fixture.Db;

        var issueLower = new RejectionIssue { Reason = RejectionReason.ConflictingNamesForCode, Code = " ab-1 " };
        var issueUpper = new RejectionIssue { Reason = RejectionReason.ConflictingNamesForCode, Code = "AB-1" };
        var issueNull = new RejectionIssue { Reason = RejectionReason.ConflictingNamesForCode, Code = null };
        var issueBlank = new RejectionIssue { Reason = RejectionReason.ConflictingNamesForCode, Code = "   " };
        db.RejectionIssues.AddRange(issueLower, issueUpper, issueNull, issueBlank);

        var row1 = new RejectedRow
        {
            RowNumber = 1,
            RawText = "Прилад А (ab-1)",
            ParsedName = "Прилад А",
            ParsedCodeCount = 1,
            Mvo = "Іванчук М.І.",
            Subaccount = "1014"
        };
        var row2 = new RejectedRow
        {
            RowNumber = 2,
            RawText = "Прилад Б (AB-1)",
            ParsedName = "Прилад Б",
            ParsedCodeCount = 1,
            Mvo = "Косінов С.В.",
            Subaccount = "1014"
        };
        var row3 = new RejectedRow
        {
            RowNumber = 3,
            RawText = "Без коду конфлікту",
            ParsedName = "Без коду конфлікту",
            ParsedCodeCount = 0,
            Mvo = "Петренко О.В.",
            Subaccount = "1016"
        };
        db.RejectedRows.AddRange(row1, row2, row3);
        await db.SaveChangesAsync();

        db.RejectedRowIssues.AddRange(
            new RejectedRowIssue { RejectedRowId = row1.Id, RejectionIssueId = issueLower.Id },
            new RejectedRowIssue { RejectedRowId = row2.Id, RejectionIssueId = issueUpper.Id },
            new RejectedRowIssue { RejectedRowId = row3.Id, RejectionIssueId = issueNull.Id },
            new RejectedRowIssue { RejectedRowId = row3.Id, RejectionIssueId = issueBlank.Id });
        await db.SaveChangesAsync();

        var handler = new GetConflictingCodeGroupsHandler(db);
        var response = await handler.HandleAsync(new ConflictingCodeGroupsQuery());

        var merged = Assert.Single(response.Groups);
        Assert.Equal("AB-1", merged.Code);
        Assert.Equal([1, 2], merged.Rows.Select(r => r.RowNumber).ToArray());
        Assert.Equal(2, merged.DistinctNameCount);

        // Filtering only row3 (null/whitespace conflict codes) returns empty groups cleanly without throwing
        var nullOnly = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Mvos: ["Петренко О.В."]));
        Assert.Empty(nullOnly.Groups);
        Assert.Equal(0, nullOnly.TotalGroupCount);

        // Filtering non-matching search short-circuits with 0 groups and 0 conflicting rows
        var none = await handler.HandleAsync(new ConflictingCodeGroupsQuery(Search: "неіснуючий_запит"));
        Assert.Empty(none.Groups);
        Assert.Equal(0, none.TotalGroupCount);
        Assert.Equal(0, none.TotalConflictingRowCount);
    }

    private static async Task SeedConflictScenarioAsync(AppDbContext db)
    {
        var conflictCode1 = new RejectionIssue
        {
            Reason = RejectionReason.ConflictingNamesForCode,
            Code = "10140001"
        };
        var conflictCode2 = new RejectionIssue
        {
            Reason = RejectionReason.ConflictingNamesForCode,
            Code = "10160099"
        };
        var noValidCodes = new RejectionIssue
        {
            Reason = RejectionReason.NoValidCodes,
            Code = null
        };

        db.RejectionIssues.AddRange(conflictCode1, conflictCode2, noValidCodes);

        var row12 = new RejectedRow
        {
            RowNumber = 12,
            RawText = "Стіл письмовий (10140001)",
            ParsedName = "Стіл письмовий",
            ParsedCodeCount = 1,
            Mvo = "Іванчук М.І.",
            Subaccount = "1014",
            Quantity = 1m,
            Unit = "шт"
        };
        var row50 = new RejectedRow
        {
            RowNumber = 50,
            RawText = "Шафа металева (10160099)",
            ParsedName = null,
            ParsedCodeCount = 1,
            Mvo = "Косінов С.В.",
            Subaccount = "1016",
            Quantity = 2m,
            Unit = "шт"
        };
        var row99 = new RejectedRow
        {
            RowNumber = 99,
            RawText = "Без інвентарного коду",
            ParsedName = "Без інвентарного коду",
            ParsedCodeCount = 0,
            Mvo = "Петренко О.В.",
            Subaccount = "1014",
            Quantity = 1m,
            Unit = "шт"
        };
        var row200 = new RejectedRow
        {
            RowNumber = 200,
            RawText = "стіл письмовий (10140001)",
            ParsedName = "стіл письмовий",
            ParsedCodeCount = 1,
            Mvo = "Косінов С.В.",
            Subaccount = "1014",
            Quantity = 1m,
            Unit = "шт"
        };
        var row845 = new RejectedRow
        {
            RowNumber = 845,
            RawText = "Стіл комп'ютерний (10140001, 10160099)",
            ParsedName = "Стіл комп'ютерний",
            ParsedCodeCount = 2,
            Mvo = "Петренко О.В.",
            Subaccount = "1113",
            Quantity = 2m,
            Unit = "шт"
        };

        db.RejectedRows.AddRange(row12, row50, row99, row200, row845);
        await db.SaveChangesAsync();

        db.RejectedRowIssues.AddRange(
            new RejectedRowIssue { RejectedRowId = row12.Id, RejectionIssueId = conflictCode1.Id },
            new RejectedRowIssue { RejectedRowId = row200.Id, RejectionIssueId = conflictCode1.Id },
            new RejectedRowIssue { RejectedRowId = row845.Id, RejectionIssueId = conflictCode1.Id },
            new RejectedRowIssue { RejectedRowId = row50.Id, RejectionIssueId = conflictCode2.Id },
            new RejectedRowIssue { RejectedRowId = row845.Id, RejectionIssueId = conflictCode2.Id },
            new RejectedRowIssue { RejectedRowId = row99.Id, RejectionIssueId = noValidCodes.Id });

        await db.SaveChangesAsync();
    }

    private static async Task<WebApplication> StartTestServerAsync(AppDbContext db, bool authenticated)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();

        builder.Services.AddSingleton(db);
        builder.Services.AddScoped<GetRejectedRowsHandler>();
        builder.Services.AddScoped<GetConflictingCodeGroupsHandler>();
        builder.Services.AddScoped<GetRejectedRowHandler>();
        builder.Services.AddScoped<GetRejectedRowMvosHandler>();
        builder.Services.AddScoped<GetRejectedRowSubaccountsHandler>();

        var scheme = authenticated ? TestAuthHandler.SchemeName : UnauthenticatedTestAuthHandler.SchemeName;
        var authBuilder = builder.Services.AddAuthentication(scheme);
        if (authenticated)
        {
            authBuilder.AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(scheme, null);
        }
        else
        {
            authBuilder.AddScheme<AuthenticationSchemeOptions, UnauthenticatedTestAuthHandler>(scheme, null);
        }

        builder.Services.AddAuthorization();

        var app = builder.Build();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapRejectedRowsEndpoints();
        await app.StartAsync();
        return app;
    }

    private sealed class TestAuthHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        public const string SchemeName = "Test";

        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, "test")], SchemeName);
            var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName);
            return Task.FromResult(AuthenticateResult.Success(ticket));
        }
    }

    private sealed class UnauthenticatedTestAuthHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        public const string SchemeName = "UnauthenticatedTest";

        protected override Task<AuthenticateResult> HandleAuthenticateAsync() =>
            Task.FromResult(AuthenticateResult.NoResult());
    }

    private sealed class SqliteTestFixture : IAsyncDisposable
    {
        private readonly SqliteConnection _connection;

        public AppDbContext Db { get; }

        private SqliteTestFixture(SqliteConnection connection, AppDbContext db)
        {
            _connection = connection;
            Db = db;
        }

        public static async Task<SqliteTestFixture> CreateAsync()
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();

            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseSqlite(connection)
                .Options;

            var db = new AppDbContext(options);
            await db.Database.EnsureCreatedAsync();

            return new SqliteTestFixture(connection, db);
        }

        public async ValueTask DisposeAsync()
        {
            await Db.DisposeAsync();
            await _connection.DisposeAsync();
        }
    }
}
