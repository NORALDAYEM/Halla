export class RoomEventHub {
  constructor({ replayLimit = 50, heartbeatMs = 25_000 } = {}) {
    this.rooms = new Map();
    this.replayLimit = replayLimit;
    this.heartbeatMs = heartbeatMs;
    this.sequence = 0;
  }

  publish(roomId, type, data = {}) {
    const event = {
      id: ++this.sequence,
      roomId: String(roomId),
      type,
      data,
      at: new Date().toISOString(),
    };
    const room = this._room(roomId);
    room.replay.push(event);
    if (room.replay.length > this.replayLimit) room.replay.splice(0, room.replay.length - this.replayLimit);
    const frame = `id: ${event.id}\nevent: ${type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of [...room.clients]) {
      try { client.write(frame); } catch { room.clients.delete(client); }
    }
    return event;
  }

  subscribe(roomId, req, res, { sinceId = 0 } = {}) {
    const room = this._room(roomId);
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`event: ready\ndata: ${JSON.stringify({ roomId: String(roomId), lastEventId: this.sequence })}\n\n`);
    for (const event of room.replay) {
      if (event.id > sinceId) {
        res.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    }
    room.clients.add(res);
    const heartbeat = setInterval(() => {
      try { res.write(': heartbeat\n\n'); } catch { cleanup(); }
    }, this.heartbeatMs);
    heartbeat.unref?.();
    const cleanup = () => {
      clearInterval(heartbeat);
      room.clients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    return cleanup;
  }

  clientCount(roomId) {
    return this.rooms.get(String(roomId))?.clients.size || 0;
  }

  _room(roomId) {
    const key = String(roomId);
    if (!this.rooms.has(key)) this.rooms.set(key, { clients: new Set(), replay: [] });
    return this.rooms.get(key);
  }
}
