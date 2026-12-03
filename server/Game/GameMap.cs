namespace Rimal.Server.Game;

/// <summary>Tile kinds on the starter map. The numeric value is sent to clients.</summary>
public enum Tile : byte
{
    Sand = 0,   // walkable
    Water = 1,  // blocked
    Palm = 2,   // blocked
    Rock = 3,   // blocked
}

public sealed class GameMap
{
    public int Width { get; }
    public int Height { get; }
    private readonly Tile[] _tiles;

    public GameMap(int width, int height)
    {
        Width = width;
        Height = height;
        _tiles = new Tile[width * height];
    }

    public Tile this[int x, int y]
    {
        get => _tiles[y * Width + x];
        set => _tiles[y * Width + x] = value;
    }

    public bool InBounds(int x, int y) => x >= 0 && y >= 0 && x < Width && y < Height;

    public bool Walkable(int x, int y) => InBounds(x, y) && this[x, y] == Tile.Sand;

    /// <summary>Compact rows for the wire: '.' sand, '~' water, 'T' palm, 'R' rock.</summary>
    public string[] ToRows()
    {
        var rows = new string[Height];
        for (int y = 0; y < Height; y++)
        {
            var chars = new char[Width];
            for (int x = 0; x < Width; x++)
                chars[x] = this[x, y] switch
                {
                    Tile.Water => '~',
                    Tile.Palm => 'T',
                    Tile.Rock => 'R',
                    _ => '.',
                };
            rows[y] = new string(chars);
        }
        return rows;
    }
}

public static class MapBuilder
{
    /// <summary>
    /// Builds the starter map, "Oasis of Rimal": a desert plain with a pond,
    /// scattered palms and rocks, and a rock border. Deterministic seed so the
    /// map is identical on every start; a clear square around the spawn point
    /// is kept free of obstacles.
    /// </summary>
    public static GameMap BuildStarter()
    {
        const int w = 60, h = 40;
        var map = new GameMap(w, h);
        var rng = new Random(20261203);

        for (int x = 0; x < w; x++)
        {
            map[x, 0] = Tile.Rock;
            map[x, h - 1] = Tile.Rock;
        }
        for (int y = 0; y < h; y++)
        {
            map[0, y] = Tile.Rock;
            map[w - 1, y] = Tile.Rock;
        }

        // Pond (an oval of water) east of spawn.
        int pcx = 40, pcy = 13, prx = 6, pry = 4;
        for (int y = pcy - pry; y <= pcy + pry; y++)
            for (int x = pcx - prx; x <= pcx + prx; x++)
            {
                double dx = (x - pcx) / (double)prx, dy = (y - pcy) / (double)pry;
                if (dx * dx + dy * dy <= 1.0 && map.InBounds(x, y))
                    map[x, y] = Tile.Water;
            }

        int cx = w / 2, cy = h / 2;
        for (int y = 1; y < h - 1; y++)
            for (int x = 1; x < w - 1; x++)
            {
                if (map[x, y] != Tile.Sand) continue;
                if (Math.Abs(x - cx) <= 5 && Math.Abs(y - cy) <= 5) continue; // spawn clearing
                double r = rng.NextDouble();
                if (r < 0.045) map[x, y] = Tile.Palm;
                else if (r < 0.075) map[x, y] = Tile.Rock;
            }

        // Arena clearing (south-west corner): kept free of obstacles.
        for (int y = 31; y <= 38; y++)
            for (int x = 2; x <= 11; x++)
                map[x, y] = Tile.Sand;

        return map;
    }
}
