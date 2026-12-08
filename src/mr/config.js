// Mixed reality (MR) mode: every constant in one place, named so it can be tuned.
// Lengths are metres unless the name ends in MM (millimetres). Angles in degrees unless the name says RAD.
// See SPEC.md for what each feature does.

// ---------- storage ----------
export const MR_SETTINGS_KEY = 'spine-mr-settings-v1';   // this app's MR settings (read + write)
export const KNEE_SETTINGS_KEY = 'knee-mr-settings-v1';  // Kn33-arthos settings, same origin: READ ONLY, never written

// ---------- when MR is offered ----------
export const MR_UA_PATTERN = /OculusBrowser|Quest/i;     // Quest Browser user agent (phones never see MR)
export const MR_URL_FLAG = 'mr';                         // ?mr=1 also shows MR (testing on other browsers)
// session options, as Kn33-arthos js/xr.js
export const MR_SESSION_INIT = { optionalFeatures: ['local-floor', 'anchors'] };
export const MR_SHOW_CARM_MODEL = false;                 // the virtual C-arm hides the real block, so it is off in MR

// ---------- patient view ----------
export const PATIENT_VIEWS = ['hidden', 'ghost', 'solid'];
export const GHOST_SKIN_OPACITY = 0.25;                  // GHOST: skin at 25 % + bones

// ---------- C-arm screen placement in MR ----------
// The screen starts just beyond the far side of the block, in the line of sight, facing the user.
export const BLOCK_HALF_WIDTH_M = 0.15;                  // block centre to its far edge (30 cm wide block)
export const MONITOR_BEYOND_FAR_EDGE_M = 0.2;            // screen this far beyond the far edge (horizontal)
export const MONITOR_SCREEN_ABOVE_TOP_M = 0.45;          // screen centre this high above the block top / skin
export const MONITOR_SCREEN_Y_IN_GROUP_M = 0.03;         // the screen centre sits this high in the monitor group (src/xr.js)

// ---------- MR panel (right of the C-arm screen) ----------
export const MR_PANEL_PX = [768, 1300];                  // canvas size
export const MR_PANEL_WIDTH_M = 0.4;
export const MR_PANEL_POS = [0.5, -0.17, 0.04];          // in the monitor group (mirror of the setup panel)
export const MR_PANEL_TURN_RAD = -0.35;

// ---------- controllers ----------
// Quest gamepad: [0] trigger, [1] grip, [3] stick click, [4] A/X, [5] B/Y; axes[2], axes[3] = stick
export const BTN = { trigger: 0, grip: 1, stick: 3, a: 4, b: 5 };
export const STICK_DEAD = 0.15;                          // stick dead zone (same as VR)
export const HUB_TURN_RAD_PER_S = Math.PI / 2;           // needle controller stick left/right (same as VR)
export const CARM_TURN_DEG_PER_S = [30, 20];             // C-arm controller stick: oblique, tilt (same as VR)
export const CARM_MOVE_M_PER_S = 0.08;                   // C-arm controller trigger + stick: move (same as VR)

// ---------- rod (needle) calibration ----------
// Grip point (middle of the handle) to the controller front, measured on the user's Quest 3 (Kn33-arthos js/settings.js)
export const GRIP_TO_FRONT_M = 0.045;
export const ROD_AXIS_MIN_FORWARD = 0.2;                 // rods pointing almost sideways: length along the rod is not trusted
export const TIP_CHECK_S = 3;                            // tip check: rock this long
export const TIP_CHECK_TRIM_S = 0.25;                    // drop this much at the start and end (trigger jolt)
export const TIP_CHECK_MIN_SAMPLES = 90;                 // about 1.5 s at 72 Hz after trimming
export const TIP_CHECK_MIN_SWING_DEG = 10;               // rock at least this much (a smaller rock cannot find the tip)
export const TIP_CHECK_MAX_SHIFT_MM = 3;                 // more than this: recalibrate
export const ROD_MARKER_RADIUS_M = 0.003;                // sphere on the calibrated tip

// ---------- needle input smoothing (One Euro, Kn33-arthos defaults; used from session 3) ----------
export const FILTER_DEFAULT = { on: true, minCutoffHz: 1.5, beta: 20 };

// ---------- haptics ----------
export const BUZZ_CLICK = [0.6, 80];                     // [strength 0..1, ms] start / stop recording
export const BUZZ_DONE = [1, 150];
