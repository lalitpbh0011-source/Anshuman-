import { createId } from './dateUtils';
import { DEFAULT_AR_OPTIONS, VERIFIED_PRACTICE_BANK } from '../data/cbsePracticeBank';
import type {
  ArenaQuestion,
  ArenaQuestionType,
  Chapter,
  QuestionDifficulty,
  Subject,
} from '../types/study';

export interface PracticeGeneratorConfig {
  subjectId: string;
  chapterId: string | null;
  topicFilter?: string;
  difficulty: QuestionDifficulty | 'mixed';
  count: number;
  marksPerQuestion?: number;
  questionFormat: ArenaQuestionType | 'mixed';
  allowOutsideSyllabus?: boolean;
}

function pickRandom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function shuffledOptions(correct: string, distractors: string[], rng: () => number) {
  const unique = Array.from(new Set([correct, ...distractors])).slice(0, 4);
  // Ensure 4 options always
  while (unique.length < 4) {
    unique.push(`${correct} + ${unique.length}`);
  }
  const arr = [...unique];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return { options: arr, correctIndex: arr.indexOf(correct) };
}

/** Deterministic PRNG so generated sets can be unique without collisions */
function createRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildMathGeneratedQuestion(params: {
  chapter: Chapter | null;
  difficulty: QuestionDifficulty;
  format: ArenaQuestionType;
  marks: number;
  rng: () => number;
  variantIdx: number;
}): ArenaQuestion | null {
  const { chapter, difficulty, format, marks, rng, variantIdx } = params;
  const chName = (chapter?.name || '').toLowerCase();
  const ts = Date.now();
  const isMcq = format === 'mcq';
  const base = {
    id: createId('gen_m'),
    className: 'Class 10',
    subjectId: 'subj_math_041',
    chapterId: chapter?.id ?? null,
    chapterName: chapter?.name ?? 'Mathematics Standard',
    difficulty,
    marks: isMcq ? 1 : marks,
    examYear: null,
    origin: 'generated_offline' as const,
    sourceLabel: 'Generated Practice Question (Verified Offline Solver)',
    tags: ['generated', 'practice', 'math'],
    verifiedKey: true,
    createdAt: ts + variantIdx,
  };

  // Pick a math generator aligned to selected chapter
  const generators: Array<() => ArenaQuestion> = [];

  if (!chapter || chName.includes('real numbers')) {
    generators.push(() => {
      const p = pickRandom([6, 8, 12, 14, 15, 18, 20, 24], rng);
      const q = pickRandom([9, 10, 16, 21, 25, 28, 30, 36], rng);
      const a = p * (1 + (variantIdx % 2));
      const b = q;
      const g = gcd(a, b);
      const l = (a * b) / g;
      const ans = `HCF = ${g}, LCM = ${l}`;
      const mc = shuffledOptions(
        ans,
        [`HCF = ${g}, LCM = ${l * 2}`, `HCF = ${g * 2}, LCM = ${l}`, `HCF = ${Math.max(1, g - 1)}, LCM = ${a + b}`],
        rng
      );
      return {
        ...base,
        topic: 'HCF & LCM Verification',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `Find the HCF and LCM of ${a} and ${b} using prime factorisation, and verify HCF × LCM = ${a} × ${b}.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Compute gcd(${a}, ${b}) = ${g}.`,
          `Use HCF × LCM = a × b ⇒ LCM = (${a} × ${b}) / ${g} = ${l}.`,
          `Verification: ${g} × ${l} = ${g * l} and ${a} × ${b} = ${a * b}. Both match.`,
        ],
        formula: 'HCF(a, b) × LCM(a, b) = a × b',
        commonMistakes: ['Applying the two-number HCF×LCM product identity directly to three numbers (invalid!).'],
      };
    });
  }

  if (!chapter || chName.includes('polynomial')) {
    generators.push(() => {
      const r1 = pickRandom([1, 2, 3, 4, 5, 6], rng);
      const r2 = pickRandom([-3, -2, -1, 2, 3, 4, 5], rng);
      const sum = r1 + r2;
      const prod = r1 * r2;
      const signB = sum >= 0 ? `− ${sum}x` : `+ ${Math.abs(sum)}x`;
      const signC = prod >= 0 ? `+ ${prod}` : `− ${Math.abs(prod)}`;
      const ans = `x² ${signB} ${signC}`;
      const mc = shuffledOptions(
        ans,
        [
          `x² ${sum >= 0 ? `+ ${sum}x` : `− ${Math.abs(sum)}x`} ${signC}`,
          `x² ${signB} ${prod >= 0 ? `− ${prod}` : `+ ${Math.abs(prod)}`}`,
          `x² − ${prod}x + ${sum}`,
        ],
        rng
      );
      return {
        ...base,
        topic: 'Quadratic Polynomial from Zeros',
        questionType: isMcq ? 'mcq' : 'sa',
        question: `Form a quadratic polynomial whose sum of zeros is ${sum} and product of zeros is ${prod}.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Given α + β = ${sum} and αβ = ${prod}.`,
          `Standard quadratic form: x² − (α + β)x + αβ.`,
          `Substituting gives: ${ans}.`,
        ],
        formula: 'p(x) = k[x² − (α + β)x + αβ]',
      };
    });
  }

  if (!chapter || chName.includes('quadratic')) {
    generators.push(() => {
      const a = pickRandom([1, 2, 3], rng);
      const b = pickRandom([4, 5, 6, 7, 8, 10], rng);
      const c = pickRandom([1, 2, 3, 4, 5], rng);
      const d = b * b - 4 * a * c;
      const nature =
        d > 0
          ? 'Two distinct real roots'
          : d === 0
            ? 'Two equal real roots'
            : 'No real roots (imaginary)';
      const ans = `D = ${d} (${nature})`;
      const mc = shuffledOptions(
        ans,
        [
          `D = ${d + 4} (${d + 4 > 0 ? 'Two distinct real roots' : 'Two equal real roots'})`,
          `D = ${b * b + 4 * a * c} (Two distinct real roots)`,
          `D = ${d - 6} (${d - 6 < 0 ? 'No real roots (imaginary)' : 'Two distinct real roots'})`,
        ],
        rng
      );
      return {
        ...base,
        topic: 'Discriminant & Nature of Roots',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `Compute the discriminant and determine the nature of roots of ${a === 1 ? '' : a}x² + ${b}x + ${c} = 0.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Here a = ${a}, b = ${b}, c = ${c}.`,
          `D = b² − 4ac = (${b})² − 4(${a})(${c}) = ${b * b} − ${4 * a * c} = ${d}.`,
          `Conclusion: Since D ${d > 0 ? '> 0' : d === 0 ? '= 0' : '< 0'}, the equation has ${nature.toLowerCase()}.`,
        ],
        formula: 'D = b² − 4ac',
      };
    });
  }

  if (!chapter || chName.includes('arithmetic progression')) {
    generators.push(() => {
      const a = pickRandom([2, 3, 5, 7, 10, 12], rng);
      const d = pickRandom([2, 3, 4, 5, 6], rng);
      const n = pickRandom([10, 12, 15, 18, 20], rng);
      const an = a + (n - 1) * d;
      const sn = (n * (2 * a + (n - 1) * d)) / 2;
      const ans = `a${n} = ${an}, S${n} = ${sn}`;
      const mc = shuffledOptions(
        ans,
        [
          `a${n} = ${a + n * d}, S${n} = ${sn}`,
          `a${n} = ${an}, S${n} = ${sn + n}`,
          `a${n} = ${an - d}, S${n} = ${sn - a}`,
        ],
        rng
      );
      return {
        ...base,
        topic: 'nth Term & Sum of n Terms',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `For the Arithmetic Progression ${a}, ${a + d}, ${a + 2 * d}, …, find the ${n}th term and the sum of the first ${n} terms.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `First term a = ${a}, common difference d = ${d}, n = ${n}.`,
          `aₙ = a + (n − 1)d = ${a} + (${n - 1})(${d}) = ${an}.`,
          `Sₙ = (n/2)(a + aₙ) = (${n}/2)(${a} + ${an}) = ${n / 2} × ${a + an} = ${sn}.`,
        ],
        formula: 'aₙ = a + (n−1)d   |   Sₙ = (n/2)(a + aₙ)',
      };
    });
  }

  if (!chapter || chName.includes('coordinate')) {
    generators.push(() => {
      const triple = pickRandom(
        [
          [3, 4, 5],
          [6, 8, 10],
          [5, 12, 13],
          [8, 15, 17],
        ],
        rng
      );
      const x1 = pickRandom([-2, 0, 1, 2, 3], rng);
      const y1 = pickRandom([-1, 1, 2, 4], rng);
      const x2 = x1 + triple[0];
      const y2 = y1 + triple[1];
      const ans = `${triple[2]} units`;
      const mc = shuffledOptions(
        ans,
        [`${triple[0] + triple[1]} units`, `${triple[2] + 2} units`, `${triple[2] - 1} units`],
        rng
      );
      return {
        ...base,
        topic: 'Distance Formula',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `Find the distance between points A(${x1}, ${y1}) and B(${x2}, ${y2}) on the Cartesian plane.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `AB = √[(x₂ − x₁)² + (y₂ − y₁)²].`,
          `AB = √[(${x2} − (${x1}))² + (${y2} − (${y1}))²] = √[${triple[0]}² + ${triple[1]}²].`,
          `AB = √[${triple[0] ** 2} + ${triple[1] ** 2}] = √${triple[2] ** 2} = ${triple[2]} units.`,
        ],
        formula: 'd = √[(x₂ − x₁)² + (y₂ − y₁)²]',
      };
    });
  }

  if (!chapter || chName.includes('trigonometry')) {
    generators.push(() => {
      const baseDist = pickRandom([10, 15, 20, 25, 30, 40], rng);
      const angle = pickRandom([30, 45, 60] as const, rng);
      const ans =
        angle === 45
          ? `${baseDist} m`
          : angle === 60
            ? `${baseDist}√3 m (≈ ${(baseDist * 1.732).toFixed(2)} m)`
            : `${(baseDist / 3).toFixed(2)}√3 m (≈ ${(baseDist / 1.732).toFixed(2)} m)`;
      return {
        ...base,
        topic: 'Angle of Elevation',
        questionType: 'diagram_based',
        question: `An observer stands ${baseDist} m away from the foot of a vertical building. The angle of elevation of the top is ${angle}°. Calculate the height of the building.`,
        answer: ans,
        steps: [
          `Let height of building be h metres. tan ${angle}° = h / ${baseDist}.`,
          angle === 45
            ? `Since tan 45° = 1, h = ${baseDist} × 1 = ${baseDist} m.`
            : angle === 60
              ? `Since tan 60° = √3, h = ${baseDist}√3 m ≈ ${(baseDist * 1.732).toFixed(2)} m.`
              : `Since tan 30° = 1/√3, h = ${baseDist}/√3 = (${baseDist}√3)/3 ≈ ${(baseDist / 1.732).toFixed(2)} m.`,
        ],
        formula: 'tan θ = Opposite / Adjacent = Height / Base',
        diagram: {
          kind: 'trig_elevation',
          labels: { angle: `${angle}°`, base: `${baseDist} m`, height: 'h = ?' },
          caption: 'Generated elevation problem setup (not to scale)',
        },
      };
    });
  }

  if (!chapter || chName.includes('circle')) {
    generators.push(() => {
      const triple = pickRandom(
        [
          [3, 4, 5],
          [5, 12, 13],
          [6, 8, 10],
          [8, 15, 17],
        ],
        rng
      );
      const r = triple[0];
      const pt = triple[1];
      const op = triple[2];
      const ans = `${r} cm`;
      const mc = shuffledOptions(ans, [`${r + 2} cm`, `${pt - r} cm`, `${op - r} cm`], rng);
      return {
        ...base,
        topic: 'Tangent & Radius Right Triangle',
        questionType: isMcq ? 'mcq' : 'diagram_based',
        question: `From an external point P, tangent PT measures ${pt} cm and distance OP from the centre O is ${op} cm. Find the radius OT.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Tangent PT is perpendicular to radius OT at contact point T.`,
          `OT² = OP² − PT² = ${op}² − ${pt}² = ${op * op} − ${pt * pt} = ${r * r}.`,
          `OT = √${r * r} = ${r} cm.`,
        ],
        formula: 'OT² + PT² = OP²',
        diagram: {
          kind: 'circle_tangent',
          labels: { op: `${op} cm`, pt: `${pt} cm`, r: 'r = ?' },
          caption: 'Tangent perpendicular to radius at point T',
        },
      };
    });
  }

  if (!chapter || chName.includes('probability')) {
    generators.push(() => {
      const red = pickRandom([3, 4, 5, 6], rng);
      const blue = pickRandom([4, 5, 6, 7], rng);
      const green = pickRandom([2, 3, 4], rng);
      const total = red + blue + green;
      const g = gcd(red, total);
      const ans = `${red / g}/${total / g}`;
      const mc = shuffledOptions(
        ans,
        [`${blue}/${total}`, `${green}/${total}`, `${red + green}/${total}`],
        rng
      );
      return {
        ...base,
        topic: 'Simple Probability',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `A bag contains ${red} red, ${blue} blue, and ${green} green marbles. One marble is drawn at random. Find the probability of drawing a red marble (in lowest form).`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Total marbles = ${red} + ${blue} + ${green} = ${total}.`,
          `Favourable outcomes (red) = ${red}.`,
          `P(red) = ${red}/${total} = ${ans}.`,
        ],
        formula: 'P(E) = Favourable / Total',
      };
    });
  }

  if (!chapter || chName.includes('surface') || chName.includes('areas related')) {
    generators.push(() => {
      const r = pickRandom([7, 14, 21], rng);
      const theta = pickRandom([60, 90, 120], rng);
      const area = (theta / 360) * (22 / 7) * r * r;
      const ans = `${Number(area.toFixed(2))} cm²`;
      const mc = shuffledOptions(
        ans,
        [`${Number((area * 2).toFixed(2))} cm²`, `${Number((area / 2).toFixed(2))} cm²`, `${Math.round(area + r)} cm²`],
        rng
      );
      return {
        ...base,
        topic: 'Area of Sector',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `Find the area of a sector of a circle of radius ${r} cm with central angle ${theta}° (use π = 22/7).`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Area of sector = (θ / 360°) × πr².`,
          `= (${theta} / 360) × (22/7) × ${r} × ${r}.`,
          `= ${ans}.`,
        ],
        formula: 'Sector Area = (θ / 360°) × πr²',
      };
    });
  }

  if (generators.length === 0) return null;
  return pickRandom(generators, rng)();
}

function buildScienceGeneratedQuestion(params: {
  chapter: Chapter | null;
  difficulty: QuestionDifficulty;
  format: ArenaQuestionType;
  marks: number;
  rng: () => number;
  variantIdx: number;
}): ArenaQuestion | null {
  const { chapter, difficulty, format, marks, rng, variantIdx } = params;
  const chName = (chapter?.name || '').toLowerCase();
  const isMcq = format === 'mcq';
  const base = {
    id: createId('gen_s'),
    className: 'Class 10',
    subjectId: 'subj_science_086',
    chapterId: chapter?.id ?? null,
    chapterName: chapter?.name ?? 'Science',
    difficulty,
    marks: isMcq ? 1 : marks,
    examYear: null,
    origin: 'generated_offline' as const,
    sourceLabel: 'Generated Practice Question (Verified Offline Solver)',
    tags: ['generated', 'practice', 'science'],
    verifiedKey: true,
    createdAt: Date.now() + variantIdx,
  };

  const generators: Array<() => ArenaQuestion> = [];

  if (!chapter || chName.includes('electric')) {
    generators.push(() => {
      const v = pickRandom([6, 12, 18, 24], rng);
      const r1 = pickRandom([2, 3, 4, 6], rng);
      const r2 = pickRandom([2, 3, 6], rng);
      const totalR = r1 + r2;
      const cur = Number((v / totalR).toFixed(2));
      const power = Number((v * cur).toFixed(2));
      const ans = `I = ${cur} A, P = ${power} W`;
      const mc = shuffledOptions(
        ans,
        [
          `I = ${Number((v / r1).toFixed(2))} A, P = ${power} W`,
          `I = ${cur} A, P = ${Number((v * 2).toFixed(2))} W`,
          `I = ${Number((totalR / v).toFixed(2))} A, P = ${power} W`,
        ],
        rng
      );
      return {
        ...base,
        topic: 'Ohm’s Law & Electric Power',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `Two resistors of ${r1} Ω and ${r2} Ω are connected in series across a ${v} V battery. Find the total current I and total power P dissipated.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Total series resistance R = R₁ + R₂ = ${r1} + ${r2} = ${totalR} Ω.`,
          `Current I = V / R = ${v} / ${totalR} = ${cur} A.`,
          `Power P = V × I = ${v} × ${cur} = ${power} W.`,
        ],
        formula: 'Rₛ = R₁ + R₂   |   V = IR   |   P = VI',
      };
    });
  }

  if (!chapter || chName.includes('light')) {
    generators.push(() => {
      const f = pickRandom([10, 15, 20, 25], rng);
      const u = 2 * f;
      const ans = `v = −${u} cm (real, inverted, same size)`;
      const mc = shuffledOptions(
        ans,
        [
          `v = +${u} cm (virtual, erect)`,
          `v = −${f} cm (at focus)`,
          `v = −${u * 2} cm (magnified)`,
        ],
        rng
      );
      return {
        ...base,
        topic: 'Concave Mirror Imaging',
        questionType: isMcq ? 'mcq' : 'numerical',
        question: `An object is placed ${u} cm in front of a concave mirror of focal length ${f} cm. Determine the image position and nature.`,
        options: isMcq ? mc.options : undefined,
        correctOptionIndex: isMcq ? mc.correctIndex : null,
        answer: ans,
        steps: [
          `Sign convention: u = −${u} cm, f = −${f} cm (object lies at centre of curvature C = 2f).`,
          `1/v = 1/f − 1/u = −1/${f} + 1/${u} = −1/${u} ⇒ v = −${u} cm.`,
          `Image is real, inverted, and same size as the object.`,
        ],
        formula: '1/v + 1/u = 1/f',
        diagram: {
          kind: 'concave_mirror',
          labels: { f: `f = −${f} cm`, u: `u = −${u} cm`, v: `v = −${u} cm` },
          caption: 'Object at C yields a real inverted image of equal size at C',
        },
      };
    });
  }

  if (!chapter || chName.includes('acid') || chName.includes('chemical')) {
    generators.push(() => {
      const ph = pickRandom([1, 3, 5, 7, 9, 12, 14], rng);
      const cls =
        ph < 4 ? 'Strongly acidic' : ph < 7 ? 'Weakly acidic' : ph === 7 ? 'Neutral' : ph <= 10 ? 'Weakly basic' : 'Strongly basic';
      const mc = shuffledOptions(
        cls,
        ['Strongly acidic', 'Weakly acidic', 'Neutral', 'Strongly basic'].filter((x) => x !== cls),
        rng
      );
      return {
        ...base,
        topic: 'pH Scale Classification',
        questionType: isMcq ? 'mcq' : 'assertion_reason',
        question: isMcq
          ? `An aqueous solution has a pH of ${ph} at 25°C. How is it classified?`
          : `Read Assertion (A) and Reason (R) about a solution with pH ${ph}.`,
        assertion: !isMcq ? `A solution with pH ${ph} turns ${ph < 7 ? 'blue litmus red' : ph > 7 ? 'red litmus blue' : 'neither litmus colour'}.` : undefined,
        reason: !isMcq ? `On the pH scale (0–14), solutions with pH < 7 are acidic, pH = 7 are neutral, and pH > 7 are basic.` : undefined,
        options: isMcq ? mc.options : DEFAULT_AR_OPTIONS,
        correctOptionIndex: isMcq ? mc.correctIndex : 0,
        answer: isMcq ? cls : DEFAULT_AR_OPTIONS[0],
        steps: [
          `pH 7 indicates neutral pure water.`,
          `Lower than 7 indicates higher [H⁺] concentration (acidic); higher than 7 indicates higher [OH⁻] concentration (basic).`,
          `At pH = ${ph}, the solution is ${cls.toLowerCase()}.`,
        ],
      };
    });
  }

  if (generators.length === 0) return null;
  return pickRandom(generators, rng)();
}

/**
 * Generates a duplicate-free practice set strictly scoped to the selected subject & chapter.
 * Uses verified offline procedural solvers first + matching curated bank items so it works 100% offline.
 */
export function generateOfflinePracticeSet(
  config: PracticeGeneratorConfig,
  subjects: Subject[],
  chapters: Chapter[],
  importedQuestions: ArenaQuestion[]
): ArenaQuestion[] {
  const rng = createRng(Date.now() + Math.floor(Math.random() * 100000));
  const selectedChapter = config.chapterId
    ? chapters.find((c) => c.id === config.chapterId) ?? null
    : null;
  const subjectChapters = chapters.filter((c) => c.subjectId === config.subjectId);
  const subjectName = subjects.find((s) => s.id === config.subjectId)?.name ?? 'Subject';

  const result: ArenaQuestion[] = [];
  const seenPrompts = new Set<string>();

  const pushUnique = (q: ArenaQuestion) => {
    const key = q.question.trim().toLowerCase().slice(0, 90);
    if (seenPrompts.has(key)) return false;
    seenPrompts.add(key);
    result.push(q);
    return true;
  };

  // 1. Pull matching curated + user-imported questions within scope first
  const pool = [...VERIFIED_PRACTICE_BANK, ...importedQuestions].filter((q) => {
    if (!config.allowOutsideSyllabus && q.subjectId !== config.subjectId) return false;
    if (config.chapterId && q.chapterId !== config.chapterId) return false;
    if (config.difficulty !== 'mixed' && q.difficulty !== config.difficulty) return false;
    if (config.questionFormat !== 'mixed' && q.questionType !== config.questionFormat) return false;
    if (config.topicFilter && !`${q.topic} ${q.question}`.toLowerCase().includes(config.topicFilter.toLowerCase())) {
      return false;
    }
    return true;
  });

  // Shuffle pool
  const shuffledPool = [...pool].sort(() => rng() - 0.5);
  for (const q of shuffledPool) {
    if (result.length >= config.count) break;
    pushUnique({
      ...q,
      marks: q.questionType === 'mcq' || q.questionType === 'assertion_reason' ? 1 : config.marksPerQuestion || q.marks,
    });
  }

  // 2. Run procedural offline generators for Math & Science (verified answers!)
  let attempts = 0;
  while (result.length < config.count && attempts < config.count * 6) {
    attempts += 1;
    const diff: QuestionDifficulty =
      config.difficulty === 'mixed'
        ? pickRandom(['easy', 'medium', 'hard'], rng)
        : config.difficulty;
    const fmt: ArenaQuestionType =
      config.questionFormat === 'mixed'
        ? pickRandom(['mcq', 'numerical', 'sa', 'diagram_based'], rng)
        : config.questionFormat;
    const targetChapter = selectedChapter ?? (subjectChapters.length > 0 ? pickRandom(subjectChapters, rng) : null);

    let generated: ArenaQuestion | null = null;
    if (config.subjectId === 'subj_math_041') {
      generated = buildMathGeneratedQuestion({
        chapter: targetChapter,
        difficulty: diff,
        format: fmt,
        marks: config.marksPerQuestion || (fmt === 'mcq' ? 1 : fmt === 'la' ? 5 : 3),
        rng,
        variantIdx: attempts,
      });
    } else if (config.subjectId === 'subj_science_086') {
      generated = buildScienceGeneratedQuestion({
        chapter: targetChapter,
        difficulty: diff,
        format: fmt,
        marks: config.marksPerQuestion || (fmt === 'mcq' ? 1 : 3),
        rng,
        variantIdx: attempts,
      });
    }

    if (generated) {
      pushUnique(generated);
    } else {
      break;
    }
  }

  // 3. For humanities/languages/IT chapters or when user requests large sets, create syllabus-locked structured recall prompts (transparently labeled)
  const fallbackChapters = selectedChapter ? [selectedChapter] : subjectChapters;
  const templates = [
    (ch: string, m: number) => ({
      type: (config.questionFormat === 'mixed' ? 'sa' : config.questionFormat) as ArenaQuestionType,
      prompt: `Explain the core concepts and two key board-exam takeaways from "${ch}" (${subjectName}).`,
      answer: `Model checklist: 1. Clear definition/theme of "${ch}". 2. Two concrete textual, factual, or diagram-backed examples from NCERT.`,
      marks: m,
    }),
    (ch: string, m: number) => ({
      type: (config.questionFormat === 'mixed' ? 'competency' : config.questionFormat) as ArenaQuestionType,
      prompt: `Apply what you studied in "${ch}" to justify a real-life scenario or analytical observation relevant to Class 10 board exams.`,
      answer: `Model checklist: Connect core rule/event from "${ch}" directly to the scenario, explain cause-and-effect logically, and conclude in 1 crisp sentence.`,
      marks: m,
    }),
    (ch: string, m: number) => ({
      type: (config.questionFormat === 'mixed' ? 'vsa' : config.questionFormat) as ArenaQuestionType,
      prompt: `State one common misconception or error students make in "${ch}" and write the correct rule or fact instead.`,
      answer: `Model checklist: Contrast the wrong assumption with the verified NCERT statement/date/syntax from "${ch}".`,
      marks: Math.min(m, 2),
    }),
  ];

  let idx = 0;
  while (result.length < config.count && fallbackChapters.length > 0 && idx < config.count * 2) {
    const ch = fallbackChapters[idx % fallbackChapters.length];
    const tpl = templates[idx % templates.length];
    const diff: QuestionDifficulty =
      config.difficulty === 'mixed' ? pickRandom(['easy', 'medium', 'hard'], rng) : config.difficulty;
    const built = tpl(ch.name, config.marksPerQuestion || 3);
    pushUnique({
      id: createId('gen_c'),
      className: 'Class 10',
      subjectId: config.subjectId,
      chapterId: ch.id,
      chapterName: ch.name,
      topic: ch.name,
      questionType: built.type === 'mcq' ? 'sa' : built.type,
      difficulty: diff,
      marks: built.type === 'mcq' ? 2 : built.marks,
      examYear: null,
      origin: 'generated_offline',
      sourceLabel: 'Generated Practice Prompt (Self-Evaluated)',
      question: built.prompt,
      answer: built.answer,
      conceptExplanation: `Syllabus-locked active recall prompt grounded in your chapter "${ch.name}". Compare your response against NCERT notes before marking yourself.`,
      tags: ['generated', 'active-recall', 'syllabus-locked'],
      verifiedKey: false,
      createdAt: Date.now() + idx,
    });
    idx += 1;
  }

  return result.slice(0, config.count);
}

/**
 * Parse user-imported PYQs from JSON array OR pipe-separated lines:
 * Question | Answer | Marks | Type | Year
 */
export function parseImportedPyqText(
  rawText: string,
  defaults: {
    subjectId: string;
    chapterId: string | null;
    chapterName: string;
    examYear: number | null;
    sourceLabel: string;
    paperRef?: string;
  }
): { questions: ArenaQuestion[]; error?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { questions: [], error: 'Please paste or upload question data first.' };

  // Try JSON import first
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const out: ArenaQuestion[] = [];
      for (const item of list) {
        if (!item || typeof item.question !== 'string' || !item.question.trim()) continue;
        out.push({
          id: createId('pyq'),
          className: typeof item.className === 'string' ? item.className : 'Class 10',
          subjectId: typeof item.subjectId === 'string' ? item.subjectId : defaults.subjectId,
          chapterId: typeof item.chapterId === 'string' ? item.chapterId : defaults.chapterId,
          chapterName: typeof item.chapterName === 'string' ? item.chapterName : defaults.chapterName,
          topic: typeof item.topic === 'string' ? item.topic : defaults.chapterName,
          questionType: (item.questionType as ArenaQuestionType) || 'sa',
          difficulty: (item.difficulty as QuestionDifficulty) || 'medium',
          marks: Number(item.marks) > 0 ? Number(item.marks) : 3,
          examYear: Number(item.examYear) >= 2000 ? Number(item.examYear) : defaults.examYear,
          origin: 'user_imported_pyq',
          sourceLabel:
            typeof item.sourceLabel === 'string' ? item.sourceLabel : defaults.sourceLabel || 'User-Imported PYQ',
          paperRef: typeof item.paperRef === 'string' ? item.paperRef : defaults.paperRef,
          question: item.question.trim(),
          options: Array.isArray(item.options) ? item.options.map(String) : undefined,
          correctOptionIndex:
            typeof item.correctOptionIndex === 'number' ? item.correctOptionIndex : null,
          answer: typeof item.answer === 'string' ? item.answer : 'Refer to official marking scheme.',
          steps: Array.isArray(item.steps) ? item.steps.map(String) : undefined,
          tags: Array.isArray(item.tags) ? item.tags.map(String) : ['imported-pyq'],
          verifiedKey: Boolean(item.answer && String(item.answer).trim().length > 2),
          createdAt: Date.now(),
        });
      }
      if (out.length === 0) return { questions: [], error: 'No valid question objects found in JSON.' };
      return { questions: out };
    } catch {
      return { questions: [], error: 'Invalid JSON syntax. Check commas and quotes.' };
    }
  }

  // Fallback: line-by-line pipe-delimited format
  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  const out: ArenaQuestion[] = [];
  for (const line of lines) {
    const [qText, ansText, marksStr, typeStr, yearStr] = line.split('|').map((s) => s.trim());
    if (!qText || qText.length < 5) continue;
    const marks = Number(marksStr);
    const yr = Number(yearStr);
    const qType: ArenaQuestionType =
      (['mcq', 'assertion_reason', 'vsa', 'sa', 'la', 'case_based', 'competency', 'numerical', 'diagram_based', 'map_based', 'source_based'] as const).includes(
        (typeStr || '').toLowerCase() as ArenaQuestionType
      )
        ? ((typeStr || '').toLowerCase() as ArenaQuestionType)
        : 'sa';
    out.push({
      id: createId('pyq'),
      className: 'Class 10',
      subjectId: defaults.subjectId,
      chapterId: defaults.chapterId,
      chapterName: defaults.chapterName,
      topic: defaults.chapterName,
      questionType: qType,
      difficulty: marks >= 4 ? 'hard' : marks >= 2 ? 'medium' : 'easy',
      marks: Number.isFinite(marks) && marks > 0 ? marks : 3,
      examYear: Number.isFinite(yr) && yr >= 2000 ? yr : defaults.examYear,
      origin: 'user_imported_pyq',
      sourceLabel: defaults.sourceLabel || 'User-Imported PYQ',
      paperRef: defaults.paperRef,
      question: qText,
      answer: ansText || 'Compare against your official CBSE marking scheme PDF.',
      tags: ['imported-pyq'],
      verifiedKey: Boolean(ansText && ansText.length > 2),
      createdAt: Date.now(),
    });
  }
  if (out.length === 0) {
    return {
      questions: [],
      error: 'Could not parse lines. Use: Question | Answer | Marks | Type | Year',
    };
  }
  return { questions: out };
}
