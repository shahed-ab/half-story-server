import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server, Socket } from "socket.io";

const PORT = Number(process.env.PORT) || 4000;
const CORS_ORIGIN = Array.from(
  new Set([
    "http://localhost:3000",
    ...(process.env.CLIENT_URL || "")
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean),
  ])
);

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));

app.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ["GET", "POST"],
  },
});

const waitingQueue: Socket[] = [];
const socketRooms = new Map<string, string>();
const partners = new Map<string, Socket>();

function removeFromQueue(socket: Socket): void {
  const index = waitingQueue.indexOf(socket);
  if (index !== -1) {
    waitingQueue.splice(index, 1);
  }
}

function leaveCurrentRoom(socket: Socket): void {
  const roomId = socketRooms.get(socket.id);
  if (!roomId) return;

  const partner = partners.get(socket.id);
  socket.leave(roomId);
  socketRooms.delete(socket.id);
  partners.delete(socket.id);

  if (partner) {
    partner.leave(roomId);
    socketRooms.delete(partner.id);
    partners.delete(partner.id);
    partner.emit("partner_left");
  }
}

function pairOrEnqueue(socket: Socket): void {
  removeFromQueue(socket);
  leaveCurrentRoom(socket);

  while (waitingQueue.length > 0) {
    const partner = waitingQueue.shift()!;
    if (!partner.connected || partner.id === socket.id) {
      continue;
    }

    const roomId = `room_${partner.id}_${socket.id}_${Date.now()}`;
    partner.join(roomId);
    socket.join(roomId);

    socketRooms.set(partner.id, roomId);
    socketRooms.set(socket.id, roomId);
    partners.set(partner.id, socket);
    partners.set(socket.id, partner);

    partner.emit("matched");
    socket.emit("matched");
    return;
  }

  waitingQueue.push(socket);
  socket.emit("waiting");
}

io.on("connection", (socket: Socket) => {
  socket.on("find_partner", () => {
    pairOrEnqueue(socket);
  });

  socket.on("message", (text: unknown) => {
    const roomId = socketRooms.get(socket.id);
    if (!roomId || typeof text !== "string" || text.trim().length === 0) return;
    socket.to(roomId).emit("message", text);
  });

  socket.on("typing", (isTyping: unknown) => {
    const roomId = socketRooms.get(socket.id);
    if (!roomId || typeof isTyping !== "boolean") return;
    socket.to(roomId).emit("partner_typing", isTyping);
  });

  socket.on("leave", () => {
    removeFromQueue(socket);
    leaveCurrentRoom(socket);
  });

  socket.on("next", () => {
    pairOrEnqueue(socket);
  });

  socket.on("disconnect", () => {
    removeFromQueue(socket);
    leaveCurrentRoom(socket);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
