using Rimal.Server.Data;
using Rimal.Server.Net;

// Rimal - an original MMORPG slice.
// One process serves the web client (HTTP) and the game (WebSocket on /ws).
// Hosting: when the PORT env var is set (Railway, Render, etc.) the server
// binds all interfaces; locally it binds localhost only.

int port = 8080;
bool publicBind = false;

string? envPort = Environment.GetEnvironmentVariable("PORT");
if (!string.IsNullOrEmpty(envPort) && int.TryParse(envPort, out int ep) && ep > 0)
{
    port = ep;
    publicBind = true;
}
for (int i = 0; i < args.Length - 1; i++)
{
    if (args[i] == "--port" && int.TryParse(args[i + 1], out int p) && p > 0 && p < 65536)
        port = p;
    if (args[i] == "--public")
        publicBind = true;
}

string webRoot = WebRootLocator.Find();
string dataDir = Environment.GetEnvironmentVariable("RIMAL_DATA")
    ?? Path.Combine(Directory.GetCurrentDirectory(), "data");

var store = new SaveStore(Path.Combine(dataDir, "accounts.json"));
var server = new GameServer(webRoot, store, dataDir);

Console.WriteLine($"Rimal server");
Console.WriteLine($"  web root : {webRoot}");
Console.WriteLine($"  data dir : {dataDir}");
Console.WriteLine($"  binding  : {(publicBind ? "0.0.0.0" : "localhost")}:{port}");
if (!publicBind) Console.WriteLine($"  play at  : http://localhost:{port}/");
Console.WriteLine("Ctrl+C to stop.");

await server.RunAsync(port, publicBind);
