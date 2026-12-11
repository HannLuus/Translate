const url = process.env.SUPABASE_URL || 'https://translate.lucas-dev-server.tech';
const anon = process.env.SUPABASE_ANON_KEY || 'sb_publishable_RZ_ZRT_WlrPdfxuAscHE0w_p96zEzI9';
const email = process.env.TEST_EMAIL || `signup-test-${Date.now()}@example.com`;
const password = process.env.TEST_PASSWORD || 'TestSignup-2026!';

for (const path of ['/auth/v1/signup', '/auth/v1/token?grant_type=password']) {
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      apikey: anon,
      Authorization: `Bearer ${anon}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  const text = await res.text();
  console.log(path, res.status, text.slice(0, 200));
}