using InventoryPack.Data;
using InventoryPack.Endpoints;
using InventoryPack.Features.Assets;
using InventoryPack.Features.Assets.Handlers;
using InventoryPack.Features.Assets.Import;
using InventoryPack.Features.Assets.Import.Excel;
using InventoryPack.Features.Auth;
using InventoryPack.Features.Inventory;
using InventoryPack.Features.LedgerEntries;
using InventoryPack.Features.LedgerEntries.Handlers;
using InventoryPack.Features.RejectedRows;
using InventoryPack.Features.RejectedRows.Handlers;
using InventoryPack.Features.Reports;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

builder.Services.AddOpenApi();
builder.Services.AddApplicationDatabase(builder.Configuration);
builder.Services.AddAppAuth(builder.Environment);

builder.Services.AddKeyedSingleton<IAssetImporter, ExcelAssetImporter>(".xlsx");
builder.Services.AddScoped<ImportAssetsHandler>();
builder.Services.AddScoped<RegisterAssetsHandler>();
builder.Services.AddScoped<UpdatePrintConfirmationHandler>();
builder.Services.AddScoped<GetLedgerEntriesHandler>();
builder.Services.AddScoped<GetLedgerEntryHandler>();
builder.Services.AddScoped<GetMvosHandler>();
builder.Services.AddScoped<GetSubaccountsHandler>();
builder.Services.AddScoped<GetRejectedRowsHandler>();
builder.Services.AddScoped<GetConflictingCodeGroupsHandler>();
builder.Services.AddScoped<GetRejectedRowHandler>();
builder.Services.AddScoped<GetRejectedRowMvosHandler>();
builder.Services.AddScoped<GetRejectedRowSubaccountsHandler>();
builder.Services.AddInventoryFeature();
builder.Services.AddReportsFeature();

var app = builder.Build();

app.UseForwardedHeaders();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapHealthEndpoints();
}
else
{
    app.UseHttpsRedirection();
}

await app.InitializeDatabaseAsync();

app.UseDefaultFiles();
app.UseStaticFiles();

app.UseAuthentication();
if (app.Environment.IsDevelopment())
{
    app.UseMiddleware<DevBypassAuthMiddleware>();
}

app.UseAuthorization();

app.MapAuthEndpoints();

var protectedApi = app.MapGroup("").RequireAuthorization();
protectedApi.MapAssetsEndpoints();
protectedApi.MapLedgerEntriesEndpoints();
protectedApi.MapRejectedRowsEndpoints();
protectedApi.MapInventoryEndpoints();
protectedApi.MapReportsEndpoints();

app.Map("/api/{**slug}", () => Results.NotFound());
app.MapFallbackToFile("index.html");

app.Run();
