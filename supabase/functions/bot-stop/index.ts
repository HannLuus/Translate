import { handleBotStop } from '../_shared/botApi.ts';

Deno.serve((req) => handleBotStop(req));
