import { verifyBotRelayToken } from '../supabase/functions/_shared/botMeetings.ts';
import {
  createMeetingRuntime,
  defaultRelayDeps,
  endMeeting,
  handleAudioEvent,
  onSocketClose,
  onSocketOpen,
  tickMeeting,
  type MeetingRuntime,
  type RelayDeps,
} from './session.ts';

export type RelayServerOptions = {
  hostname?: string;
  port?: number;
  secret?: string;
  deps?: RelayDeps;
};

const runtimes = new Map<string, MeetingRuntime>();

export async function startRelay(options: RelayServerOptions = {}) {
  const hostname = options.hostname ?? '127.0.0.1';
  const port = options.port ?? Number(Deno.env.get('BOT_RELAY_PORT') ?? '8791');
  const secret = options.secret ?? Deno.env.get('BOT_RELAY_SECRET') ?? '';
  const deps = options.deps ?? (await defaultRelayDeps());

  const tick = setInterval(() => {
    for (const runtime of runtimes.values()) {
      void tickMeeting(runtime, deps);
    }
  }, 5000);

  const server = Deno.serve({ hostname, port }, async (req) => {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path !== '/ws') {
      return new Response('bot-relay', { status: 200 });
    }
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    const token = url.searchParams.get('t') ?? '';
    const meetingId = secret ? await verifyBotRelayToken(secret, token) : null;
    if (!meetingId) {
      return new Response('unauthorized', { status: 401 });
    }
    const meeting = await deps.loadMeeting(meetingId);
    if (!meeting) {
      return new Response('unknown meeting', { status: 404 });
    }

    let runtime = runtimes.get(meetingId);
    if (!runtime) {
      runtime = createMeetingRuntime(meeting);
      runtimes.set(meetingId, runtime);
    } else {
      runtime.meeting = { ...runtime.meeting, ...meeting };
    }

    const { socket, response } = Deno.upgradeWebSocket(req);
    const held = runtime;
    socket.onopen = () => onSocketOpen(held);
    socket.onmessage = (ev) => {
      try {
        const payload = JSON.parse(String(ev.data));
        handleAudioEvent(held, deps, payload);
      } catch {
        held.counts.errors += 1;
      }
    };
    socket.onclose = () => {
      onSocketClose(held, deps);
      console.info(
        JSON.stringify({
          event: 'bot_ws_close',
          heard: held.counts.heard,
          sent: held.counts.sent,
          dropped: held.counts.dropped,
          errors: held.counts.errors,
        }),
      );
    };
    socket.onerror = () => {
      held.counts.errors += 1;
    };
    return response;
  });

  return {
    port,
    close: async () => {
      clearInterval(tick);
      for (const runtime of runtimes.values()) {
        if (runtime.meeting.status !== 'ended' && runtime.meeting.status !== 'failed') {
          await endMeeting(runtime, deps, 'ended', runtime.meeting.status_detail || 'The meeting has ended');
        }
      }
      await server.shutdown();
    },
  };
}

if (import.meta.main) {
  const started = await startRelay();
  console.info(JSON.stringify({ event: 'bot_relay_listen', host: '127.0.0.1', port: started.port }));
}
