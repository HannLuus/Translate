const url = 'https://translate.lucas-dev-server.tech';
const anon =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';
const email = process.env.TEST_EMAIL || 'hann.luus@gmail.com';
const password = process.env.TEST_PASSWORD || 'TranslateHann2026';

if (process.env.DEBUG_AUTH) {
  console.log('auth debug', { email, passLen: password.length });
}

const tokenRes = await fetch(`${url}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
const tokenText = await tokenRes.text();
if (!tokenRes.ok) {
  console.error('login failed', tokenRes.status, tokenText);
  process.exit(1);
}
const { access_token: jwt } = JSON.parse(tokenText);

const profileRes = await fetch(`${url}/rest/v1/profiles?select=id,is_owner,payer_region&id=eq.${JSON.parse(atob(jwt.split('.')[1])).sub}`, {
  headers: { apikey: anon, Authorization: `Bearer ${jwt}` },
});
console.log('profile', profileRes.status, await profileRes.text());

const setupRes = await fetch(`${url}/functions/v1/profile-setup`, {
  method: 'POST',
  headers: {
    apikey: anon,
    Authorization: `Bearer ${jwt}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ payer_region: 'myanmar', agreement_accepted: true }),
});
console.log('profile-setup', setupRes.status, await setupRes.text());

const health = await fetch(`${url}/functions/v1/health`, {
  headers: { apikey: anon, Authorization: `Bearer ${anon}` },
});
console.log('health', health.status, await health.text());

const balance = await fetch(`${url}/rest/v1/rpc/get_recording_seconds_balance`, {
  method: 'POST',
  headers: { apikey: anon, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
  body: '{}',
});
console.log('balance', balance.status, await balance.text());
console.log('e2e ok');