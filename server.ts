import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";

async function startServer() {
  const app = express();
  const server = createServer(app);
  const io = new Server(server, {
    maxHttpBufferSize: 1e7 // 10MB
  });
  const PORT = 3000;

  // Socket.io logic
  const users: Record<string, { username: string, roomId: string, dp: string | null }> = {};
  const lastSeen: Record<string, number> = {};
  const userDps: Record<string, string | null> = {}; // Store DPs by username
  const roomMessages: Record<string, any[]> = {}; // Message history
  const roomParticipants: Record<string, Set<string>> = {}; // Track everyone who joined a room

  io.on("connection", (socket) => {
    console.log("a user connected");

    socket.on("join-room", ({ roomId, username, dp }) => {
      const room = io.sockets.adapter.rooms.get(roomId);
      console.log(`[DEBUG] Room ${roomId} size: ${room?.size || 0}`);

      socket.join(roomId);
      users[socket.id] = { username, roomId, dp: dp || null };
      if (dp) {
         userDps[username] = dp;
      }
      
      if (!roomParticipants[roomId]) {
        roomParticipants[roomId] = new Set();
      }
      roomParticipants[roomId].add(username);
      
      console.log(`[DEBUG] User ${username} (socket: ${socket.id}) joined room: ${roomId}`);

      // Send history
      if (roomMessages[roomId]) {
        console.log(`[DEBUG] Sending history to ${username} for room ${roomId}:`, roomMessages[roomId].length, 'messages');
        socket.emit("chat-history", roomMessages[roomId]);
      } else {
        console.log(`[DEBUG] No history found for room ${roomId}`);
      }
      
      // Inform the new user about ALL existing users in the room (online and offline)
      roomParticipants[roomId].forEach(u => {
        if (u !== username) {
          const isOnline = Object.values(users).some(user => user.username === u && user.roomId === roomId);
          socket.emit("user-status", { 
            username: u, 
            status: isOnline ? "online" : "offline",
            lastSeen: isOnline ? undefined : lastSeen[u],
            dp: userDps[u] || null
          });
        }
      });

      // Inform everyone I'm online
      io.to(roomId).emit("user-status", { username, status: "online", dp: userDps[username] || null });
    });

    // ... (keep sendMessage, message-delivered, message-read, typing, stop-typing)
    
    socket.on("send-message", (data) => {
      console.log(`[DEBUG] Server received message for room ${data.roomId}:`, { ...data, image: data.image ? '[IMAGE DATA]' : undefined });
      if (!roomMessages[data.roomId]) roomMessages[data.roomId] = [];
      roomMessages[data.roomId].push(data);
      io.to(data.roomId).emit("receive-message", data);
    });

    socket.on("message-delivered", (data) => {
      if (roomMessages[data.roomId]) {
         const msg = roomMessages[data.roomId].find(m => m.id === data.id);
         if (msg) msg.status = 'delivered';
      }
      io.to(data.roomId).emit("message-status-update", { id: data.id, status: 'delivered' });
    });

    socket.on("message-read", (data) => {
      if (roomMessages[data.roomId]) {
         const msg = roomMessages[data.roomId].find(m => m.id === data.id);
         if (msg) msg.status = 'read';
      }
      io.to(data.roomId).emit("message-status-update", { id: data.id, status: 'read' });
    });

    socket.on("typing", (data) => {
      io.to(data.roomId).emit("user-typing", data.username);
    });

    socket.on("stop-typing", (data) => {
      io.to(data.roomId).emit("user-stop-typing", data.username);
    });

    socket.on("delete-message", (data) => {
      if (roomMessages[data.roomId]) {
        roomMessages[data.roomId] = roomMessages[data.roomId].filter(m => m.id !== data.id);
      }
      io.to(data.roomId).emit("message-deleted", data.id);
    });

    socket.on("react-message", (data) => {
      if (roomMessages[data.roomId]) {
        const msg = roomMessages[data.roomId].find(m => m.id === data.id);
        if (msg) {
          // If the same reaction is sent, remove it. Otherwise set it.
          if (msg.reaction === data.reaction && data.isToggle) {
             delete msg.reaction;
             io.to(data.roomId).emit("message-reacted", { id: data.id, reaction: null });
          } else {
             msg.reaction = data.reaction;
             io.to(data.roomId).emit("message-reacted", { id: data.id, reaction: data.reaction });
          }
        }
      }
    });

    socket.on("update-profile", (data) => {
      const user = users[socket.id];
      if (user) {
        user.username = data.newUsername;
        if (data.dp !== undefined) {
           user.dp = data.dp;
           userDps[data.newUsername] = data.dp;
        } else if (userDps[data.oldUsername]) {
           userDps[data.newUsername] = userDps[data.oldUsername];
        }
        if (data.oldUsername !== data.newUsername) {
            delete userDps[data.oldUsername];
        }
        
        if (roomParticipants[data.roomId]) {
            roomParticipants[data.roomId].delete(data.oldUsername);
            roomParticipants[data.roomId].add(data.newUsername);
        }

        if (roomMessages[data.roomId]) {
            roomMessages[data.roomId].forEach(m => {
                if (m.sender === data.oldUsername) {
                   m.sender = data.newUsername;
                }
            });
        }
        
        if (lastSeen[data.oldUsername]) {
            lastSeen[data.newUsername] = lastSeen[data.oldUsername];
            if (data.oldUsername !== data.newUsername) {
                delete lastSeen[data.oldUsername];
            }
        }

        io.to(data.roomId).emit("profile-updated", { 
           oldUsername: data.oldUsername, 
           newUsername: data.newUsername,
           dp: userDps[data.newUsername] || null
        });
      }
    });

    socket.on("call-offer", (data) => {
       socket.to(data.roomId).emit("call-offer", data);
    });

    socket.on("call-answer", (data) => {
       socket.to(data.roomId).emit("call-answer", data);
    });

    socket.on("new-ice-candidate", (data) => {
       socket.to(data.roomId).emit("new-ice-candidate", data);
    });

    socket.on("end-call", (data) => {
       socket.to(data.roomId).emit("end-call", data);
    });

    socket.on("disconnect", () => {
      const user = users[socket.id];
      if (user) {
        lastSeen[user.username] = Date.now();
        io.to(user.roomId).emit("user-status", { username: user.username, status: "offline", lastSeen: lastSeen[user.username] });
        delete users[socket.id];
      }
      console.log("user disconnected");
    });
  });

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Vite middleware for development or static for production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
