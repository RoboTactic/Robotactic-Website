/*
  RoboTactic Arcade catalogue: the six games and their five levels (C74, D29).
  Text comes as [ar, en] pairs for useLanguage().t(). The ids are part of the saved progress
  record and of the URLs (/arcade/:gameId), so renaming one is a data migration, not a copy edit.
  status: 'playable' once a game's mechanics ship; 'in-development' keeps it marked as not playable.
  bests: which per-level best results the game keeps, and which direction is better
  ('lower' or 'higher'). Only these keys are ever read back from storage.
*/

export const ARCADE_LEVELS = Object.freeze([
  Object.freeze({ id: 'trainee', name: Object.freeze(['متدرّب', 'Trainee']) }),
  Object.freeze({ id: 'engineer', name: Object.freeze(['مهندس', 'Engineer']) }),
  Object.freeze({ id: 'expert', name: Object.freeze(['خبير', 'Expert']) }),
  Object.freeze({ id: 'master', name: Object.freeze(['محترف', 'Master']) }),
  Object.freeze({ id: 'legend', name: Object.freeze(['أسطورة', 'Legend']) }),
]);

export const ARCADE_GAMES = Object.freeze([
  Object.freeze({
    id: 'robo-factory',
    status: 'playable',
    bests: Object.freeze({ score: 'higher' }),
    name: Object.freeze(['مصنع الروبوتات', 'Robo Factory']),
    summary: Object.freeze(['ابنِ كل روبوت كما في طلبه قبل أن يغادر الخط.', 'Build each robot as ordered before it leaves the belt.']),
  }),
  Object.freeze({
    id: 'robo-pairs',
    status: 'playable',
    bests: Object.freeze({ moves: 'lower', timeMs: 'lower' }),
    name: Object.freeze(['ذاكرة القطع', 'Robo Pairs']),
    summary: Object.freeze(['اقلب البطاقات وطابق كل قطعة روبوت.', 'Flip the cards and match every robot part.']),
  }),
  Object.freeze({
    id: 'face-lab',
    status: 'playable',
    bests: Object.freeze({ checks: 'lower', timeMs: 'lower' }),
    name: Object.freeze(['مختبر الوجوه', 'Face Lab']),
    summary: Object.freeze(['اكتشف وجه الروبوت المخفي من تلميحات الماسح.', 'Decode the hidden robot’s face from the scanner’s clues.']),
  }),
  Object.freeze({
    id: 'circuit-rush',
    status: 'playable',
    bests: Object.freeze({ score: 'higher', timeMs: 'lower' }),
    name: Object.freeze(['سباق الدوائر', 'Circuit Rush']),
    summary: Object.freeze(['أدِر قطع الدائرة لتوصل الطاقة من المصدر إلى النواة.', 'Turn the circuit tiles to carry power from the source to the core.']),
  }),
  Object.freeze({
    id: 'robo-recall',
    status: 'playable',
    bests: Object.freeze({ score: 'higher', timeMs: 'lower' }),
    name: Object.freeze(['تحدّي التذكّر', 'Robo Recall']),
    summary: Object.freeze(['شاهد إشارات الروبوت، ثم أعدها بالترتيب نفسه.', 'Watch the robot’s signals, then repeat them in the same order.']),
  }),
  Object.freeze({
    id: 'robo-snake',
    status: 'playable',
    bests: Object.freeze({ score: 'higher', timeMs: 'lower' }),
    name: Object.freeze(['أفعى الروبوت', 'Robo Snake']),
    summary: Object.freeze(['وجّه الأفعى الآلية لتجمع كرات الطاقة دون أن تصطدم.', 'Steer the robotic snake to collect energy orbs without crashing.']),
  }),
]);

export const findGame = (id) => ARCADE_GAMES.find((game) => game.id === id) ?? null;
