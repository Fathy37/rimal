using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Rimal.Server.Data;
using Rimal.Server.Game;

namespace Rimal.Server.Net;

/// <summary>
/// One HttpListener serves the static web client and upgrades /ws to a
/// WebSocket game connection. The world runs on its own loop thread.
/// </summary>
public sealed class GameServer
{
    private readonly string _webRoot;
    private readonly SaveStore _store;
    private readonly World _world = new();
    private readonly DummyTarget _dummy;
    private readonly List<WsSession> _sessions = new();
    private readonly object _sessionsGate = new();
    private int _nextPlayerId = 1;

    public GameServer(string webRoot, SaveStore store, string dataDir)
    {
        _webRoot = webRoot;
        _store = store;
        _dummy = new DummyTarget(dataDir);
    }

    public int AllocatePlayerId() => Interlocked.Increment(ref _nextPlayerId) - 1;

    public async Task RunAsync(int port, bool publicBind = false)
    {
        using var cts = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

        var listener = new HttpListener();
        listener.Prefixes.Add(publicBind ? $"http://+:{port}/" : $"http://localhost:{port}/");
        listener.Start();

        var worldTask = _world.RunLoopAsync(cts.Token);

        try
        {
            while (!cts.IsCancellationRequested)
            {
                HttpListenerContext ctx;
                try
                {
                    ctx = await listener.GetContextAsync().WaitAsync(cts.Token);
                }
                catch (OperationCanceledException) { break; }
                catch (HttpListenerException) { break; }
                _ = HandleAsync(ctx);
            }
        }
        finally
        {
            cts.Cancel();
            listener.Stop();
            try { await worldTask; } catch (OperationCanceledException) { }
        }
    }

    private async Task HandleAsync(HttpListenerContext ctx)
    {
        try
        {
            if (ctx.Request.IsWebSocketRequest && ctx.Request.Url?.AbsolutePath == "/ws")
            {
                var wsCtx = await ctx.AcceptWebSocketAsync(null);
                var session = new WsSession(this, _world, _store, wsCtx.WebSocket);
                lock (_sessionsGate) _sessions.Add(session);
                try
                {
                    await session.RunAsync();
                }
                finally
                {
                    lock (_sessionsGate) _sessions.Remove(session);
                    _world.Leave(session);
                }
                return;
            }
            if ((ctx.Request.Url?.AbsolutePath ?? "").StartsWith("/api/"))
            {
                await HandleApiAsync(ctx);
                return;
            }
            ServeStatic(ctx);
        }
        catch (Exception ex)
        {
            Console.WriteLine($"request error: {ex.Message}");
            try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch { }
        }
    }

    private static readonly JsonSerializerOptions ApiJson = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private async Task HandleApiAsync(HttpListenerContext ctx)
    {
        string path = ctx.Request.Url?.AbsolutePath ?? "";
        object? payload = null;
        int status = 200;

        if (path == "/api/dummy" && ctx.Request.HttpMethod == "GET")
        {
            payload = _dummy.State();
        }
        else if (path == "/api/world" && ctx.Request.HttpMethod == "GET")
        {
            payload = new { players = _world.PlayersWire(), serverTime = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
        }
        else if (path == "/api/dummy/hit" && ctx.Request.HttpMethod == "POST")
        {
            payload = _dummy.Hit();
        }
        else
        {
            status = 404;
            payload = new { error = "not found" };
        }

        byte[] body = JsonSerializer.SerializeToUtf8Bytes(payload, ApiJson);
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = "application/json; charset=utf-8";
        ctx.Response.Headers["Cache-Control"] = "no-store";
        ctx.Response.ContentLength64 = body.Length;
        await ctx.Response.OutputStream.WriteAsync(body);
        ctx.Response.Close();
    }

    private static readonly Dictionary<string, string> ContentTypes = new()
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".png"] = "image/png",
        [".svg"] = "image/svg+xml",
        [".ico"] = "image/x-icon",
    };

    private void ServeStatic(HttpListenerContext ctx)
    {
        string urlPath = ctx.Request.Url?.AbsolutePath ?? "/";
        if (urlPath == "/") urlPath = "/index.html";

        // Prevent path escape: resolve and require the result to stay under the web root.
        string full = Path.GetFullPath(Path.Combine(_webRoot, urlPath.TrimStart('/')));
        if (!full.StartsWith(_webRoot, StringComparison.Ordinal) || !File.Exists(full))
        {
            ctx.Response.StatusCode = 404;
            ctx.Response.Close();
            return;
        }

        byte[] body = File.ReadAllBytes(full);
        string ext = Path.GetExtension(full).ToLowerInvariant();
        ctx.Response.ContentType = ContentTypes.TryGetValue(ext, out var ct) ? ct : "application/octet-stream";
        ctx.Response.ContentLength64 = body.Length;
        ctx.Response.OutputStream.Write(body, 0, body.Length);
        ctx.Response.Close();
    }
}

public static class WebRootLocator
{
    /// <summary>
    /// Finds the client-web directory: the RIMAL_WEBROOT env var wins, then we
    /// walk up from the working directory and from the executable directory.
    /// </summary>
    public static string Find()
    {
        string? env = Environment.GetEnvironmentVariable("RIMAL_WEBROOT");
        if (!string.IsNullOrEmpty(env) && File.Exists(Path.Combine(env, "index.html")))
            return Path.GetFullPath(env);

        foreach (string start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
        {
            var dir = new DirectoryInfo(start);
            while (dir != null)
            {
                string candidate = Path.Combine(dir.FullName, "client-web");
                if (File.Exists(Path.Combine(candidate, "index.html")))
                    return Path.GetFullPath(candidate);
                dir = dir.Parent;
            }
        }
        throw new InvalidOperationException("client-web/index.html not found. Run from the repo folder or set RIMAL_WEBROOT.");
    }
}
