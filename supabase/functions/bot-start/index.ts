import { handleBotStart } from '../_shared/botApi.ts';

Deno.serve((req) => handleBotStart(req));
