#!/usr/bin/env python3
"""Generate a pinned, reduced build context from the user's own upstream archive."""
import argparse, hashlib, json, os, pathlib, re, shutil, stat, tempfile, zipfile
SHA = '486348ec673b2cfbec6cdb36328d400f553f0c5472f9bafd9e740bc15db2463d'
ROOT = 'eigen-0.5.2'
APPS = {'api', 'docs', 'sheets', 'slides'}
ROOT_FILES = {'package.json','bun.lock','.bun-version','LICENSE.txt','README.md','CHANGELOG.md','tsconfig.json','assets.d.ts','react-css-properties.d.ts','vite.shared.config.ts','vite.security-headers.ts','biome.jsonc'}
WEB_ASSETS = {'app-icon.svg','favicon.svg','safari-pinned-tab.svg','site.webmanifest'}

def selected(p):
    if any(n in {'.git','node_modules','dist','coverage','test','tests','__tests__'} or n.startswith('.env') for n in p): return False
    if p[-1].endswith(('.test.ts','.test.tsx','.spec.ts','.spec.tsx')): return False
    if len(p)==1: return p[0] in ROOT_FILES
    if p[0] in {'packages','patches','scripts'}: return True
    if p[0]=='apps':
        return p[1] in APPS or (len(p)==3 and p[2]=='package.json') or (len(p)==4 and p[1:3]==('index','public') and p[3] in WEB_ASSETS)
    return p==('docker','soak','package.json')

def replace_once(path,old,new):
    s=path.read_text(); assert s.count(old)==1, f'Unexpected upstream source: {path}'; path.write_text(s.replace(old,new))

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('archive',type=pathlib.Path); ap.add_argument('plugin',type=pathlib.Path); a=ap.parse_args()
    h=hashlib.sha256()
    with a.archive.open('rb') as f:
        for block in iter(lambda: f.read(1024*1024), b''): h.update(block)
    digest=h.hexdigest()
    if digest!=SHA: raise SystemExit(f'Unexpected SHA256: {digest}; use exact supplied v0.5.2 archive')
    if not (a.plugin/'Dockerfile').is_file(): raise SystemExit('Plugin Dockerfile missing; apply deployment patch first')
    target=a.plugin/'vendor'
    if target.exists(): raise SystemExit(f'{target} exists; will not overwrite. Move it aside first.')
    tmp=pathlib.Path(tempfile.mkdtemp(prefix='.vendor-',dir=a.plugin))
    try:
        with zipfile.ZipFile(a.archive) as z:
            if z.testzip() is not None: raise ValueError('Bad ZIP CRC')
            for info in z.infolist():
                p=pathlib.PurePosixPath(info.filename)
                if p.is_absolute() or '..' in p.parts or '\\' in info.filename or p.parts[0]!=ROOT: raise ValueError('Unexpected archive entry')
                if info.is_dir(): continue
                if stat.S_ISLNK(info.external_attr>>16): raise ValueError('Symlink in archive')
                parts=p.parts[1:]
                if not selected(parts): continue
                path=tmp.joinpath(*parts); path.parent.mkdir(parents=True,exist_ok=True)
                with z.open(info) as src,path.open('xb') as dst: shutil.copyfileobj(src,dst)
        assert json.loads((tmp/'package.json').read_text())['version']=='0.5.2'
        assert (tmp/'.bun-version').read_text().strip()=='1.4.5'
        lock=(tmp/'bun.lock').read_text()
        if re.search(r'(?i)(https?://|git\+|github:|file:|link:)',lock): raise ValueError('Unexpected non-registry lockfile dependency')
        # Keep all workspace manifests so frozen-lockfile can resolve unchanged upstream graph.
        # Preserve API type graph (shared UI clients refer to its routers), but block every HTTP route except health.
        replace_once(tmp/'apps/api/src/app.ts', '    // serverTiming() leaks phase timings', '''    // DI Workspace engine staging: no user HTTP or WebSocket API until LDAP/RBAC bridge is reviewed.
    .onRequest(({ request }) => {
        if (request.method !== 'GET' || new URL(request.url).pathname !== '/health') {
            return new Response('DI Workspace integration not enabled', { status: 404 });
        }
    })
    // serverTiming() leaks phase timings''')
        replace_once(tmp/'apps/api/src/server.ts','    port: Number(process.env[\'EIGEN_API_PORT\']) || 8000,',"    hostname: '127.0.0.1',\n    port: Number(process.env['EIGEN_API_PORT']) || 8000,")
        for app in APPS:
            assert (tmp/'apps'/app/'package.json').is_file()
        (tmp/'DI-UPSTREAM-SHA256').write_text(SHA+'\n')
        os.rename(tmp,target)
        print(f'Prepared {sum(p.is_file() for p in target.rglob("*"))} files from verified Eigen 0.5.2; size={sum(p.stat().st_size for p in target.rglob("*") if p.is_file())} bytes')
    finally:
        if tmp.exists(): shutil.rmtree(tmp)
if __name__=='__main__': main()
