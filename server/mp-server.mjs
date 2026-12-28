import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

/**
 * Hardened zero-dependency RFC-6455 WebSocket multiplayer server for Forza Horizon X.
 * - Default binds to 127.0.0.1 (configurable via HOST env var).
 * - Origin allowlist (CSWSH protection), strict RFC-6455 masking + Ping/Pong + Close echo.
 * - Per-IP cap, idle reaper, backpressure guard, and O(N) per-room snapshot encoding.
 * - Strict anti-cheat validation (one-time spawn flag, clamped dt, jump/Y bounds, sanitized chat).
 * - Run locally with: npm run mp-server
 */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_SPEED_KMH = 520;
const WORLD_LIMIT = 1180;
const MAX_PAYLOAD_BYTES = 4096;
const MAX_BUF_BYTES = 16384;
const MAX_CLIENTS = 64;
const MAX_PER_IP = 16;
const MAX_MSG_PER_SEC = 40;
const MAX_WRITABLE_BYTES = 65536;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const CAR_ID_RE = /^[a-z0-9_]{1,24}$/;
const CTRL_RE = /[\u0000-\u001f\u007f-\u009f]/g;

function encodeFrame(textOrBuf, opcode = 0x81) {
  const payload = Buffer.isBuffer(textOrBuf) ? textOrBuf : Buffer.from(textOrBuf, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeFrames(buffer) {
  const messages = [];
  let offset = 0;
  let protocolError = false;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    // RFC-6455 §5.1 requires client-to-server frames to be masked.
    if (!masked) {
      protocolError = true;
      break;
    }
    let len = b1 & 0x7f;
    let headerLen = 2;
    if (opcode >= 0x08 && len > 125) {
      protocolError = true;
      break;
    }
    if (len === 126) {
      if (offset + 4 > buffer.length) break;
      len = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(offset + 2);
      if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
        protocolError = true;
        break;
      }
      len = Number(bigLen);
      headerLen = 10;
    }
    if (len > MAX_PAYLOAD_BYTES) {
      protocolError = true;
      break;
    }
    const totalLen = offset + headerLen + 4 + len;
    if (totalLen > buffer.length) break;
    const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
    const maskedPayload = buffer.subarray(offset + headerLen + 4, totalLen);
    const payload = Buffer.alloc(len);
    for (let i = 0; i < len; i++) payload[i] = maskedPayload[i] ^ mask[i % 4];
    messages.push({ opcode, payload });
    offset = totalLen;
  }
  return { messages, remaining: buffer.subarray(offset), protocolError };
}

function isAllowedOrigin(origin) {
  if (!origin) return true; // non-browser local test clients
  const extra = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  try {
    const u = new URL(origin);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

export function createMultiplayerServer(port = 8787) {
  const clients = new Map();
  const rooms = new Map();
  const perIpCount = new Map();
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
  server.on('error', (err) => {
    console.error('[FHX MP] Server error:', err.message);
  });

  function sendFrame(client, frame) {
    if (client.socket.destroyed || !client.socket.writable) return;
    if (client.socket.writableLength > MAX_WRITABLE_BYTES) {
      client.socket.destroy();
      return;
    }
    client.socket.write(frame);
  }

  function send(client, obj) {
    sendFrame(client, encodeFrame(JSON.stringify(obj)));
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
    const ip = req.socket.remoteAddress || 'unknown';
    const ipCount = perIpCount.get(ip) || 0;
    if (clients.size >= MAX_CLIENTS || ipCount >= MAX_PER_IP) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    if (!isAllowedOrigin(req.headers.origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    const upgradeHdr = String(req.headers.upgrade || '').toLowerCase();
    const versionHdr = String(req.headers['sec-websocket-version'] || '');
    if (upgradeHdr !== 'websocket' || versionHdr !== '13' || typeof key !== 'string' || key.length < 16 || key.length > 64) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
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
    socket.setTimeout(60000);

    const id = `p${nextId++}`;
    perIpCount.set(ip, ipCount + 1);
    const client = {
      id,
      ip,
      socket,
      room: 'akagi-main',
      hasSpawned: false,
      joined: false,
      lastTs: Date.now(),
      lastHeardAt: Date.now(),
      msgWindowStart: Date.now(),
      msgCount: 0,
      state: { id, name: 'Driver', carId: 'svj', paint: null, x: 0, y: 0, z: 0, ry: 0, speed: 0, ts: 0 },
    };
    clients.set(id, client);
    joinRoom(client, 'akagi-main');
    setImmediate(() => send(client, { type: 'welcome', playerId: id }));

    let buf = Buffer.alloc(0);
    socket.on('timeout', () => socket.destroy());
    socket.on('data', (chunk) => {
      client.lastHeardAt = Date.now();
      if (buf.length + chunk.length > MAX_BUF_BYTES) {
        socket.destroy();
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      const { messages, remaining, protocolError } = decodeFrames(buf);
      if (protocolError) {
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
          sendFrame(client, encodeFrame(Buffer.alloc(0), 0x88));
          socket.end();
          return;
        }
        if (msg.opcode === 0x09) {
          sendFrame(client, encodeFrame(msg.payload.subarray(0, 125), 0x8A)); // RFC-6455 Pong reply
          continue;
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
          client.joined = true;
          client.state.name = String(data.name || 'Driver').replace(CTRL_RE, '').replace(/[^\w\s.-]/g, '').trim().slice(0, 24) || 'Driver';
          client.state.carId = typeof data.carId === 'string' && CAR_ID_RE.test(data.carId) ? data.carId : 'svj';
          client.state.paint = typeof data.paint === 'string' && HEX_COLOR_RE.test(data.paint) ? data.paint : null;
          joinRoom(client, data.room);
          send(client, { type: 'welcome', playerId: id, room: client.room });
        } else if (data.type === 'state') {
          const now = Date.now();
          const dt = Math.min(0.5, Math.max(0.02, (now - client.lastTs) / 1000));
          const nx = Number(data.x), ny = Number(data.y), nz = Number(data.z);
          if (![nx, ny, nz].every(Number.isFinite)) continue;
          const clampedX = Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, nx));
          const clampedY = Math.max(-10, Math.min(200, ny));
          const clampedZ = Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, nz));
          const speed = Math.min(MAX_SPEED_KMH, Math.max(0, Number(data.speed) || 0));

          const dist = Math.hypot(clampedX - client.state.x, clampedZ - client.state.z);
          const dy = Math.abs(clampedY - client.state.y);
          const maxJump = (MAX_SPEED_KMH / 3.6) * dt * 1.6 + 8;
          // One-time initial spawn exemption (cannot be abused by returning to (0,0)!).
          if (!client.hasSpawned || (dist <= maxJump && dy <= 40)) {
            client.hasSpawned = true;
            client.lastTs = now;
            client.state.x = clampedX;
            client.state.y = clampedY;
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
          const text = data.text.replace(CTRL_RE, '').trim().slice(0, 140);
          if (!text) continue;
          const members = rooms.get(client.room);
          if (!members) continue;
          const frame = encodeFrame(JSON.stringify({ type: 'chat', sender: client.state.name, text }));
          for (const mid of members) {
            const m = clients.get(mid);
            if (m) sendFrame(m, frame);
          }
        }
      }
    });

    const cleanup = () => {
      if (!clients.has(id)) return;
      clients.delete(id);
      const curIp = (perIpCount.get(ip) || 1) - 1;
      if (curIp <= 0) perIpCount.delete(ip);
      else perIpCount.set(ip, curIp);
      const members = rooms.get(client.room);
      if (members) {
        members.delete(id);
        if (members.size === 0) rooms.delete(client.room);
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  // Authoritative 15 Hz snapshot broadcast (encoded ONCE per room = O(N)!).
  const tick = setInterval(() => {
    const now = Date.now();
    for (const members of rooms.values()) {
      if (members.size === 0) continue;
      const players = [];
      for (const id of members) {
        const c = clients.get(id);
        if (!c) continue;
        if (now - c.lastHeardAt > 65000) {
          c.socket.destroy();
          continue;
        }
        players.push(c.state);
      }
      if (!players.length) continue;
      const frame = encodeFrame(JSON.stringify({ type: 'snapshot', players }));
      for (const id of members) {
        const c = clients.get(id);
        if (c) sendFrame(c, frame);
      }
    }
  }, 66);

  return {
    server,
    listen: (host = process.env.HOST || '127.0.0.1') =>
      new Promise((resolve) => {
        server.listen(port, host, () => resolve(server.address()));
      }),
    close: () =>
      new Promise((resolve) => {
        clearInterval(tick);
        for (const c of clients.values()) c.socket.destroy();
        clients.clear();
        rooms.clear();
        perIpCount.clear();
        server.close(() => resolve());
      }),
    stats: () => ({ rooms: rooms.size, players: clients.size }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '127.0.0.1';
  const srv = createMultiplayerServer(port);
  void srv.listen(host).then(() => {
    console.log(`[FHX MP] WebSocket room server listening on ws://${host}:${port}`);
  });
}
