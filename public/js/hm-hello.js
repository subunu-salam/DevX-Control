// The greeting is asked for once per visit and shared by the full Harbormaster screen and the side chat.
import { api } from './api.js';

let pending = null; let at = 0;
export function getHello({ fresh = false } = {}) {
  if (!pending || fresh || Date.now() - at > 20000) {
    at = Date.now();
    pending = api('/voice/hello').catch((e) => { pending = null; throw e; });
  }
  return pending;
}
