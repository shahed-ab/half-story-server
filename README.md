# Half Story — Server

The real-time matchmaking and message-relay backend for **Half Story**, an anonymous 1-on-1 stranger chat app. Built with Express, Socket.IO, Node.js, and TypeScript—messages live strictly in transit with zero database persistence.

## Highlights

- **Deterministic FIFO matchmaking:** Pairs the longest-waiting connected socket automatically while skipping stale or self references.
- **O(1) room & partner management:** Tracks active chats with `socketRooms` and `partners` `Map`s for constant-time routing and clean teardown.
- **Zero-persistence privacy:** Messages and typing indicators are relayed directly to the paired Socket.IO room and never written to disk or a database.
- **Defensive cleanup:** Guarantees queue removal, room teardown, and `partner_left` notification on `leave`, `next`, and unexpected `disconnect`.
- **Deployment-ready config:** Reads `PORT` and comma-separated `CORS_ORIGIN` from environment variables and exposes a `GET /` health-check endpoint.

## Tech Stack

- **Runtime:** Node.js (TypeScript compiled to CommonJS in `dist/`)
- **HTTP Server:** Express 5 + `cors`
- **Real-time:** Socket.IO 4
- **Dev Tooling:** `tsx watch`, TypeScript

## Architecture

```mermaid
flowchart LR
    A["Client A"] <-->|"WebSocket (Socket.IO)"| S["Half Story Server"]
    B["Client B"] <-->|"WebSocket (Socket.IO)"| S
    S --> Q["waitingQueue (FIFO)"]
    S --> R["socketRooms & partners Maps"]
```

1. When a client emits `find_partner` or `next`, `pairOrEnqueue` cleans up any prior queue entry or room.
2. If another connected client is waiting, both are popped/paired into a unique Socket.IO room (`room_<idA>_<idB>_<timestamp>`) and receive `matched`.
3. Otherwise, the client joins `waitingQueue` and receives `waiting`.
4. `message` and `typing` events are validated and broadcast only to the partner in the same room via `socket.to(roomId).emit(...)`.
5. On `leave`, `next`, or `disconnect`, the room is torn down and the remaining partner immediately receives `partner_left`.

## Socket.IO Event Contract

### Client → Server

| Event | Payload | Behavior |
| :--- | :--- | :--- |
| `find_partner` | — | Enters the queue or pairs immediately with the next waiting user |
| `message` | `string` | Rejects non-string or whitespace-only payloads; relays text to partner |
| `typing` | `boolean` | Rejects non-boolean payloads; relays as `partner_typing` to partner |
| `next` | — | Leaves current room (notifying partner) and re-enters matchmaking |
| `leave` | — | Removes socket from queue and tears down active room if paired |
| `disconnect` | — | Runs the same cleanup as `leave` when a socket closes |

### Server → Client

| Event | Payload | Description |
| :--- | :--- | :--- |
| `waiting` | — | Client is queued and waiting for a match |
| `matched` | — | Client has been paired in a private room |
| `message` | `string` | Incoming text message from the partner |
| `partner_typing` | `boolean` | Partner's current typing state |
| `partner_left` | — | Partner disconnected, left, or clicked next |

### HTTP Endpoints

| Method | Path | Response | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | `200 { "status": "ok" }` | Health check for hosting platforms |

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | Port the HTTP and Socket.IO server listens on |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed frontend origin(s); supports comma-separated values |

## Getting Started

### Prerequisites

- Node.js 20+

### Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Run in development (auto-reloads on file changes):

   ```bash
   npm run dev
   ```

3. Verify the server is healthy:

   ```bash
   curl http://localhost:4000
   # {"status":"ok"}
   ```

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start development server with `tsx watch src/index.ts` |
| `npm run build` | Compile TypeScript (`src/`) to JavaScript (`dist/`) |
| `npm start` | Run compiled production build (`node dist/index.js`) |

## Deployment

Deploy as a persistent Node.js service on **Railway**, **Render**, or **Fly.io**:

- **Build command:** `npm run build`
- **Start command:** `npm start`
- **Environment variables:**
  - `CORS_ORIGIN`: your deployed frontend URL (e.g. `https://your-app.vercel.app`)
  - `PORT`: usually injected automatically by the platform

> **Why not Vercel?** Vercel Functions are serverless and ephemeral—they do not support long-lived Socket.IO WebSocket servers or shared in-memory queues across invocations.

## Scaling & Production Roadmap

A single Node.js instance easily handles hundreds of concurrent rooms in memory. To scale further for public production traffic:

- **Horizontal scaling:** Back the queue and Socket.IO pub/sub with **Redis** (`@socket.io/redis-adapter`) so multiple instances share matchmaking and rooms.
- **Anti-rematching:** Track `lastPartnerId` per socket to avoid pairing the same two users immediately after `next`.
- **Abuse protection:** Add per-socket rate limiting, max message length enforcement, and basic report/block hooks.
- **Resilience:** Grace periods for brief mobile network drops and structured logging/metrics (active users, match wait time).
