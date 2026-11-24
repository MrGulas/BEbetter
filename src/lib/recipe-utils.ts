export const RECIPE_CATEGORIES = [
  'Завтрак',
  'Обед',
  'Ужин',
  'Перекус',
  'Десерт',
  'Напиток',
] as const;

export function getDefaultRecipeCover(category?: string | null): string {
  const c = (category || '').trim().toLowerCase();
  if (c.includes('завтрак') || c.includes('breakfast')) return '/recipes/breakfast.jpg';
  if (c.includes('обед') || c.includes('суп') || c.includes('lunch')) return '/recipes/lunch.jpg';
  if (c.includes('ужин') || c.includes('dinner')) return '/recipes/dinner.jpg';
  if (c.includes('перекус') || c.includes('салат') || c.includes('snack')) return '/recipes/snack.jpg';
  if (c.includes('десерт') || c.includes('выпеч') || c.includes('сладк') || c.includes('dessert')) {
    return '/recipes/dessert.jpg';
  }
  if (c.includes('напит') || c.includes('кофе') || c.includes('смузи') || c.includes('drink')) {
    return '/recipes/drink.jpg';
  }
  return '/recipes/lunch.jpg';
}

export const INGREDIENT_UNITS = [
  'г',
  'мл',
  'шт',
  'ч.л.',
  'ст.л.',
  'по вкусу',
] as const;

export const STEP_TIMER_PRESETS = [0, 5, 10, 15, 30] as const;

export interface StructuredIngredient {
  id: string;
  name: string;
  amount: string;
  unit: string;
}

export interface StructuredStep {
  id: string;
  step: number;
  text: string;
  timer_min: number;
}

const INGREDIENT_ICON_RULES: Array<[RegExp, string]> = [
  [/банан/i, '🍌'],
  [/яйц|яиц|желтк|белк/i, '🥚'],
  [/овсян|мук|хлоп|манк|пшен|отруб|крахмал/i, '🌾'],
  [/сыр|пармезан|моцарелл|чеддер|фета|рикотт/i, '🧀'],
  [/йогурт|молок|сливк|кефир|сметан|творог|ряженк/i, '🥛'],
  [/какао|шоколад/i, '🍫'],
  [/сахар|мёд|мед\b|сироп|эритрит|стеви|подсласт/i, '🍯'],
  [/соль|разрыхл|сод|кориц|ванил|спец|перец|паприк|куркум|мускат|имбир/i, '🧂'],
  [/масл|маргарин/i, '🧈'],
  [/клубник|малин|черник|голубик|вишн|ягод|смородин|клюкв/i, '🍓'],
  [/яблок|груш/i, '🍎'],
  [/лимон|лайм|апельсин|мандарин|цитрус|цедр/i, '🍋'],
  [/авокад/i, '🥑'],
  [/орех|миндал|грецк|фундук|арахис|кешью|фисташ|семеч|кунжут|чиа|лен|льн/i, '🥜'],
  [/куриц|курин|индейк|филе|грудк/i, '🍗'],
  [/говяд|свинин|мяс|фарш|бекон|ветчин/i, '🥩'],
  [/рыб|лосос|семг|форел|тунец|треск|кревет|морепрод/i, '🐟'],
  [/томат|помидор/i, '🍅'],
  [/огур|кабач|цукин|броккол|шпинат|салат|руккол|зелен|укроп|петруш|базилик/i, '🥬'],
  [/чеснок/i, '🧄'],
  [/лук/i, '🧅'],
  [/морков/i, '🥕'],
  [/картоф|батат/i, '🥔'],
  [/гриб|шампиньон/i, '🍄'],
  [/рис|гречк|киноа|булгур|кус-кус|перлов/i, '🍚'],
  [/паст|макарон|спагетт|лапш/i, '🍝'],
  [/хлеб|тост|батон|лаваш|тортиль/i, '🍞'],
  [/кофе|эспрессо/i, '☕'],
  [/вод|чай|матч/i, '💧'],
];

export function getIngredientIcon(name: string): string {
  const clean = (name || '').trim();
  for (const [rx, emoji] of INGREDIENT_ICON_RULES) {
    if (rx.test(clean)) return emoji;
  }
  return '🥄';
}

/**
 * Parses `ingredients` column supporting:
 * 1) JSON array `[{"name":"Бананы","amount":"3","unit":"шт"}]`
 * 2) String separated by `;` or `\n` in format `Название — Количество` or `Название - Количество`
 * Never blindly appends `по вкусу` when amount is already present or empty.
 */
export function parseStructuredIngredients(raw?: string | null): StructuredIngredient[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item, idx) => ({
            id: typeof item.id === 'string' && item.id ? item.id : `ing-${idx}`,
            name: String(item.name ?? '').trim(),
            amount: item.amount != null ? String(item.amount).trim() : '',
            unit: typeof item.unit === 'string' ? item.unit.trim() : '',
          }))
          .filter((i) => i.name.length > 0);
      }
    } catch {
      // Fall back to text parser
    }
  }

  const lines = trimmed
    .split(/\r?\n|;/)
    .map((s) => s.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);

  return lines.map((line, idx) => {
    // 1. Explicit dash separator: "Бананы — 2 шт. (~220–250 г)" or "Йогурт - 150 г"
    const dashMatch = line.match(/^(.+?)\s*(?:—|–|\s-\s)\s*(.+)$/);
    if (dashMatch) {
      const name = dashMatch[1].trim();
      const rhs = dashMatch[2].trim();
      // If RHS is simple "<number> <unit>" (e.g., "150 г" or "2 шт."), split cleanly
      const simpleQty = rhs.match(/^(\d+(?:[.,]\d+)?)\s*(г|кг|мл|л|шт\.?|ч\.л\.|ст\.л\.|по вкусу)$/i);
      if (simpleQty) {
        return {
          id: `ing-${idx}`,
          name,
          amount: simpleQty[1].replace(',', '.'),
          unit: simpleQty[2].trim(),
        };
      }
      return {
        id: `ing-${idx}`,
        name,
        amount: rhs,
        unit: '',
      };
    }

    // 2. Trailing number + unit without dash: "Овсяная мука 150 г"
    const trailingMatch = line.match(
      /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(г|кг|мл|л|шт\.?|ч\.л\.|ст\.л\.)$/i
    );
    if (trailingMatch) {
      return {
        id: `ing-${idx}`,
        name: trailingMatch[1].trim(),
        amount: trailingMatch[2].replace(',', '.'),
        unit: trailingMatch[3].trim(),
      };
    }

    // 3. Plain product name without quantity
    return {
      id: `ing-${idx}`,
      name: line,
      amount: '',
      unit: '',
    };
  });
}

export function serializeStructuredIngredients(items: StructuredIngredient[]): string {
  const clean = items
    .map((i) => ({
      name: i.name.trim(),
      amount: i.amount.trim(),
      unit: i.unit.trim(),
    }))
    .filter((i) => i.name.length > 0);
  return JSON.stringify(clean);
}

/**
 * Formats and scales an ingredient's amount + unit cleanly by serving multiplier (×0.5, ×1, ×2).
 * Handles both pure numeric amounts ("150" + "г") and descriptive amounts ("2 шт. (~220–250 г)").
 */
export function formatScaledIngredientQty(
  ing: Pick<StructuredIngredient, 'amount' | 'unit'>,
  multiplier: number
): string {
  const rawAmount = (ing.amount || '').trim();
  const unit = (ing.unit || '').trim();

  if (!rawAmount) {
    return unit;
  }

  const formatNum = (n: number) => {
    const rounded = Math.round(n * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/\.0+$/, '');
  };

  // Pure numeric amount
  const pureNum = Number(rawAmount.replace(',', '.'));
  if (!Number.isNaN(pureNum) && pureNum > 0 && /^\d+(?:[.,]\d+)?$/.test(rawAmount)) {
    const scaled = formatNum(pureNum * multiplier);
    return unit ? `${scaled} ${unit}` : scaled;
  }

  // Descriptive string (e.g. "2 шт. (~220–250 г)")
  if (multiplier === 1) {
    return unit ? `${rawAmount} ${unit}` : rawAmount;
  }

  const scaledText = rawAmount.replace(/\d+(?:[.,]\d+)?/g, (token) => {
    const n = Number(token.replace(',', '.'));
    if (Number.isNaN(n)) return token;
    return formatNum(n * multiplier);
  });
  return unit ? `${scaledText} ${unit}` : scaledText;
}

/**
 * Extracts timer minutes mentioned in step text (e.g., "22–30 мин", "15 минут") if timer_min is not explicitly set.
 */
export function extractTimerMinutesFromText(text: string): number {
  if (!text) return 0;
  const m = text.match(/(\d+)(?:\s*[-–—]\s*\d+)?\s*(?:мин(?:ут[уы]?)?)\b/i);
  if (m) {
    const mins = Number(m[1]);
    if (Number.isFinite(mins) && mins > 0 && mins <= 360) return mins;
  }
  return 0;
}

/**
 * Parses `steps_json` supporting `[{"step":1,"text":"...","timer_min":5}]`
 * as well as legacy `{text, timerSec}` and plain text lines.
 */
export function parseStructuredSteps(raw?: string | null): StructuredStep[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();

  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item, idx): StructuredStep | null => {
          if (typeof item === 'string') {
            return item.trim()
              ? { id: `step-${idx}`, step: idx + 1, text: item.trim(), timer_min: 0 }
              : null;
          }
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const text = String(obj.text ?? obj.instruction ?? '').trim();
            if (!text) return null;
            let timerMin = 0;
            if (obj.timer_min != null && Number.isFinite(Number(obj.timer_min))) {
              timerMin = Math.max(0, Math.round(Number(obj.timer_min)));
            } else if (obj.minutes != null && Number.isFinite(Number(obj.minutes))) {
              timerMin = Math.max(0, Math.round(Number(obj.minutes)));
            } else if (obj.timerSec != null && Number.isFinite(Number(obj.timerSec))) {
              timerMin = Math.max(0, Math.round(Number(obj.timerSec) / 60));
            } else if (obj.timer_sec != null && Number.isFinite(Number(obj.timer_sec))) {
              timerMin = Math.max(0, Math.round(Number(obj.timer_sec) / 60));
            }
            return {
              id: `step-${idx}`,
              step: idx + 1,
              text,
              timer_min: timerMin,
            };
          }
          return null;
        })
        .filter((s): s is StructuredStep => s !== null);
    }
  } catch {
    // Legacy newline text
  }

  return trimmed
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      id: `step-${idx}`,
      step: idx + 1,
      text,
      timer_min: 0,
    }));
}

export function serializeStructuredSteps(steps: StructuredStep[]): string {
  const clean = steps
    .map((s) => ({
      text: s.text.trim(),
      timer_min: Math.max(0, Math.round(Number(s.timer_min) || 0)),
    }))
    .filter((s) => s.text.length > 0)
    .map((s, idx) => ({
      step: idx + 1,
      text: s.text,
      timer_min: s.timer_min,
    }));
  return JSON.stringify(clean);
}

const STOP_WORDS = new Set([
  'для', 'или', 'без', 'под', 'над', 'при', 'вкус', 'вкусу', 'свеж', 'спел', 'тепл', 'горяч', 'холод',
]);

/**
 * Finds ingredients from the recipe list that are mentioned in the current step text
 * using Russian root/stem matching (e.g., "бананы" matches "бананов", "яйца" matches "яйцами/яиц").
 */
export function findMentionedIngredients(
  stepText: string,
  ingredients: StructuredIngredient[]
): StructuredIngredient[] {
  if (!stepText || ingredients.length === 0) return [];
  const lowerStep = stepText.toLowerCase();

  return ingredients.filter((ing) => {
    const words = ing.name
      .toLowerCase()
      .replace(/[^a-zа-яё0-9\s]/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

    return words.some((word) => {
      // Special irregular stem for яйцо / яиц
      if (/^яйц|^яиц/.test(word) && /яйц|яиц|желтк|белк/.test(lowerStep)) {
        return true;
      }
      const stemLen = word.length >= 6 ? Math.min(word.length - 2, 6) : Math.max(3, word.length - 1);
      const stem = word.slice(0, stemLen);
      return lowerStep.includes(stem);
    });
  });
}
