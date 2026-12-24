import { assertEquals } from 'jsr:@std/assert@1';
import {
  isAllowedMeetingUrl,
  isBotRelayAuthorized,
  relayWebsocketUrl,
  signBotRelayToken,
  verifyBotRelayToken,
} from './botMeetings.ts';
import { gateInterpretBotRelay } from './botRelayAuth.ts';

Deno.test('token sign/verify accepts the meeting id and rejects tampering', async () => {
  const secret = 'relay-secret-test';
  const id = '11111111-1111-1111-1111-111111111111';
  const token = await signBotRelayToken(secret, id);
  assertEquals(await verifyBotRelayToken(secret, token), id);
  assertEquals(await verifyBotRelayToken(secret, token + '00'), null);
  assertEquals(await verifyBotRelayToken('other', token), null);
  assertEquals(token.startsWith(id + '.'), true);
  assertEquals(token.split('.')[1]?.length, 64);
});

Deno.test('meeting URL validation accepts Teams Zoom Meet https only', () => {
  assertEquals(isAllowedMeetingUrl('https://teams.microsoft.com/l/meetup-join/abc'), true);
  assertEquals(isAllowedMeetingUrl('https://teams.live.com/meet/123'), true);
  assertEquals(isAllowedMeetingUrl('https://zoom.us/j/123456'), true);
  assertEquals(isAllowedMeetingUrl('https://meet.google.com/abc-defg-hij'), true);
  assertEquals(isAllowedMeetingUrl('http://teams.microsoft.com/l/meetup-join/abc'), false);
  assertEquals(isAllowedMeetingUrl('https://example.com/meeting'), false);
});

Deno.test('relay websocket URL keeps a trailing slash before the query', () => {
  assertEquals(
    relayWebsocketUrl('wss://bot.example', 'tok'),
    'wss://bot.example/ws/?t=tok',
  );
});

Deno.test('interpret bot branch: no secret keeps user login; wrong secret is 401', async () => {
  Deno.env.set('BOT_RELAY_SECRET', 'good-secret');
  const noHeader = await gateInterpretBotRelay(new Request('http://local/interpret'), { botUserId: 'u1' });
  assertEquals(noHeader.kind, 'user');

  const bad = await gateInterpretBotRelay(
    new Request('http://local/interpret', { headers: { 'X-Bot-Relay-Secret': 'wrong' } }),
    { botUserId: 'u1' },
  );
  assertEquals(bad.kind, 'deny');
  if (bad.kind === 'deny') assertEquals(bad.response.status, 401);

  const missingUser = await gateInterpretBotRelay(
    new Request('http://local/interpret', { headers: { 'X-Bot-Relay-Secret': 'good-secret' } }),
    {},
  );
  assertEquals(missingUser.kind, 'deny');
  if (missingUser.kind === 'deny') assertEquals(missingUser.response.status, 401);

  assertEquals(isBotRelayAuthorized('good-secret', 'good-secret'), true);
  assertEquals(isBotRelayAuthorized('nope', 'good-secret'), false);
});
