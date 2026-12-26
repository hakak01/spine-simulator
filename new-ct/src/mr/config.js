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

// ---------- patient view ----------
export const PATIENT_VIEWS = ['hidden', 'ghost', 'solid'];
export const GHOST_SKIN_OPACITY = 0.25;                  // GHOST: skin at 25 % + bones

// ---------- C-arm screen placement in MR ----------
// The screen starts just beyond the far side of the block, in the line of sight, facing the user.
export const BLOCK_HALF_WIDTH_M = 0.15;                  // block centre to its far edge (30 cm wide block)
export const MONITOR_BEYOND_FAR_EDGE_M = 0.2;            // screen this far beyond the far edge (horizontal)
export const PICTURE_M = 0.42;                           // side of the X-ray picture in MR
export const VIEW2_X_M = 0.42;                           // the second picture (2 VIEWS: lateral), beside the first, on the needle hand's side
export const VIEW2_Z_M = 0.07;
export const VIEW2_TURN_RAD = 0.35;                      // ... turned toward the user
export const MONITOR_SCREEN_ABOVE_TOP_M = 0.33;          // screen centre this high above the block top / skin
export const MONITOR_SCREEN_Y_IN_GROUP_M = 0.03;         // the screen centre sits this high in the monitor group (src/xr.js)

// ---------- MR panel (beside the picture, on the C-arm hand's side) ----------
export const MR_PANEL_PX = [900, 1000];                  // canvas size
export const MR_PANEL_WIDTH_M = 0.46;
export const MR_PANEL_X_M = 0.44;                        // from the picture centre, in the monitor group
export const MR_PANEL_Z_M = 0.11;
export const MR_PANEL_TURN_RAD = 0.5;

// ---------- controllers ----------
// Quest gamepad: [0] trigger, [1] grip, [3] stick click, [4] A/X, [5] B/Y; axes[2], axes[3] = stick
export const BTN = { trigger: 0, grip: 1, stick: 3, a: 4, b: 5 };
export const STICK_DEAD = 0.15;                          // stick dead zone (same as VR)
export const HUB_TURN_RAD_PER_S = Math.PI / 2;           // needle controller stick left/right (same as VR)
export const CARM_TURN_DEG_PER_S = [30, 20];             // C-arm controller stick: oblique, tilt (same as VR)
export const CARM_MOVE_M_PER_S = 0.08;                   // C-arm controller trigger + stick: move (same as VR)
// holding the C-arm model with the grip (carmgrab.js)
export const CARM_GRAB_REACH_M = 2;                      // the laser holds it up to this far away
export const CARM_GRAB_BACK_M = 0.1;                     // the laser starts this far behind the controller: a hand ON the C-arm holds it too
export const CARM_CLEAR_OPACITY = 0.07;                  // the C-arm is see-through while it hides the needle or the X-ray screen
export const CARM_CLEAR_S = 0.5;                         // ... and this long after
export const CARM_AWAY_S = 1;                            // no C-arm model at all while the needle is at the patient, and this long after
export const CARM_GRAB_TILT_MIN_SIDE = 0.35;             // within about 20 degrees of a lateral the hand only changes the oblique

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

// ---------- needle input smoothing (One Euro, Kn33-arthos defaults; used for the needle only, never for calibration) ----------
export const FILTER_DEFAULT = { on: true, minCutoffHz: 1.5, beta: 20 };

// ---------- haptics ----------
export const BUZZ_CLICK = [0.6, 80];                     // [strength 0..1, ms] start / stop recording
export const BUZZ_DONE = [1, 150];

// ---------- block calibration (session 2, SPEC.md feature 3) ----------
// Stickers on the block top: 1 = head end near corner, 2 = head end far corner, 3 = foot end near corner.
export const TOUCH_SAMPLE_S = 0.5;                       // touch a sticker / the foam: average this long (Kn33-arthos Sampler)
export const TOUCH_MAX_SPREAD_M = 0.003;                 // ... the tip must stay within 3 mm, or touch again
export const STICKER_MIN_APART_M = 0.25;                 // warn if 1-2 or 1-3 are closer than this
export const STICKER_ANGLE_TOL_DEG = 10;                 // warn if the corner at sticker 1 is not 90° within this
export const BLOCK_TILT_WARN_DEG = 15;                   // warn if the block top is tilted more than this (wrong touch?)
export const STICKER_CHECK_PASS_MM = 3;                  // "Check: touch sticker 1": pass at or under this
export const ANCHOR_FOLLOW_M = 0.0002;                   // follow the Quest anchor when it moved more than 0.2 mm (Kn33-arthos)

// ---------- patient on the block ----------
export const SHIFT_STEP_MM = 20;                         // "Shift patient" buttons: 2 cm (fresh foam)
export const SHIFT_EDGE_MARGIN_M = 0.04;                 // the foramen stays at least this far inside the block edges
export const SKIN_MATCH_LIMIT_MM = 60;                   // "Match skin here" moves the patient up / down at most this much
export const SKIN_SCAN_ABOVE_M = 0.25;                   // skin search: from this far above the foramen ...
export const SKIN_SCAN_BELOW_M = 0.05;                   // ... down to this far below it (sim world, vertical)
export const SKIN_SCAN_STEP_M = 0.001;                   // 1 mm steps, then refined to 0.1 mm

// ---------- block outline in the room ----------
export const OUTLINE_LIFT_M = 0.002;                     // outline drawn this far above the block top (no flicker)
export const STICKER_BALL_RADIUS_M = 0.005;
export const STICKER_COLORS = [0x3fe07a, 0x4fc3ff, 0xffa64d];   // sticker 1, 2, 3
export const TARGET_CROSS_M = 0.02;                      // magenta cross over the foramen: arm length
export const LABEL_SIZE_M = 0.03;                        // sticker number / HEAD label height

// ---------- the rod drives the needle (session 3, SPEC.md feature 4) ----------
export const ENTRY_MIN_MM = 1;                           // the needle enters when the real tip is this far inside the virtual skin
export const ENTRY_SCAN_MAX_MM = 150;                    // search back along the rod this far for the skin surface
export const ROD_DEPTH_DEADBAND_MM = 0.5;                // the needle follows the real depth only when it differs by more than this
export const ROD_AIM_MIN_DEG = 0.05;                     // re-aim the needle only when the rod direction changed this much
export const OVERSHOOT_WARN_MM = 3;                      // pushed this far past the bone stop: red message
export const LEAVE_SKIN_MM = 5;                          // the needle leaves the skin when the real tip is this far back out of it
export const XRAY_NEAR_M = 0.3;                          // out of the skin the needle is on the X-ray when its tip is this near the target
export const XRAY_MOVE_MM = 1, XRAY_MOVE_DEG = 0.5;      // ... and the live picture is made again when the needle moved this much
export const REST_ON_FOAM_MM = 3;                        // the rod tip rests on the foam when within this of its top
export const REST_MARGIN_M = 0.02;                       // ... and over the block top (outline + this)
export const TRACK_LOST_S = 1;                           // no controller pose for this long: say so, if the tip has to follow the hand now
export const TRACK_MSG_S = 1.5;                          // "Controller not seen" message repeats this often
export const FULLY_IN_MSG_S = 2;
// the tip sticks to the skin (new-ct/): trigger = push in, grip = slide, pull back, lift off; else only the angle follows the rod
export const STEADY = { minCutoffHz: 0.5, beta: 4 };     // One Euro against hand tremor, tip stuck, only the angle follows: about a tenth of the shake is left
export const MOVING = { minCutoffHz: 1, beta: 10 };      // ... trigger or grip held, or in the air: less smoothing, less lag
export const PUSH_MM_PER_S = [3, 15];                    // trigger: the needle goes in by itself, light press .. full press
export const PUSH_AWAY_WAIT_S = 0.3;                     // ... rod away from the needle: only after this long (a click that missed a button pushes nothing)
export const ROD_NEAR_M = 0.08;                          // rod tip further than this from the needle (tip to hub): its angle is let go, it stays as it is
export const AIM_MAX_UP = 0.1;                           // the needle never points up out of the patient (y of its direction)
export const LIFT_OFF_MM = 2;                            // grip: the tip leaves the skin when the rod tip is this far above it
export const GLIDE_S = 0.1;                              // grip: the needle tip glides to the rod tip in about this time
export const MSG_LOST = 'Controller not seen - look at your hands';
