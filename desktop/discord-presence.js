const net = require('node:net');
const { randomUUID } = require('node:crypto');

function encodeFrame(opcode, body) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(opcode);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function validClientId(value) {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

class DiscordPresence {
  constructor({ connect = index => net.connect('\\\\.\\pipe\\discord-ipc-' + index), retryDelay = 10000 } = {}) {
    this.connect = connect;
    this.retryDelay = retryDelay;
    this.state = 'disabled';
    this.activity = null;
  }

  configure(clientId) {
    if (this.clientId === clientId) return;
    this.disconnect();
    this.clientId = clientId;
    this.state = clientId ? 'connecting' : 'disabled';
    if (clientId) this.open(0);
  }

  open(index) {
    this.state = 'connecting';
    const socket = this.connect(index);
    this.socket = socket;
    let buffer = Buffer.alloc(0);
    let ready = false;
    this.sent = undefined;
    const timeout = setTimeout(() => socket.destroy(), 4000);
    socket.on('error', () => socket.destroy());
    socket.on('connect', () => this.send(0, { v: 1, client_id: this.clientId }));
    socket.on('close', () => {
      clearTimeout(timeout);
      if (this.socket !== socket) return;
      this.socket = null;
      if (!ready && index < 9) {
        this.open(index + 1);
        return;
      }
      if (this.state !== 'error') this.state = 'waiting';
      this.retry = setTimeout(() => this.open(0), this.retryDelay);
    });
    socket.on('data', chunk => {
      if (this.socket !== socket) return;
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8) {
        const opcode = buffer.readUInt32LE();
        const length = buffer.readUInt32LE(4);
        if (length > 1024 * 1024) return socket.destroy();
        if (buffer.length < 8 + length) return;
        const body = buffer.subarray(8, 8 + length);
        buffer = buffer.subarray(8 + length);
        if (opcode === 3) {
          socket.write(encodeFrame(4, body));
          continue;
        }
        if (opcode === 2) return socket.destroy();
        if (opcode !== 1) continue;
        try {
          const message = JSON.parse(body);
          if (message.evt === 'READY') {
            ready = true;
            clearTimeout(timeout);
            this.state = 'ready';
            this.userId = validClientId(message.data?.user?.id) ? message.data.user.id : null;
            this.flush();
          } else if (message.evt === 'ERROR') {
            if (message.nonce !== this.nonce) continue;
            this.state = 'error';
            this.sent = undefined;
          } else if (message.cmd === 'SET_ACTIVITY' && message.nonce === this.nonce) {
            this.state = 'ready';
          }
        } catch {
          return socket.destroy();
        }
      }
    });
  }

  send(opcode, payload) {
    if (this.socket?.writable) this.socket.write(encodeFrame(opcode, Buffer.from(JSON.stringify(payload))));
  }

  update(data) {
    const title = data?.title?.trim();
    const artwork = data?.artwork && URL.canParse(data.artwork) ? new URL(data.artwork) : null;
    const position = data?.position;
    const duration = data?.duration;
    const hasTimeline = Number.isFinite(duration) && duration > 0 && duration <= 86400 &&
      Number.isFinite(position) && position >= 0 && position < duration;
    const start = hasTimeline ? Math.round((Date.now() - position * 1000) / 1000) * 1000 : 0;
    this.roomUrl = data?.roomUrl || null;
    this.activity = data?.playing && title ? {
      ...(hasTimeline ? { timestamps: { start, end: start + Math.round(duration * 1000) } } : {}),
      type: 2,
      details: title.slice(0, 128),
      state: data.artist?.trim().slice(0, 128) || 'KMusic',
      ...(artwork?.protocol === 'https:' && !artwork.username && !artwork.password ? {
        assets: { large_image: artwork.href, large_text: title.slice(0, 128) }
      } : {})
    } : null;
    this.flush();
  }

  flush() {
    if (!this.socket || (this.state !== 'ready' && this.state !== 'error')) return;
    const activity = this.activity && { ...this.activity };
    if (activity && this.roomUrl) {
      activity.buttons = [{ label: 'Ouvir junto no KMusic', url: this.roomUrl }];
    } else if (activity && this.userId) {
      activity.buttons = [{ label: 'Pedir para ouvir junto', url: 'https://discord.com/users/' + this.userId }];
    }
    const value = JSON.stringify(activity);
    if (this.sent === value) return;
    this.sent = value;
    this.nonce = randomUUID();
    this.send(1, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity },
      nonce: this.nonce
    });
  }

  disconnect() {
    clearTimeout(this.retry);
    this.userId = null;
    const socket = this.socket;
    if (!socket) return;
    if (this.state === 'ready' || this.state === 'error') {
      const command = { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: null }, nonce: randomUUID() };
      socket.end(encodeFrame(1, Buffer.from(JSON.stringify(command))));
      const timeout = setTimeout(() => socket.destroy(), 500);
      timeout.unref();
    } else {
      socket.destroy();
    }
    this.socket = null;
  }
}

module.exports = { DiscordPresence, validClientId };
