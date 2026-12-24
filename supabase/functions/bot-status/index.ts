import { handleBotStatus } from '../_shared/botApi.ts';

Deno.serve((req) => handleBotStatus(req));
