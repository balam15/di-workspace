// Only mounted on the mode-0600 Unix control socket. Public HTTP remains blocked in app.ts.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { session } from '../../../auth-schema';
import { auth, getAuthDrizzleDb } from './auth';
import { getDataRoot, HOMES_DIRS } from '../config/paths';
import { getMailDomain, getServerConfig, isSetupRequired } from '../config/server-config';
import { completeSetup } from '../setup/setup';
import { getUserByEmail, getUserById, getOrgRole, isGuest } from '../user';
import { getLogins } from '../user/member';
import { ApiError } from '../core/errors';
import { verifyAdmission } from './di-native-wire.mjs';

const ORG = 'DI Workspace';
let busy = false;
async function exclusive<T>(run: () => Promise<T>): Promise<T> {
    if (busy) throw new ApiError(409, 'DI native operation busy');
    busy = true;
    try { return await run(); } finally { busy = false; }
}
export function bootstrapDiNative() {
    return exclusive(async () => {
        if (!/^[a-f0-9]{64}$/.test(process.env['DI_NATIVE_CHECK_KEY'] || '')) throw new ApiError(503, 'Native diagnostic key unavailable');
        if (!isSetupRequired()) {
            if (getServerConfig()?.orgName !== ORG) throw new ApiError(409, 'Existing non-DI organization; refusing setup');
            return { status: 'already-initialized' };
        }
        const db = getAuthDrizzleDb().$client;
        // Upstream completeSetup clears auth rows. Never invoke it on a nonempty identity database or existing homes.
        const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
        for (const {name} of tables) {
            if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new ApiError(409, 'Unexpected table; refusing setup');
            if (db.query<{ n: number }, []>(`SELECT count(*) AS n FROM "${name}"`).get()?.n) throw new ApiError(409, 'Nonempty auth database; refusing setup');
        }
        for (const dir of HOMES_DIRS) {
            const home = join(getDataRoot(), dir);
            if (existsSync(home) && readdirSync(home).length) throw new ApiError(409, 'Existing home data; refusing setup');
        }
        // Required by upstream setup; random owner password is never returned or used for LDAP accounts.
        await completeSetup({ orgName: ORG, storageType: 'local-id', adminUsername: 'di-engine-owner', adminName: 'DI Engine Owner', adminPassword: randomBytes(48).toString('base64url') });
        return { status: 'initialized' };
    });
}
export function checkDiNative(input: { ticket: string }) {
    return exclusive(async () => {
        let claim;
        try { claim = verifyAdmission(input.ticket, process.env['DI_NATIVE_CHECK_KEY'] || ''); } catch { throw new ApiError(403, 'Native diagnostic proof invalid or expired'); }
        if (getServerConfig()?.orgName !== ORG) throw new ApiError(409, 'Initialize DI Workspace organization first');
        const db = getAuthDrizzleDb().$client;
        db.run('CREATE TABLE IF NOT EXISTS di_native_identity (di_uid TEXT PRIMARY KEY, eigen_uid TEXT UNIQUE NOT NULL)');
        db.run('CREATE TABLE IF NOT EXISTS di_native_nonce (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
        db.run('DELETE FROM di_native_nonce WHERE expires <= ?', [Math.floor(Date.now()/1000)]);
        // Nonce consumed before creating any user; failure requires a fresh ticket.
        const consumed = db.run('INSERT OR IGNORE INTO di_native_nonce(nonce,expires) VALUES (?,?)', [claim.nonce,claim.exp]);
        if (consumed.changes !== 1) throw new ApiError(409, 'Native diagnostic proof already used');
        const uid = claim.uid.toLowerCase();
        const email = `di-${uid.replace(/-/g,'')}@${getMailDomain()}`;
        const mapped = db.query<{eigen_uid:string},[string]>('SELECT eigen_uid FROM di_native_identity WHERE di_uid=?').get(uid);
        let user = mapped ? await getUserById(mapped.eigen_uid) : null;
        if (mapped && (!user || user.email !== email)) throw new ApiError(409, 'Native identity mapping inconsistent');
        if (!mapped) {
            if (await getUserByEmail(email)) throw new ApiError(409, 'Native identity collision; refusing account adoption');
            // Native member endpoint runs the user hooks but does not link any password/SSO credential.
            const created = await auth.api.createMember({ body: { name: claim.username, email } });
            user = await getUserById(created.user.id);
            if (!user) throw new ApiError(503, 'Native account creation failed');
            db.run('INSERT INTO di_native_identity(di_uid,eigen_uid) VALUES (?,?)', [uid,user.id]);
        }
        if (!user || user.deactivatedAt || isGuest(user) || (await getOrgRole(user.id)) !== 'member' || getLogins(user.id).length !== 0) throw new ApiError(403,'Native member not eligible');
        const result = await auth.api.diNativeSessionCheck({ body:{userId:user.id}, asResponse:true });
        if (!result.ok) throw new ApiError(503,'Native session creation failed');
        const payload = await result.json() as {sessionId?:string};
        const sessionId = payload.sessionId;
        if (!sessionId) throw new ApiError(503,'Native session ID missing');
        const cookie = result.headers.getSetCookie().find(c => c.split('=')[0].endsWith('.session_token'))?.split(';')[0];
        try {
            if (!cookie) throw new ApiError(503,'Native session cookie missing');
            const actual = await auth.api.getSession({ headers: new Headers({cookie}), query: {disableRefresh:true,disableCookieCache:true} });
            if (actual?.user.id !== user.id || actual.session.id !== sessionId) throw new ApiError(503,'Native session identity mismatch');
        } finally {
            await getAuthDrizzleDb().delete(session).where(eq(session.id,sessionId));
        }
        const revoked = await auth.api.getSession({ headers:new Headers({cookie:cookie!}), query: {disableRefresh:true,disableCookieCache:true} });
        if (revoked) throw new ApiError(503,'Native session revocation failed');
        return { status:'pass', role:claim.role, format:claim.format, version:claim.version, nativeRole:'member', identity:mapped?'existing':'created', session:'verified-and-revoked' };
    });
}
