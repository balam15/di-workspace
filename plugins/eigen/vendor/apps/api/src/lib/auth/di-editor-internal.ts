import {randomBytes} from 'node:crypto';
export const INTERNAL_EDITOR_HEADER=randomBytes(32).toString('hex');
