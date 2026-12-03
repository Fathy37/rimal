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
- Character creation: name + class; one character per account
- Three classes with real, felt differences (see the table below)
- One starting map, "Oasis of Rimal" (60x40 tiles, desert, pond, palms, rocks)
- Real-time movement with server-side validation (walkability, per-class speed)
- Combat: attacks + a class skill, mobs fight back and chase, player death and respawn
- Inventory: mobs drop pelts and healing herbs; coins on every kill; saved between sessions
- Pixel-art graphics and music/SFX from the Ninja Adventure Asset Pack (CC0, see CREDITS.md)
- Touch controls for phones (virtual joystick + buttons) alongside keyboard/mouse
- Multiplayer: everyone on the server sees each other move and fight; simple chat
- The client is served by the server itself — one process, nothing else to install

## الكلاسات (Classes)

الفرق بين الكلاسات محسوس في اللعب: صحة، سرعة حركة، مدى، ضرر، ومهارة مختلفة تماماً.

| | السيّاف | الرامي | العارف |
|---|---|---|---|
| الصحة (مستوى ١) | 150 ❤ | 110 ❤ | 85 ❤ |
| سرعة الحركة | بطيء (190ms/خطوة) | الأسرع (135ms/خطوة) | متوسط (170ms/خطوة) |
| مدى الضربة | قريب جداً (1.8) | بعيد جداً (5.5) | متوسط (4.5) |
| ضرر الضربة | 10–16 | 6–9 | 7–11 |
| سرعة الضرب | كل 0.9 ث | كل 0.8 ث (الأسرع) | كل 1.1 ث |
| المهارة | ضربة قوية: ضرر ×2.5 من قريب | سهم نافذ: ضرر ×2.0 من مدى 7 | جمرة: ضرر ×2.2 **ويعالج نفسه بمقدار الضرر** |
| أسلوب اللعب | تانك قريب يتحمل ويضرب بقوة | رامي سريع يضرب من بعيد ويجري | ساحر هجومي بيعالج نفسه أثناء القتال |

كل كلاس يكسب +20 نقطة صحة مع كل مستوى. الأرقام دي محسوبة على السيرفر (مش على
جهاز اللاعب)، فمستحيل حد يغشّها من الكلاينت.

## What is deliberately missing (next steps)

- Quests, NPCs, more maps and mob kinds
- Parties, trading, PvP (الأرينا والبطولات)
- More item types and equipment (اللبس والمظهر)

## أوتو كومبات والتطور

- زرار «أوتو» (أو حرف Z): الشخصية بتجري على أقرب وحش وتضربه لوحدها، وأي حركة أو ضربة منك بتوقف الأوتو فوراً وترجعلك التحكم.
- التطور مفتوح من مستوى 1 لحد 50+: كل مستوى محتاج `المستوى × 100` خبرة، وبيكسب +20 صحة و+2 ضرر.

## Architecture

```
server/            C# .NET 8, no external packages
  Net/             HttpListener: static files + WebSocket /ws, session handling
  Game/            world tick loop, map, movement/combat rules
  Data/            JSON-file accounts (salted SHA-256 passwords)
client-web/        the 2D client (canvas + WebSocket), no build step
  assets/theme.json  ALL visuals: tileset coordinates, sprite sheets, audio paths
  assets/na/         Ninja Adventure Asset Pack (Pixel-boy, CC0 — see CREDITS.md)
tools/smoke/       end-to-end test client (registers, plays, fights, chats)
```

Protocol: JSON messages over WebSocket. Server is authoritative: clients send
intents (`move`, `attack`), the server validates and broadcasts snapshots.

## Swapping the art later

Every visual and sound comes from `client-web/assets/theme.json`: which sprite
sheet, which tile coordinates, which audio file. Replace the files or edit the
JSON and the whole look changes — no game code changes needed.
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

## الأرينا (PvP)

- زرار «أرينا» (أو حرف X): دخول قائمة الانتظار. أول ما لاعب تاني ينضم، الماتش يبدأ 1 ضد 1 في ساحة مخصصة جنوب غرب الماب.
- الاتنين بيتنقلوا للساحة بصحة كاملة. اللي يوصل بخصمه للصفر يكسب ٣ نقاط أرينا (بتتحفظ مع الشخصية). مفيش موت حقيقي: الخسران بيرجع بصحة كاملة من غير خسارة حاجة.
- الماتش له مهلة ٩٠ ثانية، بعدها تعادل. الانسحاب أو قفل اللعبة = فوز للتاني.
- الوحوش مش بتستهدف اللاعبين جوه الماتش، والأوتو كومبات بيستهدف المنافس تلقائياً جوه الأرينا.
- رصيد النقاط ظاهر في شريط الحالة وفي الشنطة.

## المكتبات والأصول الخارجية

| المكوّن | الوظيفة | الرخصة |
|---|---|---|
| Ninja Adventure Asset Pack (Pixel-boy) | رسومات الخريطة والشخصيات والوحوش والأصوات | CC0 (assets/na/LICENSE.txt) |
| بورتريهات الشخصيات | صور الكلاسات في اختيار الشخصية والشنطة | مولّدة خصيصاً للمشروع (أصلية) |

السيرفر والكلاينت بدون أي مكتبات خارجية: .NET 8 فقط، وكلاينت JS خالص من غير build step.

## Art / الأصول الفنية

- `client-web/assets/art/` — Original painterly art generated exclusively for Rimal
  (desert tiles, character and monster sprites, UI frames, login background).
  Created for this project; not from any other game. All rights reserved to the project owner.
- `client-web/assets/na/` — Ninja Adventure Asset Pack by Pixel-boy, CC0
  (license: `assets/na/LICENSE.txt`) — legacy placeholder art, being phased out.
- Portraits in `assets/` — original, generated for Rimal.

## Persistence / التخزين الدائم

Accounts, characters, inventory and arena points are stored in a free-tier Neon Postgres
database (1 GB storage, scales to zero when idle, no card required) through Neon's
SQL-over-HTTPS endpoint — no new libraries, just .NET's built-in HttpClient.
Set env var `RIMAL_DBURL` to the Neon connection string; without it the server falls
back to a local JSON file (accounts.json) as before.
