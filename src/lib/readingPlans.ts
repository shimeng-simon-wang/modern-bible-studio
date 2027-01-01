/**
 * Authored bilingual devotional reading plans for Modern Bible Studio ($0 API cost).
 * Progress persists locally in localStorage under `mbs-plan-progress`.
 */

export interface ReadingPlanDay {
  dayId: string;
  dayNumber: number;
  bookId: string;
  chapter: number;
  refZh: string;
  refEn: string;
  titleZh: string;
  titleEn: string;
  hasStudioAudio?: boolean;
}

export interface ReadingPlan {
  id: string;
  titleZh: string;
  titleEn: string;
  badgeZh: string;
  estMinutesPerDay: number;
  descriptionZh: string;
  descriptionEn: string;
  days: ReadingPlanDay[];
}

export const PLAN_PROGRESS_STORAGE_KEY = 'mbs-plan-progress';

export const READING_PLANS: ReadingPlan[] = [
  {
    id: 'ruth-musical',
    titleZh: '路得记 · 4 日原声音乐之旅',
    titleEn: 'Ruth · 4-Day Musical Journey',
    badgeZh: '🎵 全4章含原声配乐吟唱',
    estMinutesPerDay: 5,
    descriptionZh: '四天精读《路得记》，配原声多声部广播剧与吟唱，细味“慈爱 (hesed)”与近亲救赎。',
    descriptionEn: 'Walk through all 4 chapters of Ruth with our studio musical audio-drama and bilingual clarity notes.',
    days: [
      {
        dayId: 'ruth-1',
        dayNumber: 1,
        bookId: 'RUT',
        chapter: 1,
        refZh: '路得记 第1章',
        refEn: 'Ruth 1',
        titleZh: '苦难中的盟约同行 · 你往哪里去',
        titleEn: 'Steadfast Loyalty in Famine · Where You Go',
        hasStudioAudio: true,
      },
      {
        dayId: 'ruth-2',
        dayNumber: 2,
        bookId: 'RUT',
        chapter: 2,
        refZh: '路得记 第2章',
        refEn: 'Ruth 2',
        titleZh: '麦田里的隐秘恩典 · 翅膀荫下',
        titleEn: 'Unseen Providence in the Barley Field',
        hasStudioAudio: true,
      },
      {
        dayId: 'ruth-3',
        dayNumber: 3,
        bookId: 'RUT',
        chapter: 3,
        refZh: '路得记 第3章',
        refEn: 'Ruth 3',
        titleZh: '禾场夜语与敞开衣襟 · 近亲救赎',
        titleEn: 'The Threshing Floor & Kinsman-Redeemer',
        hasStudioAudio: true,
      },
      {
        dayId: 'ruth-4',
        dayNumber: 4,
        bookId: 'RUT',
        chapter: 4,
        refZh: '路得记 第4章',
        refEn: 'Ruth 4',
        titleZh: '城门救赎与大卫家谱 · 苦尽甘来',
        titleEn: 'Redemption at the Gate & David’s Lineage',
        hasStudioAudio: true,
      },
    ],
  },
  {
    id: 'luke-drama',
    titleZh: '路加福音 1–10 · 原声广播剧精读',
    titleEn: 'Luke 1–10 · Studio Musical Drama',
    badgeZh: '🎵 10章原声剧 · 含六大圣诗',
    estMinutesPerDay: 8,
    descriptionZh: '聆听玛丽亚《尊主颂》、天使《荣耀颂》、登山平原宝训与耶稣喜乐颂赞，细读弥赛亚降临与门徒差遣。',
    descriptionEn: 'Experience Luke 1–10 with full studio musical dramas, canticles, and clear side-by-side modern translations.',
    days: [
      { dayId: 'luk-1', dayNumber: 1, bookId: 'LUK', chapter: 1, refZh: '路加福音 第1章', refEn: 'Luke 1', titleZh: '天使报喜、尊主颂与撒迦利亚颂', titleEn: 'Annunciation, Magnificat & Benedictus', hasStudioAudio: true },
      { dayId: 'luk-2', dayNumber: 2, bookId: 'LUK', chapter: 2, refZh: '路加福音 第2章', refEn: 'Luke 2', titleZh: '伯利恒降生、荣耀颂与西面颂', titleEn: 'Birth in Bethlehem, Gloria & Nunc Dimittis', hasStudioAudio: true },
      { dayId: 'luk-3', dayNumber: 3, bookId: 'LUK', chapter: 3, refZh: '路加福音 第3章', refEn: 'Luke 3', titleZh: '旷野预备道路与耶稣受洗', titleEn: 'Preparing the Way & Baptism of Jesus', hasStudioAudio: true },
      { dayId: 'luk-4', dayNumber: 4, bookId: 'LUK', chapter: 4, refZh: '路加福音 第4章', refEn: 'Luke 4', titleZh: '旷野试探与拿撒勒禧年宣言', titleEn: 'Temptation & Jubilee in Nazareth', hasStudioAudio: true },
      { dayId: 'luk-5', dayNumber: 5, bookId: 'LUK', chapter: 5, refZh: '路加福音 第5章', refEn: 'Luke 5', titleZh: '水深之处下网与呼召门徒', titleEn: 'Deep Water Catch & Calling Disciples', hasStudioAudio: true },
      { dayId: 'luk-6', dayNumber: 6, bookId: 'LUK', chapter: 6, refZh: '路加福音 第6章', refEn: 'Luke 6', titleZh: '论四福四祸与爱仇敌', titleEn: 'Beatitudes, Woes & Loving Enemies', hasStudioAudio: true },
      { dayId: 'luk-7', dayNumber: 7, bookId: 'LUK', chapter: 7, refZh: '路加福音 第7章', refEn: 'Luke 7', titleZh: '百夫长的信心与香膏浇主脚', titleEn: 'The Centurion’s Faith & Forgiven Much', hasStudioAudio: true },
      { dayId: 'luk-8', dayNumber: 8, bookId: 'LUK', chapter: 8, refZh: '路加福音 第8章', refEn: 'Luke 8', titleZh: '撒种比喻与平静风浪', titleEn: 'Parable of the Sower & Calming the Storm', hasStudioAudio: true },
      { dayId: 'luk-9', dayNumber: 9, bookId: 'LUK', chapter: 9, refZh: '路加福音 第9章', refEn: 'Luke 9', titleZh: '五饼二鱼、登山变像与背十架', titleEn: 'Feeding 5,000, Transfiguration & Cross', hasStudioAudio: true },
      { dayId: 'luk-10', dayNumber: 10, bookId: 'LUK', chapter: 10, refZh: '路加福音 第10章', refEn: 'Luke 10', titleZh: '差遣七十门徒、喜乐颂赞与好撒玛利亚人', titleEn: 'Sending the Seventy-Two, Song of Praise & Good Samaritan', hasStudioAudio: true },
    ],
  },
  {
    id: 'psalms-peace',
    titleZh: '诗篇 · 7 日安息与信靠',
    titleEn: 'Psalms · 7 Days of Peace & Trust',
    badgeZh: '✦ 晨祷晚祷经典',
    estMinutesPerDay: 4,
    descriptionZh: '七篇最安慰人心的诗篇，用自然现代汉语与优美 BSB 英文重温牧者同在与山岭守护。',
    descriptionEn: 'Seven beloved Psalms of refuge, mercy, and renewal for quiet morning or evening meditation.',
    days: [
      { dayId: 'psa-23', dayNumber: 1, bookId: 'PSA', chapter: 23, refZh: '诗篇 第23篇', refEn: 'Psalm 23', titleZh: '耶和华是我的牧者，我一无所缺', titleEn: 'The LORD Is My Shepherd' },
      { dayId: 'psa-1', dayNumber: 2, bookId: 'PSA', chapter: 1, refZh: '诗篇 第1篇', refEn: 'Psalm 1', titleZh: '溪水旁的生命树', titleEn: 'A Tree Planted by Streams of Water' },
      { dayId: 'psa-27', dayNumber: 3, bookId: 'PSA', chapter: 27, refZh: '诗篇 第27篇', refEn: 'Psalm 27', titleZh: '耶和华是我的亮光，我还怕谁', titleEn: 'The LORD Is My Light and Salvation' },
      { dayId: 'psa-46', dayNumber: 4, bookId: 'PSA', chapter: 46, refZh: '诗篇 第46篇', refEn: 'Psalm 46', titleZh: '你们要休息，要知道我是上帝', titleEn: 'Be Still and Know That I Am God' },
      { dayId: 'psa-91', dayNumber: 5, bookId: 'PSA', chapter: 91, refZh: '诗篇 第91篇', refEn: 'Psalm 91', titleZh: '住在至高者隐密处', titleEn: 'Under the Shadow of the Almighty' },
      { dayId: 'psa-103', dayNumber: 6, bookId: 'PSA', chapter: 103, refZh: '诗篇 第103篇', refEn: 'Psalm 103', titleZh: '不可忘记祂的一切恩惠', titleEn: 'Forget Not All His Benefits' },
      { dayId: 'psa-139', dayNumber: 7, bookId: 'PSA', chapter: 139, refZh: '诗篇 第139篇', refEn: 'Psalm 139', titleZh: '主啊，你鉴察我，认识我', titleEn: 'Searched, Known, and Wonderfully Made' },
    ],
  },
  {
    id: 'gospel-core',
    titleZh: '10 日福音核心脉络',
    titleEn: '10-Day Heart of the Gospel',
    badgeZh: '✦ 从创造到恩典',
    estMinutesPerDay: 6,
    descriptionZh: '十章串起旧约创造、受苦仆人、约翰福音与罗马书，快速把握整本圣经的核心福音信息。',
    descriptionEn: 'Ten landmark chapters tracing creation, promise, the incarnation, grace, and life in the Spirit.',
    days: [
      { dayId: 'gc-1', dayNumber: 1, bookId: 'GEN', chapter: 1, refZh: '创世记 第1章', refEn: 'Genesis 1', titleZh: '起初上帝创造天地', titleEn: 'In the Beginning, God Created' },
      { dayId: 'gc-2', dayNumber: 2, bookId: 'ISA', chapter: 53, refZh: '以赛亚书 第53章', refEn: 'Isaiah 53', titleZh: '受苦仆人担当我们的过犯', titleEn: 'The Suffering Servant' },
      { dayId: 'gc-3', dayNumber: 3, bookId: 'JHN', chapter: 1, refZh: '约翰福音 第1章', refEn: 'John 1', titleZh: '道成肉身，住在我们中间', titleEn: 'The Word Became Flesh' },
      { dayId: 'gc-4', dayNumber: 4, bookId: 'JHN', chapter: 3, refZh: '约翰福音 第3章', refEn: 'John 3', titleZh: '重生与上帝爱世人', titleEn: 'Born Again & For God So Loved' },
      { dayId: 'gc-5', dayNumber: 5, bookId: 'JHN', chapter: 10, refZh: '约翰福音 第10章', refEn: 'John 10', titleZh: '好牧人为羊舍命', titleEn: 'The Good Shepherd' },
      { dayId: 'gc-6', dayNumber: 6, bookId: 'JHN', chapter: 14, refZh: '约翰福音 第14章', refEn: 'John 14', titleZh: '道路、真理、生命', titleEn: 'The Way, the Truth, and the Life' },
      { dayId: 'gc-7', dayNumber: 7, bookId: 'JHN', chapter: 15, refZh: '约翰福音 第15章', refEn: 'John 15', titleZh: '真葡萄树与常在主爱里', titleEn: 'The True Vine & Abiding' },
      { dayId: 'gc-8', dayNumber: 8, bookId: 'ROM', chapter: 5, refZh: '罗马书 第5章', refEn: 'Romans 5', titleZh: '因信称义与患难中的盼望', titleEn: 'Justified by Faith & Hope' },
      { dayId: 'gc-9', dayNumber: 9, bookId: 'ROM', chapter: 8, refZh: '罗马书 第8章', refEn: 'Romans 8', titleZh: '圣灵里的生命与永不隔绝的爱', titleEn: 'Life in the Spirit & Unbreakable Love' },
      { dayId: 'gc-10', dayNumber: 10, bookId: 'ROM', chapter: 12, refZh: '罗马书 第12章', refEn: 'Romans 12', titleZh: '活祭、心意更新与爱的团契', titleEn: 'Living Sacrifices & Renewed Minds' },
    ],
  },
  {
    id: 'modern-clarity',
    titleZh: '7 日现代译文亮点导览',
    titleEn: '7-Day CUV-to-Modern Clarity Tour',
    badgeZh: '✦ 和合本对照精选',
    estMinutesPerDay: 5,
    descriptionZh: '精选七章最能体会《当代译本》+ BSB 较 1919 和合本豁然开朗之处的经典经文。',
    descriptionEn: 'Seven chapters where Contemporary Chinese + BSB illuminate classic 1919 CUV idioms with fresh clarity.',
    days: [
      { dayId: 'mc-1', dayNumber: 1, bookId: 'PSA', chapter: 23, refZh: '诗篇 第23篇', refEn: 'Psalm 23', titleZh: '“一无所缺”与“灵魂苏醒”', titleEn: '“Shall Not Want” to Clear Daily Trust' },
      { dayId: 'mc-2', dayNumber: 2, bookId: 'RUT', chapter: 1, refZh: '路得记 第1章', refEn: 'Ruth 1', titleZh: '“不要逼我撇你而去”的深情直白', titleEn: 'Ruth’s Vow in Warm Contemporary Voice', hasStudioAudio: true },
      { dayId: 'mc-3', dayNumber: 3, bookId: 'PRO', chapter: 3, refZh: '箴言 第3章', refEn: 'Proverbs 3', titleZh: '专心仰赖耶和华的智慧修辞', titleEn: 'Trusting the LORD with Clear Proverbs' },
      { dayId: 'mc-4', dayNumber: 4, bookId: 'MAT', chapter: 5, refZh: '马太福音 第5章', refEn: 'Matthew 5', titleZh: '八福：“虚心的人”原意是心灵谦卑贫乏', titleEn: 'The Beatitudes Beyond Archaic Terms' },
      { dayId: 'mc-5', dayNumber: 5, bookId: '1CO', chapter: 13, refZh: '哥林多前书 第13章', refEn: '1 Corinthians 13', titleZh: '爱的颂歌：自然流畅的现代诗意', titleEn: 'The Way of Love in Modern Cadence' },
      { dayId: 'mc-6', dayNumber: 6, bookId: 'PHP', chapter: 4, refZh: '腓立比书 第4章', refEn: 'Philippians 4', titleZh: '靠着赐我力量的主，凡事都能应付', titleEn: 'Contentment & Strength in Christ' },
      { dayId: 'mc-7', dayNumber: 7, bookId: 'REV', chapter: 21, refZh: '启示录 第21章', refEn: 'Revelation 21', titleZh: '新天新地与擦去一切眼泪', titleEn: 'New Heaven, New Earth & Every Tear Wiped' },
    ],
  },
];

export type PlanProgressMap = Record<string, string[]>;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadPlanProgress(storage: StorageLike | null = getDefaultStorage()): PlanProgressMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(PLAN_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: PlanProgressMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        clean[k] = v.filter((x): x is string => typeof x === 'string');
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function savePlanProgress(
  progress: PlanProgressMap,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(PLAN_PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore quota errors
  }
}

export function togglePlanDay(
  planId: string,
  dayId: string,
  current?: PlanProgressMap,
  storage: StorageLike | null = getDefaultStorage(),
): PlanProgressMap {
  const base = current ? { ...current } : loadPlanProgress(storage);
  const existing = new Set(base[planId] || []);
  if (existing.has(dayId)) {
    existing.delete(dayId);
  } else {
    existing.add(dayId);
  }
  base[planId] = Array.from(existing);
  savePlanProgress(base, storage);
  return base;
}

export function getPlanStats(plan: ReadingPlan, progress: PlanProgressMap) {
  const doneSet = new Set(progress[plan.id] || []);
  const completed = plan.days.filter((d) => doneSet.has(d.dayId)).length;
  const total = plan.days.length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const nextDay = plan.days.find((d) => !doneSet.has(d.dayId)) || plan.days[0];
  return { completed, total, percent, nextDay, doneSet };
}

export function findMatchingPlanDay(
  bookId: string,
  chapter: number,
  progress: PlanProgressMap,
): { plan: ReadingPlan; day: ReadingPlanDay; isCompleted: boolean } | null {
  // Prioritize a plan the user has already started, then fall back to first matching plan
  const startedPlans = READING_PLANS.filter((p) => (progress[p.id]?.length || 0) > 0);
  const searchOrder = [
    ...startedPlans,
    ...READING_PLANS.filter((p) => !startedPlans.includes(p)),
  ];
  for (const plan of searchOrder) {
    const day = plan.days.find((d) => d.bookId === bookId && d.chapter === chapter);
    if (day) {
      const doneSet = new Set(progress[plan.id] || []);
      return { plan, day, isCompleted: doneSet.has(day.dayId) };
    }
  }
  return null;
}
