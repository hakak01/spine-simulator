// MR settings, saved in this browser (localStorage 'spine-mr-settings-v1'), with Export / Import as a JSON file.
// Exports `settings` and `changed()`: the names the copied Kn33-arthos calibration.js imports from './settings.js'.
// All lengths are in METRES (grip frame of each controller for the rods). See SPEC.md section 9.
import { MR_SETTINGS_KEY, FILTER_DEFAULT } from './config.js';

/** One controller's rod calibration (same keys as Kn33-arthos settings.calib, plus source). */
export function rodDefaults() {
  return {
    hasTip: false, tipM: [0, 0, -0.165],    // rod tip in the grip frame
    hasAxis: false, axis: [0, 0, -1],       // rod direction (unit), controller -> tip
    tipRmsMM: 0, swingDeg: 0, tipSamples: 0,
    axisErrDeg: 0, twistDeg: 0, offAxisMM: 0,
    date: '',                               // when it was calibrated
    source: '',                             // 'own' (calibrated here) or 'knee app' (imported)
  };
}

export function defaults() {
  return {
    version: 1,
    needleHand: 'right',                    // the controller with the rod: 'right' | 'left'
    patientView: 'hidden',                  // 'hidden' | 'ghost' | 'solid'
    showTable: true,                        // the virtual table under the patient (not when the patient is hidden)
    showCarm: true,                         // the C-arm model in MR (hold it with the grip)
    filter: { ...FILTER_DEFAULT },          // One Euro smoothing of the needle controller (the needle only, never the calibration)
    rods: { right: rodDefaults(), left: rodDefaults() },
    // session 2: the block (room positions of the 3 stickers at calibration, m) and the patient on it
    standSide: 'left',                      // I stand on the patient's 'left' | 'right' side
    showOutline: true,                      // block outline, sticker balls and the foramen cross in the room
    block: blockDefaults(),
    shiftMM: [0, 0],                        // patient shift on the block: [toward the head, toward the patient's left]
    skin: { has: false, liftMM: 0, root: '', side: '', date: '' },   // "Match skin here": patient moved up (+) / down (-)
    showDebug: false,                       // session 3: NEEDLE page shows real depth, needle depth, overshoot, tracking
  };
}

/** The block: stickers 1, 2, 3 (room, m), the Quest anchor at sticker 1 (stickers in its frame), last sticker 1 check. */
export function blockDefaults() {
  return {
    has: false, p1: [0, 0, 0], p2: [0, 0, 0], p3: [0, 0, 0], date: '',
    anchorId: '', relHas: false, rel: { p1: [0, 0, 0], p2: [0, 0, 0], p3: [0, 0, 0] },
    check: { has: false, mm: 0, pass: false, date: '' },
  };
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

/** Values of `src` over `def`, key by key; only keys that exist in `def`, with the same kind of value. */
function merge(def, src) {
  if (!isObj(src)) return def;
  for (const k of Object.keys(def)) {
    const d = def[k], s = src[k];
    if (s === undefined || s === null) continue;
    if (isObj(d)) merge(d, s);
    else if (Array.isArray(d)) { if (Array.isArray(s) && s.length === d.length && s.every((x) => typeof x === 'number' && isFinite(x))) def[k] = s.slice(); }
    else if (typeof d === typeof s) def[k] = s;
  }
  return def;
}

function storage() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }

function load() {
  const st = storage();
  let saved = null;
  try { saved = st ? JSON.parse(st.getItem(MR_SETTINGS_KEY) || 'null') : null; } catch (e) { saved = null; }
  return merge(defaults(), saved);
}

export const settings = load();
const listeners = new Set();

/** Save now and tell the panels to redraw. */
export function changed() {
  const st = storage();
  try { if (st) st.setItem(MR_SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* storage full or blocked */ }
  for (const f of listeners) { try { f(); } catch (e) { console.error(e); } }
}

export function onChange(f) { listeners.add(f); }

export function exportJSON() { return JSON.stringify(settings, null, 2); }

/** Load settings from a JSON text (Import). Unknown keys are ignored. Returns { ok, reason }. */
export function importJSON(text) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) { return { ok: false, reason: 'This file is not JSON.' }; }
  if (!isObj(obj) || !isObj(obj.rods)) return { ok: false, reason: 'This is not a spine MR settings file.' };
  const fresh = merge(defaults(), obj);
  for (const k of Object.keys(settings)) delete settings[k];
  Object.assign(settings, fresh);
  changed();
  return { ok: true, reason: '' };
}

/** Forget the block (and the patient's shift and skin match). The Quest anchor is deleted by src/mr/block.js. */
export function clearBlock() {
  settings.block = blockDefaults(); settings.shiftMM = [0, 0]; settings.skin = defaults().skin; changed();
}

/** Forget one controller's rod calibration. */
export function clearRod(hand) { settings.rods[hand] = rodDefaults(); changed(); }
