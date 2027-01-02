// Runs with Node 22.15+; framework and database boundaries are mocked.
// The actual login/logout/me routes, cookie helpers and crypto code are loaded.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const state = globalThis.__diAuthTest = { user: null, token: undefined, editorPermissions: {inventory:true,diagrams:true,wiki:true,incidents:true,meetings:true,tools:true,projects:true} };
const original = { NODE_ENV: process.env.NODE_ENV, COOKIE_SECURE: process.env.COOKIE_SECURE, APP_SECRET: process.env.APP_SECRET };
process.env.NODE_ENV = 'production';
process.env.APP_SECRET = 'test-only-secret-not-used-in-deployment';
const stubs = {
  'next/headers': 'export async function cookies() { return { get: () => ({ value: globalThis.__diAuthTest.token }) }; }',
  'next/server': `export class NextResponse {
    constructor(body, init = {}) { this.body = body; this.status = init.status ?? 200; this.cookie = null; this.cookies = { set: (name, value, options) => { this.cookie = { name, value, options }; } }; }
    static json(body, init) { return new NextResponse(body, init); }
  }`,
  '@/lib/prisma': `export const prisma = { $queryRaw: async () => [{permissions:globalThis.__diAuthTest.editorPermissions,revision:1,updated_by:'system',updated_at:new Date()}], user: {
    findFirst: async ({ where }) => { const u = globalThis.__diAuthTest.user; return u?.username.toLowerCase() === where.username.equals.toLowerCase() ? u : null; },
    findUnique: async ({ where }) => { const u = globalThis.__diAuthTest.user; return u?.id === where.id ? u : null; },
    update: async ({ data }) => Object.assign(globalThis.__diAuthTest.user, data)
  } };`,
  '@/lib/config': 'export async function loadConfig() { return { ldap: { enabled: false } }; }',
  '@/lib/ldap': 'export async function ldapAuthenticate() { return null; }',
};
const hook = registerHooks({ resolve(specifier, context, nextResolve) {
  if (Object.hasOwn(stubs, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
  if (specifier.startsWith('@/')) return { url: new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
}});
after(() => { hook.deregister(); for (const [key, val] of Object.entries(original)) { if (val === undefined) delete process.env[key]; else process.env[key] = val; } delete globalThis.__diAuthTest; });
const { hashPassword, verifySession } = await import('../src/lib/crypto.ts');
const { POST: login } = await import('../src/app/api/auth/login/route.ts');
const { POST: logout } = await import('../src/app/api/auth/logout/route.ts');
const { GET: me } = await import('../src/app/api/auth/me/route.ts');
const { guard } = await import('../src/lib/auth.ts');
const pw = 'test-password-only';
state.user = { id: 'admin', username: 'admin', name: 'Administrator', email: '', role: 'Admin', status: 'Active', source: 'local', passwordHash: hashPassword(pw) };
function request(password = pw) { return new Request('http://example.test/api/auth/login', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ username: 'admin', password }) }); }
function configure(value, env = 'production') { process.env.NODE_ENV = env; if (value === undefined) delete process.env.COOKIE_SECURE; else process.env.COOKIE_SECURE = value; state.token = undefined; state.user.status = 'Active'; state.user.role = 'Admin'; }
for (const [label, override, env, secure] of [
  ['production HTTP override', 'false', 'production', false],
  ['production HTTPS override', 'true', 'production', true],
  ['production default', undefined, 'production', true],
  ['invalid production setting retains secure default', 'invalid', 'production', true],
  ['development default', undefined, 'development', false],
  ['development explicit HTTPS', 'true', 'development', true],
]) test(label, async () => {
  configure(override, env);
  const r = await login(request());
  assert.equal(r.status, 200);
  assert.equal(r.body.user.username, 'admin');
  assert.equal(r.body.user.passwordHash, undefined);
  assert.equal(r.cookie.name, 'di_inventory_session');
  assert.deepEqual(r.cookie.options, { httpOnly: true, sameSite: 'lax', secure, path: '/di-inventory', maxAge: 43200 });
  assert.equal(verifySession(r.cookie.value)?.uid, 'admin');
  assert.ok(state.user.lastLogin instanceof Date);
  state.token = r.cookie.value;
  const m = await me();
  assert.equal(m.status, 200); assert.equal(m.body.user.role, 'Admin');
  const out = await logout();
  assert.equal(out.cookie.value, '');
  assert.deepEqual(out.cookie.options, { ...r.cookie.options, maxAge: 0 });
  state.token = undefined;
  assert.equal((await me()).status, 401);
});
test('wrong password does not create a cookie', async () => { configure('false'); const r = await login(request('incorrect')); assert.equal(r.status, 401); assert.equal(r.cookie, null); });
test('inactive account cannot authenticate', async () => { configure('false'); state.user.status = 'Inactive'; const r = await login(request()); assert.equal(r.status, 403); assert.equal(r.cookie, null); });
test('invalid token and inactive user are rejected; viewer cannot access admin guard', async () => { configure('false'); const r = await login(request()); state.token = r.cookie.value + 'bad'; assert.equal((await me()).status, 401); state.token = r.cookie.value; state.user.status = 'Inactive'; assert.equal((await me()).status, 401); state.user.status = 'Active'; state.user.role = 'Viewer'; assert.equal((await guard('Admin')).res.status, 403); });
test('malformed hashes and session tokens are rejected', async () => {
  const { verifyPassword, signSession } = await import('../src/lib/crypto.ts');
  for (const h of ['scrypt$aa$zz', 'scrypt$aa$00', 'scrypt$'+'a'.repeat(32)+'$'+'a'.repeat(128)+'$extra']) assert.equal(verifyPassword(pw,h),false);
  assert.equal(verifySession(signSession('admin')+'.extra'),null);
});
test('LDAP source cannot authenticate using a leftover local hash', async () => {
  configure('false'); state.user.source='ldap';
  try { assert.equal((await login(request())).status,401); } finally { state.user.source='local'; }
});

test('Editor permission revocation applies to subsequent API requests; Admin cannot be locked out and Viewer cannot escalate',async()=>{configure('false');const r=await login(request());state.token=r.cookie.value;state.user.role='Editor';assert.equal((await guard('Editor','tools')).ok,true);state.editorPermissions.tools=false;try{assert.equal((await guard('Editor','tools')).res.status,403);assert.equal((await guard('Editor','inventory')).ok,true);state.user.role='Viewer';assert.equal((await guard('Editor','tools')).res.status,403);state.user.role='Admin';assert.equal((await guard('Editor','tools')).ok,true);}finally{state.editorPermissions.tools=true;configure('false');}});
