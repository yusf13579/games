const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const Core = require('./public/game.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = Number(process.env.PORT || 3000);
const rooms = new Map();

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

function roomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}
function cleanName(value) {
  const name = String(value || 'لاعب').replace(/[<>]/g, '').trim().slice(0, 16);
  return name || 'لاعب';
}
function getRoom(socket) {
  const code = socket.data.roomCode;
  return code ? rooms.get(code) : null;
}
function emitError(socket, message) { socket.emit('app:error', { message }); }
function lobbyPayload(room) {
  return {
    code: room.code,
    status: room.game ? 'playing' : 'lobby',
    targetScore: room.targetScore,
    hostSocket: room.hostSocket,
    players: room.seats.map((p, seat) => p ? ({ seat, name: p.name, connected: !!p.connected, isHost: p.socketId === room.hostSocket }) : null)
  };
}
function broadcastLobby(room) { io.to(room.code).emit('room:lobby', lobbyPayload(room)); }
function broadcastGame(room) {
  if (!room.game) return;
  for (const p of room.seats) {
    if (!p || !p.socketId) continue;
    io.to(p.socketId).emit('game:update', {
      code: room.code,
      seat: p.seat,
      game: Core.stateFor(room.game, p.seat, false),
      lobby: lobbyPayload(room)
    });
  }
}
function updateSocketSeat(room, seat, socket) {
  const p = room.seats[seat];
  p.socketId = socket.id;
  p.connected = true;
  p.bot = false;
  p.name = cleanName(p.name);
  socket.data.roomCode = room.code;
  socket.data.seat = seat;
  socket.join(room.code);
  if (room.game) {
    const gp = room.game.players[seat];
    gp.socketId = socket.id;
    gp.connected = true;
    gp.bot = false;
  }
}
function scheduleBots(room) {
  if (!room || !room.game || room.processingBot) return;
  const game = room.game;
  const seat = game.currentTurn;
  const player = game.players[seat];
  if (!player || !player.bot || !['bidding', 'trump', 'playing'].includes(game.phase)) return;
  room.processingBot = true;
  setTimeout(() => {
    room.processingBot = false;
    if (room.game !== game || game.currentTurn !== seat || !player.bot) return;
    const action = Core.botAction(game, seat);
    if (!action) return;
    applyGameAction(room, seat, action, true);
  }, 620 + Math.floor(Math.random() * 440));
}
function applyGameAction(room, seat, action, fromBot) {
  const game = room.game;
  if (!game) return { ok: false, error: 'لا توجد مباراة نشطة.' };
  let result;
  if (action.type === 'bid') result = Core.bid(game, seat, action.value);
  else if (action.type === 'trump') result = Core.chooseTrump(game, seat, action.suit);
  else if (action.type === 'play') result = Core.playCard(game, seat, action.cardId);
  else result = { ok: false, error: 'أمر غير معروف.' };
  if (!result.ok && !fromBot) return result;
  broadcastGame(room);
  scheduleBots(room);
  return result;
}

io.on('connection', socket => {
  socket.on('room:create', (payload = {}) => {
    const code = roomCode();
    const name = cleanName(payload.name);
    const targetScore = [31, 41, 51, 61].includes(Number(payload.targetScore)) ? Number(payload.targetScore) : 31;
    const room = {
      code,
      hostSocket: socket.id,
      targetScore,
      seats: Array(4).fill(null),
      game: null,
      processingBot: false
    };
    room.seats[0] = { seat: 0, name, socketId: socket.id, connected: true, bot: false };
    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.data.seat = 0;
    socket.join(code);
    socket.emit('room:created', lobbyPayload(room));
    broadcastLobby(room);
  });

  socket.on('room:join', (payload = {}) => {
    const code = String(payload.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return emitError(socket, 'رمز الغرفة غير صحيح أو انتهت صلاحيتها.');
    const name = cleanName(payload.name);
    let seat = room.seats.findIndex(p => p && !p.connected);
    if (seat < 0) seat = room.seats.findIndex(p => !p);
    if (seat < 0) return emitError(socket, 'الغرفة ممتلئة بأربعة لاعبين.');
    if (room.game && room.game.phase === 'gameOver') return emitError(socket, 'انتهت المباراة في هذه الغرفة.');
    if (room.seats[seat]) room.seats[seat].name = name;
    else room.seats[seat] = { seat, name, socketId: socket.id, connected: true, bot: false };
    updateSocketSeat(room, seat, socket);
    socket.emit('room:joined', { ...lobbyPayload(room), seat });
    broadcastLobby(room);
    if (room.game) broadcastGame(room);
  });

  socket.on('room:updateProfile', payload => {
    const room = getRoom(socket);
    if (!room) return;
    const seat = socket.data.seat;
    const p = room.seats[seat];
    if (!p || p.socketId !== socket.id) return;
    p.name = cleanName(payload && payload.name);
    if (room.game && room.game.players[seat]) room.game.players[seat].name = p.name;
    broadcastLobby(room);
    broadcastGame(room);
  });

  socket.on('room:settings', payload => {
    const room = getRoom(socket);
    if (!room || socket.id !== room.hostSocket || room.game) return;
    const score = Number(payload && payload.targetScore);
    if ([31, 41, 51, 61].includes(score)) room.targetScore = score;
    broadcastLobby(room);
  });

  socket.on('room:start', () => {
    const room = getRoom(socket);
    if (!room) return emitError(socket, 'انضم إلى غرفة أولاً.');
    if (socket.id !== room.hostSocket) return emitError(socket, 'مضيف الغرفة فقط يمكنه بدء المباراة.');
    if (room.game && room.game.phase !== 'roundOver') return emitError(socket, 'هناك مباراة جارية بالفعل.');
    if (!room.game) {
      const players = room.seats.map((p, seat) => p ? ({
        name: p.name,
        bot: !p.connected,
        connected: !!p.connected,
        socketId: p.socketId || null
      }) : ({ name: `بوت ${seat + 1}`, bot: true, connected: false }));
      room.game = Core.createGame({ players, targetScore: room.targetScore });
    }
    broadcastLobby(room);
    broadcastGame(room);
    scheduleBots(room);
  });

  socket.on('game:action', action => {
    const room = getRoom(socket);
    if (!room || !room.game) return emitError(socket, 'لا توجد مباراة نشطة.');
    const seat = socket.data.seat;
    const player = room.game.players[seat];
    if (!player || player.socketId !== socket.id || player.bot) return emitError(socket, 'مقعد اللاعب غير صالح.');
    const result = applyGameAction(room, seat, action || {}, false);
    if (!result.ok) emitError(socket, result.error);
  });

  socket.on('game:next', () => {
    const room = getRoom(socket);
    if (!room || !room.game) return emitError(socket, 'لا توجد مباراة.');
    if (socket.id !== room.hostSocket) return emitError(socket, 'مضيف الغرفة فقط يمكنه بدء الجولة التالية.');
    if (room.game.phase === 'gameOver') {
      room.game = null;
      broadcastLobby(room);
      return;
    }
    const result = Core.startNextRound(room.game);
    if (!result.ok) return emitError(socket, result.error);
    broadcastGame(room);
    scheduleBots(room);
  });

  socket.on('room:leave', () => leaveRoom(socket));
  socket.on('disconnect', () => leaveRoom(socket));
});

function leaveRoom(socket) {
  const room = getRoom(socket);
  if (!room) return;
  const seat = socket.data.seat;
  const p = room.seats[seat];
  if (p && p.socketId === socket.id) {
    p.socketId = null;
    p.connected = false;
    if (room.game && room.game.players[seat]) {
      room.game.players[seat].socketId = null;
      room.game.players[seat].connected = false;
      room.game.players[seat].bot = true;
      room.game.players[seat].name = `${p.name} (بوت)`;
    }
  }
  if (room.hostSocket === socket.id) {
    const replacement = room.seats.find(x => x && x.connected && x.socketId);
    room.hostSocket = replacement ? replacement.socketId : null;
  }
  socket.leave(room.code);
  socket.data.roomCode = null;
  socket.data.seat = null;
  broadcastLobby(room);
  broadcastGame(room);
  scheduleBots(room);
  if (room.seats.every(x => !x || !x.connected)) rooms.delete(room.code);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tarneeb Majlis is running on http://0.0.0.0:${PORT}`);
  console.log('For hotspot play, open the host computer LAN IP on every phone.');
});
