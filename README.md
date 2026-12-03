# رمال — Rimal

لعبة MMORPG أصلية (من الصفر، من غير أي كود أو رسومات من أي لعبة تانية).

An original MMORPG written from zero: a C# (.NET 8) server and a minimal 2D
web client. Everything here — code, map, names, monsters, items — is original.

## التشغيل على جهازك (٥ دقايق)

1. نزّل .NET 8 SDK المجاني من مايكروسوفت: https://dot.net/download
   (دوس "Download .NET SDK x64" وثبّته زي أي برنامج)
2. نزّل الكود: من صفحة الريبو دوس Code ثم Download ZIP، وفك الضغط
3. افتح Terminal أو CMD جوا فولدر اللعبة واكتب:

   ```
   dotnet run --project server
   ```

4. افتح المتصفح على: http://localhost:8080
5. اعمل حساب، اعمل شخصية، وابدأ اللعب.

عشان صاحبك يلعب معاك من نفس الشبكة، شغّل:
`dotnet run --project server -- --port 8080` وهو يفتح عنوان جهازك بدل localhost.

## What's in this slice

- Account register / login (salted-hash passwords, JSON file storage)
- Character creation: name + class (Blade, Hunter, Mystic); one character per account
- One starting map, "Oasis of Rimal" (60x40 tiles, desert, pond, palms, rocks)
- Real-time movement with server-side validation (walkability, step cooldown)
- Combat: attack a wandering "Sand Pup", damage numbers, XP and level-ups
- Multiplayer: everyone on the server sees each other move and fight; simple chat
- The client is served by the server itself — one process, nothing else to install

## What is deliberately missing (next steps)

- Skills / abilities per class (classes differ only in color for now)
- Mobs do not fight back; no player death
- Inventory, items, quests, NPCs, more maps
- Sprite art: everything is flat colors from `client-web/assets/theme.json`

## Architecture

```
server/            C# .NET 8, no external packages
  Net/             HttpListener: static files + WebSocket /ws, session handling
  Game/            world tick loop, map, movement/combat rules
  Data/            JSON-file accounts (salted SHA-256 passwords)
client-web/        the 2D client (canvas + WebSocket), no build step
  assets/theme.json  ALL visuals: tile/entity colors and future sprite paths
tools/smoke/       end-to-end test client (registers, plays, fights, chats)
```

Protocol: JSON messages over WebSocket. Server is authoritative: clients send
intents (`move`, `attack`), the server validates and broadcasts snapshots.

## Swapping the art later

Every visual comes from `client-web/assets/theme.json`. Change colors there, or
drop PNG sprites into `client-web/assets/` and reference them — no game code
changes needed. The map is generated in `server/Game/GameMap.cs` and is also
independent of rendering.

## Tests

Start the server, then in a second terminal:

```
dotnet run --project tools/smoke
```

It plays the game like a real client: register, login, create a character,
enter, move, fight a mob to death, earn XP, and chat. Prints PASS/FAIL per step.

## License

MIT (see LICENSE). The game, its code and its content are original work.
