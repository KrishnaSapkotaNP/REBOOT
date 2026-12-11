import { timingSafeEqual } from 'node:crypto';
import WebSocket, { WebSocketServer } from 'ws';
import { categories, readRequest, RequestError } from './relief.js';

const playbackBytes = 3200;
const pcm24 = { type: 'audio/pcm', rate: 24000 };
const instructions = [
  'You are the automated REBOOT relief intake assistant. Introduce yourself as automated.',
  'Speak the caller’s language where possible. Ask what help is needed and where, one short question at a time.',
  'Repeat the location and request, then wait for the caller to confirm before using record_relief_request.',
  'Summarize the facts in English for the coordinator. Never invent coordinates, facts, or callback details.',
  'Only confirm recording after the tool succeeds. A recorded request does not mean help has been dispatched.',
  'For immediate danger, encourage contacting local emergency services if possible. Provide no medical or rescue instructions.',
].join(' ');

const intakeTool = {
  type: 'function', name: 'record_relief_request', description: 'Record the caller-confirmed request for a coordinator.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['category', 'location_text', 'details', 'confirmed'],
    properties: {
      category: { type: 'string', enum: categories },
      location_text: { type: 'string', description: 'The confirmed location or landmark as stated by the caller.' },
      details: { type: 'string', description: 'A short factual summary for a relief coordinator.' },
      confirmed: { type: 'boolean', description: 'True only after the caller confirms the read-back.' },
    },
  },
};

function send(socket, event) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
}

function parse(raw) {
  try { return JSON.parse(raw.toString()); } catch { return undefined; }
}

export function expandPcm8k(input) {
  const output = Buffer.alloc(input.length * 3);
  for (let i = 0; i < input.length; i += 2) {
    const sample = input.readInt16LE(i);
    const next = i + 2 < input.length ? input.readInt16LE(i + 2) : sample;
    output.writeInt16LE(sample, 3 * i);
    output.writeInt16LE(Math.round((2 * sample + next) / 3), 3 * i + 2);
    output.writeInt16LE(Math.round((sample + 2 * next) / 3), 3 * i + 4);
  }
  return output;
}

export function downsamplePcm24k(input) {
  const end = input.length - input.length % 6;
  const audio = Buffer.alloc(end / 3);
  for (let i = 0; i < end; i += 6) {
    audio.writeInt16LE(Math.round((input.readInt16LE(i) + input.readInt16LE(i + 2) + input.readInt16LE(i + 4)) / 3), i / 3);
  }
  return { audio, rest: input.subarray(end) };
}

export function bridgeVoiceCall(exotel, db, connectRealtime, accountSid) {
  let realtime;
  let callSid;
  let streamSid;
  let callerPhone;
  let configured = false;
  let closed = false;
  let saving = false;
  let saved;
  let pendingBytes = 0;
  const pending = [];
  let rest = Buffer.alloc(0);
  let playback = Buffer.alloc(0);
  const startup = setTimeout(close, 12_000);
  const deadline = setTimeout(close, 8 * 60_000);

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(startup);
    clearTimeout(deadline);
    if (realtime?.readyState === WebSocket.CONNECTING) realtime.terminate();
    else realtime?.close();
    exotel.close();
  }

  function play(audio) {
    send(exotel, { event: 'media', stream_sid: streamSid, media: { payload: audio.toString('base64') } });
  }

  async function record(event) {
    if (event.name !== intakeTool.name || !event.call_id) return;
    let result;
    try {
      const args = JSON.parse(event.arguments);
      if (args.confirmed !== true) throw new RequestError(400, 'Ask the caller to confirm the report first.');
      if (saving) throw new RequestError(409, 'The report is already being saved.');
      if (!saved) {
        const details = readRequest({ category: args.category, location_text: args.location_text, details: args.details });
        saving = true;
        try {
          saved = await db.createRequest({ ...details, source: 'helpline', external_id: callSid, caller_phone: callerPhone });
        } finally {
          saving = false;
        }
      }
      result = { recorded: true, request_id: saved.id };
    } catch (error) {
      result = { recorded: false, error: error instanceof RequestError && error.status < 500
        ? error.message : 'Could not save the report. Tell the caller it was not recorded.' };
    }
    send(realtime, { type: 'conversation.item.create', item: {
      type: 'function_call_output', call_id: event.call_id, output: JSON.stringify(result),
    } });
    send(realtime, { type: 'response.create' });
  }

  function onRealtime(raw) {
    if (closed) return;
    const event = parse(raw);
    switch (event?.type) {
      case 'session.updated':
        if (configured) break;
        configured = true;
        clearTimeout(startup);
        send(realtime, { type: 'response.create', response: { instructions: 'Greet the caller briefly and ask what help they need.' } });
        for (const audio of pending) send(realtime, { type: 'input_audio_buffer.append', audio });
        pending.length = 0;
        break;
      case 'response.output_audio.delta': {
        if (typeof event.delta !== 'string') break;
        const converted = downsamplePcm24k(Buffer.concat([rest, Buffer.from(event.delta, 'base64')]));
        rest = converted.rest;
        playback = Buffer.concat([playback, converted.audio]);
        while (playback.length >= playbackBytes) {
          play(playback.subarray(0, playbackBytes));
          playback = playback.subarray(playbackBytes);
        }
        break;
      }
      case 'response.output_audio.done':
        if (playback.length) {
          const tail = Buffer.alloc(playbackBytes);
          playback.copy(tail);
          play(tail);
        }
        playback = Buffer.alloc(0);
        rest = Buffer.alloc(0);
        break;
      case 'input_audio_buffer.speech_started':
        playback = Buffer.alloc(0);
        rest = Buffer.alloc(0);
        send(exotel, { event: 'clear', stream_sid: streamSid });
        break;
      case 'response.done': {
        if (event.response?.status !== 'completed') break;
        const call = event.response.output?.find(item => item.type === 'function_call' && item.name === intakeTool.name);
        if (call) void record(call);
        break;
      }
      case 'error':
        console.error('Realtime call error:', event.error?.code ?? 'unknown');
        if (!configured) close();
        break;
    }
  }

  exotel.on('message', raw => {
    if (closed) return;
    const event = parse(raw);
    if (event?.event === 'start' && !realtime) {
      const start = event.start ?? {};
      callSid = start.call_sid;
      streamSid = start.stream_sid ?? event.stream_sid;
      const rate = Number(start.media_format?.sample_rate ?? 8000);
      const encoding = String(start.media_format?.encoding ?? 'slin').toLowerCase();
      if (
        typeof callSid !== 'string' || !/^[\da-z_-]{1,128}$/i.test(callSid) ||
        typeof streamSid !== 'string' || !streamSid ||
        (accountSid && accountSid !== start.account_sid) || rate !== 8000 ||
        !['slin', 'audio/pcm', 'pcm', 'linear16', 'audio/l16', 'audio/x-l16', 'audio/x-raw'].includes(encoding)
      ) return close();
      if (typeof start.from === 'string' && /^\+?[\d]{7,16}$/.test(start.from)) callerPhone = start.from;
      realtime = connectRealtime();
      realtime.on('open', () => send(realtime, {
        type: 'session.update',
        session: {
          type: 'realtime', instructions, output_modalities: ['audio'], tools: [intakeTool],
          audio: { input: { format: pcm24, turn_detection: { type: 'server_vad' } }, output: { format: pcm24, voice: 'marin' } },
        },
      }));
      realtime.on('message', onRealtime);
      realtime.on('error', close);
      realtime.on('close', close);
    } else if (event?.event === 'stop') {
      close();
    } else if (event?.event === 'media' && realtime && typeof event.media?.payload === 'string') {
      const input = Buffer.from(event.media.payload, 'base64');
      if (!input.length || input.length % 2 || input.length > 100_000) return;
      if (configured && realtime.bufferedAmount > 1_000_000) return close();
      const audio = expandPcm8k(input).toString('base64');
      if (configured) send(realtime, { type: 'input_audio_buffer.append', audio });
      else if (pendingBytes + audio.length <= 256_000) {
        pendingBytes += audio.length;
        pending.push(audio);
      }
    }
  });
  exotel.on('close', close);
  exotel.on('error', close);
}

export function attachVoiceGateway(server, db, env = process.env) {
  const { EXOTEL_VOICE_USER: user, EXOTEL_VOICE_PASSWORD: password, OPENAI_API_KEY: key } = env;
  if (!db || !user || !password || !key) return;
  const expected = Buffer.from(`Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`);
  const connections = new WebSocketServer({ noServer: true, maxPayload: 150_000 });
  const model = env.OPENAI_REALTIME_MODEL || 'gpt-realtime';

  server.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== '/voice/exotel') return socket.destroy();
    const supplied = Buffer.from(req.headers.authorization ?? '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    if (connections.clients.size >= 8) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    connections.handleUpgrade(req, socket, head, exotel => {
      bridgeVoiceCall(exotel, db, () => new WebSocket(
        `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
        { headers: { Authorization: `Bearer ${key}` }, handshakeTimeout: 10_000, maxPayload: 1_000_000 },
      ), env.EXOTEL_ACCOUNT_SID);
    });
  });
}

