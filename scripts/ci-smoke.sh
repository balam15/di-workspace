#!/usr/bin/env bash
# Isolated disposable integration test. Never uses existing data, GFS2, host ports or external DB.
set -euo pipefail
set +x
umask 077
[[ $# == 2 ]] || { echo 'Usage: ci-smoke.sh APP_IMAGE DB_TEST_IMAGE'; exit 1; }
appimage=$1; dbimage=$2
id="di-ci-$(date +%s)-$$"
net="$id-net"; db="$id-db"; app1="$id-app1"; app2="$id-app2"
tmp=$(mktemp -d)
cleanup(){ podman rm -fv "$app1" "$app2" "$db" >/dev/null 2>&1 || true; podman network rm "$net" >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
pass=$(openssl rand -hex 24); admin=$(openssl rand -hex 24); secret=$(openssl rand -hex 32)
cat > "$tmp/db.env" <<CFG
POSTGRES_USER=di_ci
POSTGRES_PASSWORD=$pass
POSTGRES_DB=di_ci
CFG
cat > "$tmp/app.env" <<CFG
DATABASE_URL=postgresql://di_ci:$pass@$db:5432/di_ci?schema=public
APP_SECRET=$secret
ADMIN_PASSWORD=$admin
COOKIE_SECURE=false
DRAWIO_URL=http://drawio.invalid
ALLOW_DEMO_RESEED=false
CFG
podman network create "$net" >/dev/null
podman run -d --name "$db" --network "$net" --env-file "$tmp/db.env" "$dbimage" >/dev/null
# Start both replicas together to exercise schema initialization serialization.
podman run -d --name "$app1" --network "$net" --env-file "$tmp/app.env" "$appimage" >/dev/null
podman run -d --name "$app2" --network "$net" --env-file "$tmp/app.env" -e COOKIE_SECURE=true "$appimage" >/dev/null
ready(){ for ((i=0;i<90;i++)); do if podman exec "$1" node -e 'fetch("http://127.0.0.1:3000/di-inventory/api/health/ready").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))' >/dev/null 2>&1; then return 0; fi; sleep 2; done; return 1; }
ready "$app1" && ready "$app2" || { echo '[FAIL] replicas not ready'; podman logs --tail 80 "$db"; podman logs --tail 80 "$app1"; podman logs --tail 80 "$app2"; exit 1; }
podman exec -i -e CI_PEER="$app2" "$app1" node <<'NODE'
const assert=require('node:assert/strict');
const base='http://127.0.0.1:3000', peer='http://'+process.env.CI_PEER+':3000';
const pw=process.env.ADMIN_PASSWORD;
async function req(path, method='GET',body, cookie, host=base){return fetch(host+"/di-inventory"+(path==="/"?"":path),{method,redirect:'manual',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(cookie?{cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
async function main(){
  assert.equal((await req('/api/auth/me')).status,401);
  const anon=await req('/'); assert.ok([307,308].includes(anon.status)); assert.match(anon.headers.get('location'), /\/di-inventory\/login$/);
  const html=await (await req('/login')).text(); assert.match(html,/\/di-inventory\/_next\//);
  assert.equal((await req('/api/auth/login','POST',{username:'admin',password:'invalid'})).status,401);
  const login=await req('/api/auth/login','POST',{username:'admin',password:pw});assert.equal(login.status,200);
  const raw=login.headers.getSetCookie().find(x=>x.startsWith('di_inventory_session='));assert.ok(raw);assert.match(raw,/HttpOnly/i);assert.match(raw,/Path=\/di-inventory(?:;|$)/i);assert.doesNotMatch(raw,/;\s*Secure(?:;|$)/i);
  const cookie=raw.split(';')[0];
  const httpsLogin=await req('/api/auth/login','POST',{username:'admin',password:pw},undefined,peer);assert.equal(httpsLogin.status,200);assert.match(httpsLogin.headers.getSetCookie()[0],/;\s*Secure(?:;|$)/i);
  assert.equal((await req('/api/auth/me','GET',undefined,cookie,peer)).status,200);
  assert.equal((await req('/','GET',undefined,cookie)).status,200);
  const users=await (await req('/api/users','GET',undefined,cookie)).json();assert.equal(users.length,1);
  assert.equal((await req('/api/admin/reseed','POST',{},cookie)).status,403);
  for (const kind of ['servers','licenses','ssl','proxy']) {
    const body={id:'ci-'+kind,app:'CI',env:'DEV',project:'CI',host:'ci-host',name:'CI',expiry:'2030-01-01',status:'Active',enabled:'Yes'};
    let response=await req('/api/'+kind,'POST',body,cookie);assert.equal(response.status,201,kind+' create');
    const rows=await (await req('/api/'+kind,'GET',undefined,cookie,peer)).json();assert.ok(rows.some(x=>x.id===body.id&&x.app==='CI'),kind+' peer read');
    response=await req('/api/'+kind+'/'+body.id,'PUT',{...body,app:'CI-updated'},cookie,peer);assert.equal(response.status,200,kind+' update');
    const updated=await (await req('/api/'+kind,'GET',undefined,cookie)).json();assert.ok(updated.some(x=>x.id===body.id&&x.app==='CI-updated'),kind+' update read');
    assert.equal((await req('/api/'+kind+'/'+body.id,'DELETE',undefined,cookie)).status,200,kind+' delete');
  }
  let cfg=await req('/api/config','PUT',{days:45},cookie);assert.equal(cfg.status,200);
  assert.equal((await (await req('/api/config','GET',undefined,cookie,peer)).json()).days,45);
  const toolResp=await req('/api/tools','POST',{name:'CI tool',url:'https://example.invalid',sort:3},cookie);assert.equal(toolResp.status,201);
  const tool=await toolResp.json();assert.equal(tool.sort,3);
  assert.equal((await req('/api/tools/'+tool.id,'PUT',{sort:4},cookie,peer)).status,200);
  assert.equal((await req('/api/tools/'+tool.id,'DELETE',undefined,cookie)).status,200);
  const xml='<mxfile><diagram name="Smoke"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
  let r=await req('/api/diagrams','POST',{name:'CI test',xml},cookie);assert.equal(r.status,201);const d=await r.json();assert.ok(d.updatedAt);
  r=await req('/api/diagrams/'+d.id,'PUT',{xml:xml.replace('Smoke','Updated'),updatedAt:d.updatedAt},cookie,peer);assert.equal(r.status,200);
  r=await req('/api/diagrams/'+d.id,'PUT',{xml,updatedAt:d.updatedAt},cookie);assert.equal(r.status,409);
  const viewerPw='viewer-'+pw; r=await req('/api/users','POST',{username:'ci-viewer',name:'CI Viewer',role:'Viewer',source:'local',password:viewerPw},cookie);assert.equal(r.status,201);
  r=await req('/api/auth/login','POST',{username:'ci-viewer',password:viewerPw});assert.equal(r.status,200);const viewer=r.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await req('/api/users','GET',undefined,viewer)).status,403);
  assert.equal((await req('/api/diagrams','POST',{name:'bad',xml},viewer)).status,403);
  assert.equal((await req('/api/diagrams','GET',undefined,viewer)).status,200);
  assert.equal((await req('/api/s3/download?id=test&scope=key','GET',undefined,viewer)).status,403);
  assert.equal((await req('/api/diagrams/'+d.id,'DELETE',undefined,cookie)).status,200);
  const logout=await req('/api/auth/logout','POST',{},cookie);assert.equal(logout.status,200);assert.match(logout.headers.getSetCookie()[0],/Max-Age=0/i);assert.match(logout.headers.getSetCookie()[0],/Path=\/di-inventory(?:;|$)/i);
  console.log('[PASS] Two-replica bootstrap, login, cookie, shared session, all inventory CRUD, config, tools, diagram CRUD/conflict, RBAC, destructive reseed guard');
}main().catch(e=>{console.error(e.message);process.exitCode=1});
NODE
