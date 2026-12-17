# adda.

Multiplayer versions of the games you play out loud with friends: **Atlas, Word Chain, RTS, Antakshari, Name Place Animal Thing, Chinese Whisper and Heads Up**.

## Run it locally

```bash
npm install
npm start           # http://localhost:3000
npm test            # simulates 4–11 players through every game
```

Open two browser windows (or a normal and an incognito one) to play against yourself.

## Rooms

| Room type | Normal games | Team games (Heads Up) |
|---|---|---|
| 💬 Text | up to 15 | up to 20 |
| 🎙️ Voice | up to 10 | up to 20 |

- The person who creates a room is the host 👑. They pick the game, change the settings and start the game. If they leave, someone else becomes host.
- Share the 4-letter code or the invite link (`/?room=ABCD`).
- If you refresh or lose connection you rejoin as the same player. After 45 s away you're removed.

## Games: text vs voice

| Game | Text room | Voice room |
|---|---|---|
| Atlas | Type a place. Known places (countries, capitals, Indian states/cities, etc.) are accepted instantly; others go to a quick 👍/👎 vote | Say it aloud, optionally type it so the next letter is tracked; others vote |
| Word Chain | Word starting with the last letter; others can 👎 | Same, spoken |
| RTS | Related word, auto-blocks R/T/S starts and repeats; others vote on "related" | Same, spoken |
| Antakshari | Type the song's title/first line | Sing it! |
| Name Place Animal Thing | Same in both: type answers, STOP gives everyone 5 s, then a review where majority 👎 strikes an answer. 10 points unique, 5 shared | |
| Chinese Whisper | The message flashes for a few seconds, then you retype it from memory | You hear the previous player's recording **once**, then record yours. Your call mic is auto-paused so nobody overhears |
| Heads Up | Teammates type clues (the word is blocked in clues and in chat); the guesser types guesses | Teammates talk and tap ✅ Correct / ⏭ Pass |

Edit the word lists in `server/data/words.js` (Heads Up decks, whisper phrases, RTS starters) and `server/data/places.js` (Atlas places).

## Deploy (free)

Any Node host that supports WebSockets works. You need **one** server instance, because rooms live in memory.

**Render:** push this folder to GitHub → New → Web Service → pick the repo → Build `npm install`, Start `npm start`. Done.
**Railway:** New Project → Deploy from GitHub → it detects `npm start` automatically.

Voice and mic recording need **HTTPS**, which both hosts give you. They also work on `localhost`.

## Voice notes

Voice is peer-to-peer WebRTC (a "mesh"): everyone connects to everyone, and the server only relays the handshake. That keeps hosting free and works well up to ~10 people. Two caveats:

1. **Some networks (strict office/college Wi-Fi, some mobile carriers) block direct connections.** Add a TURN server to `ICE` in `public/voice.js` to fix this. Free options are Metered.ca's free tier or Cloudflare Calls TURN.
2. **For 15–20 people in voice**, a mesh gets heavy. The upgrade path is an SFU such as LiveKit (has a free cloud tier). Replace `public/voice.js` with their client; game code doesn't change.

## Project layout

```
server/index.js        rooms, chat, limits, voice signaling
server/games/*.js      one file per game engine (chain.js covers Atlas/Word Chain/RTS/Antakshari)
server/data/*.js       word lists
public/                index.html, style.css, app.js (UI), voice.js (WebRTC)
test/simulate.js       end-to-end test with fake players
```

## Adding a game

1. Create `server/games/yourgame.js` extending `BaseGame`: implement `handle(pid, action, data)` and `view(pid)`.
2. Register it in `GAMES` in `server/index.js` (`team: true` lets it use the 20-player limit).
3. Add a card in `GAME_INFO` and a `renderYourGame(g)` in `public/app.js`.

Good next ones: Dumb Charades (can reuse Heads Up, with a video call), Raja Mantri Chor Sipahi, Bluff, Pictionary.
