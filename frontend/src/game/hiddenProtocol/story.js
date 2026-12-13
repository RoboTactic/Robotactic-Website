import { progressOf } from './engine.js';

/*
  HIDDEN PROTOCOL's story: the operator has entered a system that a virus has taken over, and breaks
  through it one security layer at a time. Everything here is fiction shown on screen: lines of
  "system" text. Nothing is scanned, opened or sent anywhere.

  A line is the terminal text (English, part of the look), its Arabic meaning for players using the
  site in Arabic, and a tone: 'danger' (red, the system pushing back), 'ok' (green, a breach that
  worked) or 'info' (cyan, plain data).
*/
const line = (text, ar, tone = 'info') => ({ text, ar, tone });

export const INTRO = [
  line('CONNECTING TO REMOTE SYSTEM...', 'جارٍ الاتصال بالنظام البعيد…'),
  line('SCANNING SECURITY LAYERS...', 'جارٍ فحص طبقات الحماية…'),
  line('WARNING: UNKNOWN PROCESS DETECTED', 'تحذير: تم اكتشاف تهديد.', 'danger'),
  line('VIRUS SIGNATURE FOUND', 'تم العثور على بصمة فيروس.', 'danger'),
  line('SYSTEM BREACH INITIATED', 'بدأ اختراق النظام.', 'ok'),
];
export const WELCOME = line('WELCOME, OPERATOR_01', 'مرحبًا بك أيها المشغّل.', 'ok');
export const ENDING = [
  line('ALL SECURITY LAYERS BREACHED', 'تم اختراق كل طبقات الحماية.', 'ok'),
  line('ROOT ACCESS GRANTED', 'تم منح صلاحية الجذر.', 'ok'),
  line('DECRYPTING FINAL MESSAGE...', 'جارٍ فك تشفير الرسالة الأخيرة…'),
];

// What happens in each sector: a one-line brief for the sector list, and the lines the system shows as the operator advances.
export const SECTORS = {
  1: {
    brief: ['اكتشاف النظام والدخول إليه.', 'Find the system and get inside.'],
    start: line('ENTRY NODE FOUND. NO ALARM RAISED.', 'تم العثور على منفذ دخول. لا إنذار حتى الآن.'),
    progress: [[0.5, line('MAPPING SYSTEM LAYOUT...', 'جارٍ رسم خريطة النظام…')]],
    cores: line('EXIT PORT UNLOCKED', 'تم فتح المخرج.', 'ok'),
    complete: line('SYSTEM ENTRY: BREACHED', 'تم اختراق طبقة الحماية.', 'ok'),
  },
  2: {
    brief: ['النظام اكتشف وجودك ويحاول منعك.', 'The system has noticed you and is trying to stop you.'],
    start: line('SECURITY ALERT: INTRUDER DETECTED', 'تحذير: تم اكتشاف تهديد. النظام يعرف بوجودك.', 'danger'),
    progress: [[0.35, line('FIREWALL RAISED. FIND THE BREAKER.', 'ارتفع الجدار الناري. ابحث عن القاطع.', 'danger')]],
    firewall: line('FIREWALL BREACHED', 'تم اختراق الجدار الناري.', 'ok'),
    cores: line('EXIT PORT UNLOCKED', 'تم فتح المخرج.', 'ok'),
    complete: line('FIREWALL: BYPASSED', 'تم اختراق طبقة الحماية.', 'ok'),
  },
  3: {
    brief: ['النظام يفقد السيطرة وتظهر أخطاء بصرية.', 'The system is losing control and visual errors appear.'],
    start: line('WARNING: SYSTEM LOSING CONTROL', 'تحذير: النظام يفقد السيطرة.', 'danger'),
    progress: [
      [0.3, line('MEMORY ERRORS SPREADING', 'أخطاء الذاكرة تنتشر. المنصات غير مستقرة.', 'danger')],
      [0.6, line('GRAVITY MODULE CORRUPTED', 'تلف في وحدة الجاذبية: قفزتك أعلى هنا.')],
    ],
    cores: line('EXIT PORT UNLOCKED', 'تم فتح المخرج.', 'ok'),
    complete: line('CORRUPTED SECTOR CROSSED', 'تم اختراق طبقة الحماية.', 'ok'),
  },
  4: {
    brief: ['وصلت إلى طبقات الحماية الداخلية.', 'You have reached the inner defense layers.'],
    start: line('INNER DEFENSE LAYER REACHED', 'وصلت إلى طبقات الحماية الداخلية.'),
    progress: [
      [0.08, line('SWEEP LASERS ONLINE', 'ليزر المسح يعمل. راقب التوقيت.', 'danger')],
      [0.7, line('SYSTEM INTEGRITY: CRITICAL', 'سلامة النظام: حرجة. دفاعاته تنهار.', 'danger')],
    ],
    firewall: line('FIREWALL BREACHED', 'تم اختراق الجدار الناري.', 'ok'),
    cores: line('EXIT PORT UNLOCKED', 'تم فتح المخرج.', 'ok'),
    complete: line('DEEP NETWORK: BREACHED', 'تم اختراق طبقة الحماية.', 'ok'),
  },
  5: {
    brief: ['آخر طبقة حماية قبل الرسالة المخفية.', 'The last security layer before the hidden message.'],
    start: line('FINAL SECURITY LAYER. ROOT IS CLOSE.', 'آخر طبقة حماية. الجذر قريب.', 'danger'),
    progress: [[0.5, line('COUNTERMEASURES AT MAXIMUM', 'الدفاعات في أقصاها.', 'danger')]],
    firewall: line('FIREWALL BREACHED', 'تم اختراق الجدار الناري.', 'ok'),
    cores: line('ROOT ACCESS: UNLOCKED', 'تم فتح صلاحية الجذر. اتجه إلى المخرج.', 'ok'),
    complete: line('ROOT ACCESS GRANTED', 'تم فتح النظام بنجاح.', 'ok'),
  },
};

const COMMON = {
  key: line('ENCRYPTION KEY ACQUIRED', 'حصلت على مفتاح تشفير.'),
  lock: line('SECURITY LOCK: OPEN', 'انفتح القفل الأمني.', 'ok'),
  firewall: line('FIREWALL BREACHED', 'تم اختراق الجدار الناري.', 'ok'),
  checkpoint: line('RESTORE POINT SAVED', 'تم حفظ نقطة العودة.'),
  token: line('INTEGRITY RESTORED', 'استُعيدت نقطة سلامة.', 'ok'),
  hit: line('THREAT CONTACT. INTEGRITY -1', 'أصابك النظام. نقصت سلامتك.', 'danger'),
  critical: line('OPERATOR INTEGRITY: CRITICAL', 'سلامتك حرجة: ضربة واحدة وينقطع الاتصال.', 'danger'),
  gameover: line('CONNECTION TERMINATED BY SYSTEM', 'قطع النظام اتصالك.', 'danger'),
};
const core = (count, total) => line(`DATA CORE ACQUIRED ${count}/${total}`, `نواة بيانات ${count} من ${total}.`);

export const createStory = () => ({ started: false, fired: 0, doors: null, firewallA: true, firewallB: true });

/* The lines to show after one step of play, oldest first (the screen shows the last). `events` is
   what the engine reported for that step. Each progress line is shown once per attempt. */
export function storyStep(story, level, game, events) {
  const sector = SECTORS[level.id];
  const lines = [];
  if (!story.started) { story.started = true; story.doors = game.doorsOpen; lines.push(sector.start); }
  const at = progressOf(game, level);
  while (story.fired < sector.progress.length && at >= sector.progress[story.fired][0]) { lines.push(sector.progress[story.fired][1]); story.fired += 1; }
  for (const event of events) {
    if (event === 'core') lines.push(core(game.cores, level.totals.cores));
    else if (event === 'cores-complete') lines.push(sector.cores);
    else if (event === 'key' || event === 'checkpoint' || event === 'token' || event === 'gameover') lines.push(COMMON[event]);
    else if (event === 'hit' && game.state === 'play') lines.push(game.integrity === 1 ? COMMON.critical : COMMON.hit);
    else if (event === 'complete') lines.push(sector.complete);
  }
  if (story.doors === false && game.doorsOpen) lines.push(COMMON.lock);
  if ((story.firewallA && !game.firewallA) || (story.firewallB && !game.firewallB)) lines.push(sector.firewall || COMMON.firewall);
  Object.assign(story, { doors: game.doorsOpen, firewallA: game.firewallA, firewallB: game.firewallB });
  if (events.includes('gameover')) return [COMMON.gameover];
  if (events.includes('complete')) return [sector.complete];
  return lines;
}
