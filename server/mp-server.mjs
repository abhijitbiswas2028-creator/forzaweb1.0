import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

/**
 * Zero-dependency RFC-6455 WebSocket multiplayer server for Forza Horizon X.
 * - Manages isolated rooms (free roam / convoys / lobbies).
 * - Server-authoritative snapshot broadcasts at 15 Hz.
 * - Anti-cheat validation clamps world bounds and impossible speed jumps.
 * - Run locally with: npm run mp-server
 */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_SPEED_KMH = 520;
const WORLD_LIMIT = 1180;
const MAX_PAYLOAD_BYTES = 4096;
const MAX_BUF_BYTES = 16384;
const MAX_CLIENTS = 64;
const MAX_MSG_PER_SEC = 40;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const CAR_ID_RE = /^[a-z0-9_]{1,24}$/;

function encodeFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text frame
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeFrames(buffer) {
  const messages = [];
  let offset = 0;
  let overflow = false;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let headerLen = 2;
    if (len === 126) {
      if (offset + 4 > buffer.length) break;
      len = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(offset + 2);
      if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
        overflow = true;
        break;
      }
      len = Number(bigLen);
      headerLen = 10;
    }
    if (len > MAX_PAYLOAD_BYTES) {
      overflow = true;
      break;
    }
    const totalLen = offset + headerLen + (masked ? 4 : 0) + len;
    if (totalLen > buffer.length) break;
    let payload = buffer.subarray(offset + headerLen + (masked ? 4 : 0), totalLen);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      const out = Buffer.alloc(len);
      for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i % 4];
      payload = out;
    }
    messages.push({ opcode, payload });
    offset = totalLen;
  }
  return { messages, remaining: buffer.subarray(offset), overflow };
}

export function createMultiplayerServer(port = 8787) {
  const clients = new Map(); // id -> { id, socket, room, state, lastTs }
  const rooms = new Map(); // room -> Set<id>
  let nextId = 1;

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', rooms: rooms.size, players: clients.size }));
      return;
    }
    res.writeHead(404);
    res.end('Forza Horizon X WebSocket Server');
  });

  function send(client, obj) {
    if (!client.socket.destroyed && client.socket.writable) {
      client.socket.write(encodeFrame(JSON.stringify(obj)));
    }
  }

  function joinRoom(client, roomName) {
    if (client.room && rooms.has(client.room)) {
      rooms.get(client.room).delete(client.id);
      if (rooms.get(client.room).size === 0) rooms.delete(client.room);
    }
    const clean = String(roomName || 'akagi-main').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'akagi-main';
    client.room = clean;
    if (!rooms.has(clean)) rooms.set(clean, new Set());
    rooms.get(clean).add(client.id);
  }

  server.on('upgrade', (req, socket) => {
    if (clients.size >= MAX_CLIENTS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const id = `p${nextId++}`;
    const client = {
      id,
      socket,
      room: 'akagi-main',
      lastTs: Date.now(),
      msgWindowStart: Date.now(),
      msgCount: 0,
      state: { id, name: 'Driver', carId: 'svj', paint: null, x: 0, y: 0, z: 0, ry: 0, speed: 0, ts: Date.now() },
    };
    clients.set(id, client);
    joinRoom(client, 'akagi-main');
    setImmediate(() => send(client, { type: 'welcome', playerId: id }));

    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      if (buf.length + chunk.length > MAX_BUF_BYTES) {
        socket.destroy();
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      const { messages, remaining, overflow } = decodeFrames(buf);
      if (overflow) {
        socket.destroy();
        return;
      }
      buf = remaining;
      const nowWin = Date.now();
      if (nowWin - client.msgWindowStart >= 1000) {
        client.msgWindowStart = nowWin;
        client.msgCount = 0;
      }
      for (const msg of messages) {
        if (++client.msgCount > MAX_MSG_PER_SEC) {
          socket.destroy();
          return;
        }
        if (msg.opcode === 0x08) {
          socket.end();
          return;
        }
        if (msg.opcode !== 0x01) continue;
        let data;
        try {
          data = JSON.parse(msg.payload.toString('utf8'));
        } catch {
          continue;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
        if (data.type === 'join') {
          client.state.name = String(data.name || 'Driver').replace(/[^\w\s.-]/g, '').slice(0, 24) || 'Driver';
          client.state.carId = typeof data.carId === 'string' && CAR_ID_RE.test(data.carId) ? data.carId : 'svj';
          client.state.paint = typeof data.paint === 'string' && HEX_COLOR_RE.test(data.paint) ? data.paint : null;
          joinRoom(client, data.room);
          send(client, { type: 'welcome', playerId: id, room: client.room });
        } else if (data.type === 'state') {
          const now = Date.now();
          const dt = Math.max(0.02, (now - client.lastTs) / 1000);
          client.lastTs = now;
          const nx = Number(data.x), ny = Number(data.y), nz = Number(data.z);
          if (![nx, ny, nz].every(Number.isFinite)) continue;
          const clampedX = Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, nx));
          const clampedZ = Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, nz));
          const speed = Math.min(MAX_SPEED_KMH, Math.max(0, Number(data.speed) || 0));
          // Basic anti-cheat teleport rejection (allow initial spawn jump).
          const dist = Math.hypot(clampedX - client.state.x, clampedZ - client.state.z);
          const maxJump = (MAX_SPEED_KMH / 3.6) * dt * 2.5 + 35;
          if (client.state.ts === 0 || dist < maxJump || (client.state.x === 0 && client.state.z === 0)) {
            client.state.x = clampedX;
            client.state.y = Math.max(-10, Math.min(200, ny));
            client.state.z = clampedZ;
            client.state.ry = Number.isFinite(Number(data.ry)) ? Number(data.ry) % (Math.PI * 2) : 0;
            client.state.speed = speed;
            if (typeof data.carId === 'string' && CAR_ID_RE.test(data.carId)) client.state.carId = data.carId;
            client.state.paint = typeof data.paint === 'string' && HEX_COLOR_RE.test(data.paint) ? data.paint : null;
            client.state.ts = now;
          }
        } else if (data.type === 'ping') {
          const tVal = Number(data.t);
          send(client, { type: 'pong', t: Number.isFinite(tVal) ? tVal : 0 });
        } else if (data.type === 'chat' && typeof data.text === 'string') {
          const text = data.text.trim().slice(0, 140);
          if (!text) continue;
          const members = rooms.get(client.room);
          if (!members) continue;
          for (const mid of members) {
            const m = clients.get(mid);
            if (m) send(m, { type: 'chat', sender: client.state.name, text });
          }
        }
      }
    });

    const cleanup = () => {
      clients.delete(id);
      const members = rooms.get(client.room);
      if (members) {
        members.delete(id);
        if (members.size === 0) rooms.delete(client.room);
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  // Authoritative 15 Hz snapshot broadcast per room.
  const tick = setInterval(() => {
    for (const members of rooms.values()) {
      if (members.size === 0) continue;
      const players = [];
      for (const id of members) {
        const c = clients.get(id);
        if (c) players.push(c.state);
      }
      const payload = { type: 'snapshot', players };
      for (const id of members) {
        const c = clients.get(id);
        if (c) send(c, payload);
      }
    }
  }, 66);

  return {
    server,
    listen: () =>
      new Promise((resolve) => {
        server.listen(port, () => resolve(server.address()));
      }),
    close: () =>
      new Promise((resolve) => {
        clearInterval(tick);
        for (const c of clients.values()) c.socket.destroy();
        clients.clear();
        rooms.clear();
        server.close(() => resolve());
      }),
    stats: () => ({ rooms: rooms.size, players: clients.size }),
  };
}

// Run standalone if executed directly (`npm run mp-server`).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8787);
  const srv = createMultiplayerServer(port);
  void srv.listen().then(() => {
    console.log(`[FHX MP] WebSocket room server listening on ws://localhost:${port}`);
  });
}
