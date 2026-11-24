'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  Coffee,
  Droplets,
  Image as ImageIcon,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Smartphone,
  Sparkles,
  Thermometer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useSync } from '@/components/SyncProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TeaRow } from '@/lib/schema';
import {
  buildNativePhoneTimerUrl,
  launchNativePhoneTimer,
  requestTimerNotificationPermission,
  triggerTimerFinishedAlert,
} from '@/lib/timer-alerts';
import { cn, formatTimerSeconds } from '@/lib/utils';

const TEA_TYPES = [
  'Улун',
  'Шу Пуэр',
  'Шен Пуэр',
  'Зелёный',
  'Красный',
  'Белый',
  'ГАБА',
  'Травяной',
] as const;

const EFFECT_OPTIONS = [
  { id: 'focus', label: '🎯 Фокус и работа' },
  { id: 'energy', label: '⚡ Энергия и утро' },
  { id: 'balance', label: '🌿 Баланс и день' },
  { id: 'relax', label: '🌙 Вечер и расслабление' },
] as const;

type EffectFilter = 'all' | 'energy' | 'focus' | 'balance' | 'relax';
type TypeFilter = 'all' | 'oolong' | 'puerh' | 'green' | 'red' | 'gaba';
type VesselVolume = 120 | 500 | 750 | 1000;
type BrewMethod = 'steeps' | 'infuse' | 'thermos';

const VESSELS: Array<{ id: VesselVolume; label: string; short: string }> = [
  { id: 120, label: 'Гайвань 120 мл', short: '120 мл' },
  { id: 500, label: 'Френч-пресс 500 мл', short: '500 мл' },
  { id: 750, label: 'Термос / Пресс 750 мл', short: '750 мл' },
  { id: 1000, label: 'Термос 1000 мл', short: '1000 мл' },
];

const BREW_METHODS: Array<{ id: BrewMethod; icon: string; label: string }> = [
  { id: 'steeps', icon: '🫖', label: 'Проливами' },
  { id: 'infuse', icon: '⏳', label: 'Настоять' },
  { id: 'thermos', icon: '🫙', label: 'Термос' },
];

const STARTER_TEAS: Array<Omit<TeaRow, 'id' | 'user_id'>> = [
  {
    name: 'Габа Алишань',
    type: 'ГАБА',
    temp_c: 90,
    steep_sec_list: '15, 20, 30, 45, 60, 80, 110',
    grams_per_100ml: 6,
    effect_tag: '🎯 Фокус и работа',
    notes: 'Медовый нектар, печёное яблоко, ягодная кислинка и ровная ясность без суеты.',
    image_url: '/tea/gaba.jpg',
  },
  {
    name: 'Шу Пуэр Гунтин',
    type: 'Шу Пуэр',
    temp_c: 98,
    steep_sec_list: '10, 15, 25, 35, 50, 70, 95, 120',
    grams_per_100ml: 7,
    effect_tag: '⚡ Энергия и утро',
    notes: 'Тёмный шоколад, орех, влажная древесина и плотный бархатный настой. Отлично раскрывается в термосе.',
    image_url: '/tea/puerh.jpg',
  },
  {
    name: 'Да Хун Пао',
    type: 'Улун',
    temp_c: 95,
    steep_sec_list: '15, 20, 30, 45, 60, 85, 110',
    grams_per_100ml: 6,
    effect_tag: '🌿 Баланс и день',
    notes: 'Утёсная минеральность, тёплая карамель, пряная корочка и долгое послевкусие.',
    image_url: '/tea/oolong.jpg',
  },
  {
    name: 'Лунцзин (Колодец Дракона)',
    type: 'Зелёный',
    temp_c: 82,
    steep_sec_list: '20, 30, 45, 65, 90',
    grams_per_100ml: 4.5,
    effect_tag: '🎯 Фокус и работа',
    notes: 'Тыквенные семечки, свежая зелень, сладкий цветочный аромат и лёгкая бодрость.',
    image_url: '/tea/green.jpg',
  },
  {
    name: 'Дянь Хун (Золотые почки)',
    type: 'Красный',
    temp_c: 92,
    steep_sec_list: '15, 25, 35, 50, 70, 95, 120',
    grams_per_100ml: 5,
    effect_tag: '🌙 Вечер и расслабление',
    notes: 'Сухофрукты, гречишный мёд, тёплый ржаной хлеб и мягкое согревающее состояние.',
    image_url: '/tea/red.jpg',
  },
];

function parseSteeps(raw?: string | null): number[] {
  if (!raw) return [15, 20, 30, 45, 60, 85, 110];
  const nums = raw
    .split(/[,;\s]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 1800)
    .map((n) => Math.round(n));
  return nums.length > 0 ? nums : [15, 20, 30, 45, 60, 85, 110];
}

function getDefaultTeaCover(typeRaw?: string | null): string {
  const t = (typeRaw || '').toLowerCase();
  if (t.includes('габа') || t.includes('gaba')) return '/tea/gaba.jpg';
  if (t.includes('пуэр') || t.includes('puer') || t.includes('shu') || t.includes('sheng')) {
    return '/tea/puerh.jpg';
  }
  if (t.includes('красн') || t.includes('red') || t.includes('black') || t.includes('чёрн')) {
    return '/tea/red.jpg';
  }
  if (t.includes('зел') || t.includes('green') || t.includes('бел') || t.includes('white')) {
    return '/tea/green.jpg';
  }
  return '/tea/oolong.jpg';
}

function getTeaAccentStyle(typeRaw?: string | null): { badge: string } {
  const t = (typeRaw || '').toLowerCase();
  if (t.includes('габа') || t.includes('gaba')) {
    return { badge: 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40' };
  }
  if (t.includes('пуэр') || t.includes('puer') || t.includes('shu') || t.includes('sheng')) {
    return { badge: 'bg-orange-600/30 text-orange-200 ring-1 ring-orange-400/40' };
  }
  if (t.includes('красн') || t.includes('red') || t.includes('black') || t.includes('чёрн')) {
    return { badge: 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40' };
  }
  return { badge: 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40' };
}

function matchEffectBucket(tagRaw?: string | null): EffectFilter {
  const s = (tagRaw || '').toLowerCase();
  if (s.includes('энерг') || s.includes('утр') || s.includes('бодр')) return 'energy';
  if (s.includes('фокус') || s.includes('работ') || s.includes('ясн')) return 'focus';
  if (s.includes('вечер') || s.includes('расслаб') || s.includes('сон') || s.includes('спокой')) {
    return 'relax';
  }
  return 'balance';
}

function matchTypeBucket(typeRaw?: string | null): TypeFilter {
  const t = (typeRaw || '').toLowerCase();
  if (t.includes('габа') || t.includes('gaba')) return 'gaba';
  if (t.includes('пуэр') || t.includes('puer')) return 'puerh';
  if (t.includes('улун') || t.includes('oolong')) return 'oolong';
  if (t.includes('зел') || t.includes('green')) return 'green';
  if (t.includes('красн') || t.includes('red') || t.includes('black')) return 'red';
  return 'all';
}

function isDancongTea(tea: TeaRow): boolean {
  const hay = `${tea.name || ''} ${tea.type || ''} ${tea.notes || ''}`.toLowerCase();
  return hay.includes('данцун') || hay.includes('dancong') || hay.includes('фэн хуан');
}

function getThermosCompatibility(tea: TeaRow): 'great' | 'warn' | 'neutral' {
  const hay = `${tea.name || ''} ${tea.type || ''} ${tea.notes || ''}`.toLowerCase();
  if (
    hay.includes('зел') ||
    hay.includes('green') ||
    hay.includes('данцун') ||
    hay.includes('dancong') ||
    hay.includes('дарджилинг') ||
    hay.includes('darjeeling') ||
    hay.includes('silver tips') ||
    hay.includes('серебрян')
  ) {
    return 'warn';
  }
  if (
    hay.includes('пуэр') ||
    hay.includes('puer') ||
    hay.includes('габа') ||
    hay.includes('gaba') ||
    hay.includes('шоу мэй') ||
    hay.includes('бел') ||
    hay.includes('white')
  ) {
    return 'great';
  }
  return 'neutral';
}

function computeTwoLevelBrewSpec(
  tea: TeaRow,
  volume: VesselVolume,
  method: BrewMethod
): {
  grams: number;
  modeLabel: string;
  infuseSteps?: Array<{ label: string; sec: number }>;
  thermosSec?: number;
  thermosCompat?: 'great' | 'warn' | 'neutral';
} {
  const base = Number(tea.grams_per_100ml) || 5;
  const densityFactor = Math.max(0.85, Math.min(1.15, base / 5.5));

  if (method === 'steeps') {
    let grams: number;
    if (volume === 120) {
      grams = Math.round(base * 1.2 * 10) / 10;
    } else if (volume === 500) {
      // ~2.2–2.5 г на 100 мл -> 11–14 г на 500 мл
      grams = Math.max(11, Math.min(14, Math.round(12 * densityFactor * 10) / 10));
    } else if (volume === 750) {
      // 16–18 г на 750 мл
      grams = Math.max(16, Math.min(18, Math.round(17 * densityFactor * 10) / 10));
    } else {
      grams = Math.max(20, Math.min(24, Math.round(22 * densityFactor * 10) / 10));
    }
    return {
      grams,
      modeLabel: `Проливами · ${volume} мл`,
    };
  }

  if (method === 'infuse') {
    // ~0.8–1.0 г на 100 мл
    const per100 = Math.max(0.8, Math.min(1.0, Math.round((0.88 * densityFactor) * 100) / 100));
    const grams = Math.round(((volume / 100) * per100) * 10) / 10;
    const firstSec = isDancongTea(tea) ? 150 : 210; // 2.5 мин для Данцуна, 3.5 мин для остальных
    return {
      grams,
      modeLabel: `Настоять и слить · ${volume} мл`,
      infuseSteps: [
        { label: `1-й настой (${firstSec === 150 ? '2.5 мин' : '3.5 мин'})`, sec: firstSec },
        { label: '2-й настой (5.5 мин)', sec: 330 },
      ],
    };
  }

  // thermos: облегчённая закладка ~0.65–0.8 г на 100 мл
  const per100 = Math.max(0.65, Math.min(0.8, Math.round((0.72 * densityFactor) * 100) / 100));
  const grams = Math.round(((volume / 100) * per100) * 10) / 10;
  return {
    grams,
    modeLabel: `На весь день в термосе · ${volume} мл`,
    thermosSec: 900, // 15 мин
    thermosCompat: getThermosCompatibility(tea),
  };
}

interface ActiveBrewTimer {
  teaId: string;
  teaName: string;
  volume: VesselVolume;
  method: BrewMethod;
  stepIdx: number;
  label: string;
  totalSec: number;
  remainingSec: number;
  running: boolean;
  endTimestamp: number | null;
}

interface ParsedTeaNotes {
  storyParagraphs: Array<{ label?: string; text: string }>;
  brewTips: Array<{ label: string; text: string }>;
}

const BREW_TIP_LABEL_RE =
  /^(?:[•\-–—*]\s*)?((?:гайвань|френч-?пресс|термос|чайник|колба|пролив\S*|настаиван\S*|варка|холодн\S*)[^:\n]{0,36}):\s*(.+)$/i;

const STORY_LABEL_RE =
  /^(?:[•\-–—*]\s*)?([А-ЯЁA-Z][^:\n]{1,32}):\s*(.+)$/;

function parseTeaStoryNotes(raw?: string | null): ParsedTeaNotes {
  if (!raw || !raw.trim()) return { storyParagraphs: [], brewTips: [] };
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const storyParagraphs: Array<{ label?: string; text: string }> = [];
  const brewTips: Array<{ label: string; text: string }> = [];

  for (const line of lines) {
    const brewMatch = line.match(BREW_TIP_LABEL_RE);
    if (brewMatch) {
      brewTips.push({ label: brewMatch[1].trim(), text: brewMatch[2].trim() });
      continue;
    }
    const storyMatch = line.match(STORY_LABEL_RE);
    if (storyMatch) {
      storyParagraphs.push({ label: storyMatch[1].trim(), text: storyMatch[2].trim() });
      continue;
    }
    storyParagraphs.push({ text: line.replace(/^[•\-–—*]\s*/, '') });
  }

  return { storyParagraphs, brewTips };
}

export function TeaCardModule() {
  const teaTable = useTable('tea');
  const { notify } = useSync();
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [effectFilter, setEffectFilter] = useState<EffectFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  // Per-card state: vessel volume (default 120ml), brew method (default steeps), selected steep/infuse step, completed steeps
  const [volumes, setVolumes] = useState<Record<string, VesselVolume>>({});
  const [methods, setMethods] = useState<Record<string, BrewMethod>>({});
  const [selectedSteep, setSelectedSteep] = useState<Record<string, number>>({});
  const [selectedInfuseStep, setSelectedInfuseStep] = useState<Record<string, number>>({});
  const [doneSteeps, setDoneSteeps] = useState<Record<string, number[]>>({});

  // Single drift-proof brewing timer across the Tea Library
  const [brewTimer, setBrewTimer] = useState<ActiveBrewTimer | null>(null);

  // Tea Detail & Story Modal
  const [detailTeaId, setDetailTeaId] = useState<string | null>(null);
  const detailTea = useMemo(
    () => (detailTeaId ? teaTable.rows.find((t) => t.id === detailTeaId) ?? null : null),
    [detailTeaId, teaTable.rows]
  );

  // Add / Edit Tea Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<string>('Улун');
  const [effectTag, setEffectTag] = useState<string>(EFFECT_OPTIONS[0].label);
  const [tempC, setTempC] = useState('90');
  const [grams, setGrams] = useState('5');
  const [steepList, setSteepList] = useState('15, 20, 30, 45, 60, 85, 110');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Real-time drift-proof countdown (endTimestamp - Date.now()) + visibilitychange sync
  useEffect(() => {
    if (!brewTimer?.running || !brewTimer.endTimestamp) return;

    const syncBrewTimer = () => {
      const now = Date.now();
      setBrewTimer((prev) => {
        if (!prev || !prev.running || !prev.endTimestamp) return prev;
        const rem = Math.max(0, Math.ceil((prev.endTimestamp - now) / 1000));
        if (rem <= 0) {
          if (prev.method === 'steeps') {
            const tea = teaTable.rows.find((t) => t.id === prev.teaId);
            const steeps = parseSteeps(tea?.steep_sec_list);
            setDoneSteeps((dPrev) => {
              const cur = new Set(dPrev[prev.teaId] || []);
              cur.add(prev.stepIdx);
              return { ...dPrev, [prev.teaId]: Array.from(cur) };
            });
            const nextIdx = Math.min(steeps.length - 1, prev.stepIdx + 1);
            setSelectedSteep((sPrev) => ({ ...sPrev, [prev.teaId]: nextIdx }));
          } else if (prev.method === 'infuse' && prev.stepIdx === 0) {
            setSelectedInfuseStep((sPrev) => ({ ...sPrev, [prev.teaId]: 1 }));
          }

          triggerTimerFinishedAlert(`Чай готов: ${prev.teaName}`, `${prev.label} завершён!`);
          notify(`🍵 ${prev.teaName}: ${prev.label} готов!`, 'success');
          return null;
        }
        if (rem === prev.remainingSec) return prev;
        return { ...prev, remainingSec: rem };
      });
    };

    syncBrewTimer();
    const id = setInterval(syncBrewTimer, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        syncBrewTimer();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [brewTimer?.running, brewTimer?.endTimestamp, notify, teaTable.rows]);

  const filteredTeas = useMemo(() => {
    return teaTable.rows.filter((tea) => {
      if (effectFilter !== 'all' && matchEffectBucket(tea.effect_tag) !== effectFilter) {
        return false;
      }
      if (typeFilter !== 'all' && matchTypeBucket(tea.type) !== typeFilter) {
        return false;
      }
      return true;
    });
  }, [effectFilter, teaTable.rows, typeFilter]);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setType('Улун');
    setEffectTag(EFFECT_OPTIONS[0].label);
    setTempC('90');
    setGrams('5');
    setSteepList('15, 20, 30, 45, 60, 85, 110');
    setNotes('');
    setImageUrl('');
    setModalOpen(true);
  };

  const openEditModal = (tea: TeaRow) => {
    setEditingId(tea.id);
    setName(tea.name || '');
    setType(tea.type || 'Улун');
    setEffectTag(tea.effect_tag || EFFECT_OPTIONS[0].label);
    setTempC(String(tea.temp_c ?? 90));
    setGrams(String(tea.grams_per_100ml ?? 5));
    setSteepList(tea.steep_sec_list || '15, 20, 30, 45, 60, 85, 110');
    setNotes(tea.notes || '');
    setImageUrl(tea.image_url || '');
    setModalOpen(true);
  };

  const handleUploadTeaPhoto = async (file: File) => {
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/tea/upload-photo', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as { ok?: boolean; imageUrl?: string; error?: string };
      if (!res.ok || !json.ok || !json.imageUrl) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setImageUrl(json.imageUrl);
      haptic(10);
      notify('Фото чая загружено на Google Drive', 'success');
    } catch (err) {
      notify(`Ошибка загрузки фото: ${String(err)}`, 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveTea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    haptic(10);
    await teaTable.upsert({
      ...(editingId ? { id: editingId } : {}),
      name: name.trim(),
      type: type.trim() || 'Улун',
      temp_c: Math.max(60, Math.min(100, Number(tempC) || 90)),
      grams_per_100ml: Math.max(1, Number(grams) || 5),
      steep_sec_list: steepList.trim() || '15, 20, 30, 45, 60, 85, 110',
      effect_tag: effectTag.trim() || EFFECT_OPTIONS[0].label,
      notes: notes.trim() || null,
      image_url: imageUrl.trim() || null,
    });
    setModalOpen(false);
    notify(editingId ? 'Сорт чая обновлён' : 'Чай добавлен на полку', 'success');
  };

  const handleLoadStarterCollection = async () => {
    haptic([10, 20]);
    for (const starter of STARTER_TEAS) {
      await teaTable.upsert(starter);
    }
    notify('Базовая коллекция из 5 чаёв загружена', 'success');
  };

  const startOrToggleTimer = (
    tea: TeaRow,
    volume: VesselVolume,
    method: BrewMethod,
    stepIdx: number,
    sec: number,
    label: string
  ) => {
    haptic(10);
    requestTimerNotificationPermission();
    const now = Date.now();

    if (
      brewTimer &&
      brewTimer.teaId === tea.id &&
      brewTimer.volume === volume &&
      brewTimer.method === method &&
      brewTimer.stepIdx === stepIdx
    ) {
      if (brewTimer.running) {
        const rem = brewTimer.endTimestamp
          ? Math.max(0, Math.ceil((brewTimer.endTimestamp - now) / 1000))
          : brewTimer.remainingSec;
        setBrewTimer({ ...brewTimer, running: false, remainingSec: rem, endTimestamp: null });
      } else {
        const rem = brewTimer.remainingSec > 0 ? brewTimer.remainingSec : sec;
        setBrewTimer({
          ...brewTimer,
          running: true,
          remainingSec: rem,
          endTimestamp: now + rem * 1000,
        });
      }
      return;
    }

    if (method === 'steeps') {
      setSelectedSteep((prev) => ({ ...prev, [tea.id]: stepIdx }));
    }
    setBrewTimer({
      teaId: tea.id,
      teaName: tea.name,
      volume,
      method,
      stepIdx,
      label,
      totalSec: sec,
      remainingSec: sec,
      running: true,
      endTimestamp: now + sec * 1000,
    });
  };

  const resetTeaSession = (teaId: string) => {
    haptic(8);
    setDoneSteeps((prev) => ({ ...prev, [teaId]: [] }));
    setSelectedSteep((prev) => ({ ...prev, [teaId]: 0 }));
    if (brewTimer?.teaId === teaId) {
      setBrewTimer(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
            Tea Library &amp; Gongfu Brewing
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Чайная библиотека
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {teaTable.rows.length < 3 && (
            <button
              type="button"
              onClick={() => void handleLoadStarterCollection()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 text-xs font-medium text-secondary transition-colors hover:bg-subtle hover:text-ink"
            >
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              <span>Базовая коллекция</span>
            </button>
          )}
          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить чай</span>
          </motion.button>
        </div>
      </header>

      {/* Filter Bar */}
      <section className="space-y-2.5 rounded-2xl border border-white/10 bg-surface p-3.5 shadow-gallery">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'energy', label: '⚡ Энергия (Утро)' },
              { id: 'focus', label: '🎯 Фокус (День)' },
              { id: 'balance', label: '🌿 Баланс' },
              { id: 'relax', label: '🌙 Расслабление (Вечер)' },
            ] as Array<{ id: EffectFilter; label: string }>
          ).map((ef) => (
            <button
              key={ef.id}
              type="button"
              onClick={() => {
                haptic(6);
                setEffectFilter(ef.id);
              }}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                effectFilter === ef.id
                  ? 'bg-accent text-accent-fg'
                  : 'bg-canvas text-secondary hover:bg-subtle hover:text-ink'
              )}
            >
              {ef.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline pt-2.5">
          {(
            [
              { id: 'all', label: 'Все типы' },
              { id: 'oolong', label: 'Улун' },
              { id: 'puerh', label: 'Пуэр' },
              { id: 'green', label: 'Зелёный' },
              { id: 'red', label: 'Красный' },
              { id: 'gaba', label: 'ГАБА' },
            ] as Array<{ id: TypeFilter; label: string }>
          ).map((tf) => (
            <button
              key={tf.id}
              type="button"
              onClick={() => {
                haptic(6);
                setTypeFilter(tf.id);
              }}
              className={cn(
                'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                typeFilter === tf.id
                  ? 'bg-ink text-canvas'
                  : 'bg-canvas text-muted hover:bg-subtle hover:text-ink'
              )}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </section>

      {/* Tea Shelf Grid */}
      {filteredTeas.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/10 bg-surface/60 px-6 py-16 text-center">
          <Coffee className="mx-auto h-9 w-9 text-accent/70" />
          <h3 className="mt-3 text-base font-semibold text-ink">
            {teaTable.rows.length === 0 ? 'Чайная полка пока пуста' : 'Нет чаёв по фильтру'}
          </h3>
          <p className="mt-1 text-xs text-muted">
            Добавь свой сорт с фото пачки/листа или загрузи базовую коллекцию из 5 популярных чаёв.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {teaTable.rows.length === 0 && (
              <button
                type="button"
                onClick={() => void handleLoadStarterCollection()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Загрузить базовую коллекцию</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-subtle px-4 py-2 text-xs font-medium text-ink"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Добавить чай</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredTeas.map((tea) => {
            const accent = getTeaAccentStyle(tea.type);
            const coverSrc = tea.image_url?.trim() || getDefaultTeaCover(tea.type);
            const steeps = parseSteeps(tea.steep_sec_list);
            const vol: VesselVolume = volumes[tea.id] ?? 120;
            const method: BrewMethod = methods[tea.id] ?? 'steeps';
            const spec = computeTwoLevelBrewSpec(tea, vol, method);

            const activeSteepIdx = Math.min(steeps.length - 1, selectedSteep[tea.id] ?? 0);
            const infuseStepIdx = selectedInfuseStep[tea.id] ?? 0;
            const activeInfuse = spec.infuseSteps?.[infuseStepIdx] ?? spec.infuseSteps?.[0];

            const activeStepIdx = method === 'steeps' ? activeSteepIdx : method === 'infuse' ? infuseStepIdx : 0;
            const targetSec =
              method === 'steeps'
                ? (steeps[activeSteepIdx] ?? 20)
                : method === 'infuse'
                  ? (activeInfuse?.sec ?? 210)
                  : (spec.thermosSec ?? 900);
            const timerLabel =
              method === 'steeps'
                ? `Пролив #${activeSteepIdx + 1}`
                : method === 'infuse'
                  ? (activeInfuse?.label ?? '1-й настой')
                  : 'Термос 15 мин';
            const completedList = doneSteeps[tea.id] || [];

            const isThisTimer =
              brewTimer?.teaId === tea.id &&
              brewTimer?.volume === vol &&
              brewTimer?.method === method &&
              brewTimer?.stepIdx === activeStepIdx;
            const displaySec = isThisTimer ? brewTimer.remainingSec : targetSec;
            const isRunning = Boolean(isThisTimer && brewTimer?.running);

            const nativeTimerInfo = buildNativePhoneTimerUrl(
              displaySec,
              `${tea.name} · ${timerLabel}`
            );

            return (
              <article
                key={tea.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121214] shadow-gallery transition-all hover:border-white/20"
              >
                {/* Aesthetic Horizontal Photo Cover (144px) — clickable to open Story Modal */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    haptic(8);
                    setDetailTeaId(tea.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailTeaId(tea.id);
                    }
                  }}
                  className="relative h-[144px] w-full cursor-pointer overflow-hidden bg-[#0A0A0B] focus:outline-none"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={coverSrc}
                    alt={tea.name}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#121214] via-[#121214]/45 to-black/25" />

                  {/* Top-left Type & Effect Badges */}
                  <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5 pr-16">
                    <span
                      className={cn(
                        'rounded-lg px-2 py-0.5 font-mono text-[10px] font-medium backdrop-blur-md',
                        accent.badge
                      )}
                    >
                      {tea.type || 'Чай'}
                    </span>
                    {tea.effect_tag && (
                      <span className="rounded-lg bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md">
                        {tea.effect_tag}
                      </span>
                    )}
                  </div>

                  {/* Top-right Edit/Delete (stopPropagation so they don't open Story Modal) */}
                  <div
                    className="absolute right-2.5 top-2.5 flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(tea);
                      }}
                      aria-label="Редактировать чай"
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/55 text-white/75 backdrop-blur-md transition-colors hover:bg-black/80 hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        haptic(10);
                        void teaTable.remove(tea.id);
                      }}
                      aria-label="Удалить чай"
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/55 text-white/75 backdrop-blur-md transition-colors hover:bg-rose-500/80 hover:text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Title over smooth bottom gradient */}
                  <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                    <h3 className="line-clamp-1 text-lg font-semibold leading-tight text-white drop-shadow-sm transition-colors group-hover:text-orange-200">
                      {tea.name}
                    </h3>
                  </div>
                </div>

                {/* Card Body */}
                <div className="flex flex-1 flex-col justify-between space-y-3.5 p-4 pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setDetailTeaId(tea.id);
                    }}
                    className="group/desc w-full rounded-xl text-left transition-colors hover:bg-white/[0.03] focus:outline-none"
                  >
                    {tea.notes ? (
                      <p className="line-clamp-2 text-xs leading-relaxed text-white/65 transition-colors group-hover/desc:text-white/85">
                        {tea.notes}
                      </p>
                    ) : (
                      <p className="text-xs italic text-white/35">
                        Нет описания — откройте карточку, чтобы добавить заметки о вкусе
                      </p>
                    )}
                    <span className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] font-medium text-orange-400/85 transition-colors group-hover/desc:text-orange-300">
                      Подробнее →
                    </span>
                  </button>

                  {/* 2-Level Brewing Calculator: Volume (120/500/750/1000) x Method (Steeps/Infuse/Thermos) */}
                  <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                    {/* Level 1: Vessel Volume */}
                    <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.05] p-0.5 font-mono text-[10px]">
                      {VESSELS.map((v) => {
                        const active = vol === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              haptic(6);
                              setVolumes((prev) => ({ ...prev, [tea.id]: v.id }));
                            }}
                            title={v.label}
                            className={cn(
                              'rounded-lg py-1.5 text-center transition-colors tabular-nums',
                              active
                                ? 'bg-white/15 font-semibold text-white'
                                : 'text-white/50 hover:text-white'
                            )}
                          >
                            {v.short}
                          </button>
                        );
                      })}
                    </div>

                    {/* Level 2: Brewing Method */}
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.05] p-0.5 text-[11px]">
                      {BREW_METHODS.map((m) => {
                        const active = method === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              haptic(6);
                              setMethods((prev) => ({ ...prev, [tea.id]: m.id }));
                            }}
                            className={cn(
                              'inline-flex items-center justify-center gap-1 rounded-lg py-1 font-medium transition-colors',
                              active
                                ? 'bg-orange-500 text-white'
                                : 'text-white/60 hover:bg-white/[0.05] hover:text-white'
                            )}
                          >
                            <span>{m.icon}</span>
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Calculated Temp + Weight */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                      <div className="flex items-center gap-3 font-mono text-white/90">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Thermometer className="h-3.5 w-3.5 text-orange-400" />
                          {tea.temp_c ?? 90}°C
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Scale className="h-3.5 w-3.5 text-emerald-400" />
                          <strong className="text-white">{spec.grams} г</strong>
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-white/50">{spec.modeLabel}</span>
                    </div>

                    {/* Smart Thermos Compatibility Indicator */}
                    {method === 'thermos' && spec.thermosCompat === 'great' && (
                      <div className="flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300">
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>Отлично держит термос весь день</span>
                      </div>
                    )}
                    {method === 'thermos' && spec.thermosCompat === 'warn' && (
                      <div className="flex items-start gap-1.5 rounded-xl bg-amber-500/15 px-2.5 py-1.5 text-[11px] leading-snug text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Может уйти в горечь при долгом настаивании — лучше проливами или настоять и слить
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Interactive Brewing Area (adapts to Method) */}
                  <div className="space-y-3">
                    {method === 'steeps' ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-white/45">
                            <Droplets className="h-3 w-3 text-sky-400" />
                            Проливы ({completedList.length}/{steeps.length})
                          </span>
                          {completedList.length > 0 && (
                            <button
                              type="button"
                              onClick={() => resetTeaSession(tea.id)}
                              className="inline-flex items-center gap-1 font-mono text-[10px] text-white/50 hover:text-white"
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                              Сбросить
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {steeps.map((sec, idx) => {
                            const isSelected = idx === activeSteepIdx;
                            const isDone = completedList.includes(idx);
                            return (
                              <button
                                key={`${tea.id}-s-${idx}`}
                                type="button"
                                onClick={() => {
                                  haptic(6);
                                  setSelectedSteep((prev) => ({ ...prev, [tea.id]: idx }));
                                }}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[10px] transition-all tabular-nums',
                                  isSelected
                                    ? 'bg-orange-500 font-semibold text-white'
                                    : isDone
                                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                                      : 'bg-white/[0.06] text-white/65 hover:bg-white/10 hover:text-white'
                                )}
                              >
                                {isDone && !isSelected && <Check className="h-2.5 w-2.5" />}
                                <span>
                                  {idx + 1}:{sec}с
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    ) : method === 'infuse' && spec.infuseSteps ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-1.5">
                          {spec.infuseSteps.map((st, idx) => (
                            <button
                              key={st.label}
                              type="button"
                              onClick={() => {
                                haptic(6);
                                setSelectedInfuseStep((prev) => ({ ...prev, [tea.id]: idx }));
                              }}
                              className={cn(
                                'rounded-xl px-2.5 py-2 text-left font-mono text-[11px] transition-colors',
                                infuseStepIdx === idx
                                  ? 'bg-orange-500/20 font-semibold text-orange-300 ring-1 ring-orange-500/40'
                                  : 'bg-white/[0.05] text-white/65 hover:bg-white/10'
                              )}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-white/55">
                          Слить / отжать френч-пресс после сигнала таймера.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-white/[0.04] px-3 py-2 text-[11px] text-white/70">
                        Засыпьте <strong className="text-white">{spec.grams} г</strong> в термос {vol} мл ({tea.temp_c ?? 90}°C) — готов через <strong className="text-white">15 мин</strong>.
                      </div>
                    )}

                    {/* Brew Timer CTA + Native Phone Timer */}
                    <div className="flex items-center gap-2 pt-0.5">
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        transition={springSnappy}
                        type="button"
                        onClick={() =>
                          startOrToggleTimer(
                            tea,
                            vol,
                            method,
                            activeStepIdx,
                            targetSec,
                            timerLabel
                          )
                        }
                        className={cn(
                          'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors tabular-nums',
                          isRunning
                            ? 'bg-white/15 text-white hover:bg-white/25'
                            : 'bg-orange-500 text-white hover:opacity-95'
                        )}
                      >
                        {isRunning ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span>Пауза · {formatTimerSeconds(displaySec)}</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>
                              Заварить (
                              {displaySec >= 60 ? formatTimerSeconds(displaySec) : `${displaySec}с`})
                            </span>
                          </>
                        )}
                      </motion.button>

                      <button
                        type="button"
                        title={nativeTimerInfo.hint}
                        onClick={() => {
                          haptic(8);
                          const res = launchNativePhoneTimer(
                            displaySec,
                            `${tea.name} · ${timerLabel}`
                          );
                          if (res.platform === 'ios') {
                            notify(res.hint, 'neutral');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-white/[0.08] px-3 py-2.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/15"
                      >
                        <Smartphone className="h-3.5 w-3.5 text-orange-400" />
                        <span className="hidden sm:inline">На телефон</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Tea Detail & Story Modal */}
      <BottomSheet
        open={Boolean(detailTea)}
        onClose={() => setDetailTeaId(null)}
        maxWidthClass="sm:max-w-2xl"
      >
        {detailTea && (() => {
          const dAccent = getTeaAccentStyle(detailTea.type);
          const dCover = detailTea.image_url?.trim() || getDefaultTeaCover(detailTea.type);
          const dParsed = parseTeaStoryNotes(detailTea.notes);
          const dVol: VesselVolume = volumes[detailTea.id] ?? 120;
          const dMethod: BrewMethod = methods[detailTea.id] ?? 'steeps';
          const dSpec = computeTwoLevelBrewSpec(detailTea, dVol, dMethod);
          const dSteeps = parseSteeps(detailTea.steep_sec_list);
          const dSteepIdx = Math.min(selectedSteep[detailTea.id] ?? 0, dSteeps.length - 1);
          const dInfuseIdx = Math.min(
            selectedInfuseStep[detailTea.id] ?? 0,
            (dSpec.infuseSteps?.length ?? 1) - 1
          );
          const dActiveInfuse = dSpec.infuseSteps?.[dInfuseIdx];
          const dStepIdx = dMethod === 'steeps' ? dSteepIdx : dMethod === 'infuse' ? dInfuseIdx : 0;
          const dTargetSec =
            dMethod === 'steeps'
              ? dSteeps[dSteepIdx]
              : dMethod === 'infuse'
                ? (dActiveInfuse?.sec ?? 150)
                : (dSpec.thermosSec ?? 900);
          const dTimerLabel =
            dMethod === 'steeps'
              ? `Пролив #${dSteepIdx + 1}`
              : dMethod === 'infuse'
                ? (dActiveInfuse?.label ?? '1-й настой')
                : 'Термос 15 мин';
          const dIsThisTimer =
            brewTimer?.teaId === detailTea.id &&
            brewTimer?.volume === dVol &&
            brewTimer?.method === dMethod &&
            brewTimer?.stepIdx === dStepIdx;
          const dDisplaySec = dIsThisTimer ? brewTimer.remainingSec : dTargetSec;
          const dIsRunning = Boolean(dIsThisTimer && brewTimer?.running);
          const dNativeInfo = buildNativePhoneTimerUrl(
            dDisplaySec,
            `${detailTea.name} · ${dTimerLabel}`
          );

          return (
            <div className="flex max-h-[88dvh] flex-col overflow-hidden bg-[#121214] text-white">
              {/* Atmospheric Hero Cover (215px) */}
              <div className="relative h-[215px] w-full shrink-0 overflow-hidden bg-[#0A0A0B]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={dCover}
                  alt={detailTea.name}
                  className="h-full w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#121214] via-[#121214]/45 to-black/30" />

                <div className="absolute left-4 top-4 flex flex-wrap items-center gap-1.5 pr-12">
                  <span
                    className={cn(
                      'rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold backdrop-blur-md',
                      dAccent.badge
                    )}
                  >
                    {detailTea.type || 'Чай'}
                  </span>
                  {detailTea.effect_tag && (
                    <span className="rounded-lg bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur-md">
                      {detailTea.effect_tag}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDetailTeaId(null)}
                  aria-label="Закрыть"
                  className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-xl bg-black/55 text-white/80 backdrop-blur-md transition-colors hover:bg-black/80 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>

                <div className="absolute inset-x-5 bottom-4">
                  <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white drop-shadow-sm">
                    {detailTea.name}
                  </h2>
                </div>
              </div>

              {/* Scrollable Tea Story & Brewing Passport */}
              <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5">
                {/* 1. Story, Origin & Tasting Profile */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
                      История, происхождение и профиль вкуса
                    </h3>
                  </div>

                  {dParsed.storyParagraphs.length === 0 && dParsed.brewTips.length === 0 ? (
                    <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-4 text-xs text-white/50">
                      История и заметки о дегустации пока не добавлены. Нажмите «Редактировать» ниже, чтобы записать впечатления.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {dParsed.storyParagraphs.length > 0 && (
                        <div className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-4 text-[13.5px] leading-relaxed text-white/80">
                          {dParsed.storyParagraphs.map((para, idx) => (
                            <p key={idx}>
                              {para.label && (
                                <strong className="mr-1.5 font-semibold text-orange-300">
                                  {para.label}:
                                </strong>
                              )}
                              <span>{para.text}</span>
                            </p>
                          ))}
                        </div>
                      )}

                      {dParsed.brewTips.length > 0 && (
                        <div className="space-y-2">
                          <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-white/45">
                            Рекомендации по посуде
                          </span>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {dParsed.brewTips.map((tip, idx) => (
                              <div
                                key={idx}
                                className="rounded-xl border border-orange-500/20 bg-orange-500/[0.06] px-3.5 py-2.5"
                              >
                                <div className="font-mono text-[11px] font-semibold text-orange-300">
                                  {tip.label}
                                </div>
                                <p className="mt-1 text-xs leading-relaxed text-white/80">
                                  {tip.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 2. Brewing Passport & Interactive Quick-Start Calculator */}
                <section className="space-y-3">
                  <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
                    Паспорт заваривания и таймер
                  </h3>

                  {/* Summary metrics */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-white/[0.08] bg-[#0B0B0D] px-3 py-2.5">
                      <div className="font-mono text-[10px] text-white/45">Температура</div>
                      <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-sm font-semibold text-white tabular-nums">
                        <Thermometer className="h-3.5 w-3.5 text-orange-400" />
                        {detailTea.temp_c ?? 90}°C
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-[#0B0B0D] px-3 py-2.5">
                      <div className="font-mono text-[10px] text-white/45">Базовая норма</div>
                      <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-sm font-semibold text-white tabular-nums">
                        <Scale className="h-3.5 w-3.5 text-emerald-400" />
                        {detailTea.grams_per_100ml ?? 5} г/100мл
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-[#0B0B0D] px-3 py-2.5">
                      <div className="font-mono text-[10px] text-white/45">Проливы</div>
                      <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-sm font-semibold text-white tabular-nums">
                        <Droplets className="h-3.5 w-3.5 text-sky-400" />
                        {dSteeps.length} шт.
                      </div>
                    </div>
                  </div>

                  {/* Interactive Calculator inside Modal */}
                  <div className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3.5">
                    <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.05] p-0.5 font-mono text-[11px]">
                      {VESSELS.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setVolumes((prev) => ({ ...prev, [detailTea.id]: v.id }));
                          }}
                          className={cn(
                            'rounded-lg py-1.5 text-center transition-colors tabular-nums',
                            dVol === v.id
                              ? 'bg-white/15 font-semibold text-white'
                              : 'text-white/50 hover:text-white'
                          )}
                        >
                          {v.short}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.05] p-0.5 text-xs">
                      {BREW_METHODS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setMethods((prev) => ({ ...prev, [detailTea.id]: m.id }));
                          }}
                          className={cn(
                            'inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors',
                            dMethod === m.id
                              ? 'bg-orange-500 text-white'
                              : 'text-white/60 hover:bg-white/[0.05] hover:text-white'
                          )}
                        >
                          <span>{m.icon}</span>
                          <span>{m.label}</span>
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                      <span className="font-mono text-white/90">
                        Закладка: <strong className="text-emerald-400">{dSpec.grams} г</strong> ·{' '}
                        <strong className="text-orange-300">{detailTea.temp_c ?? 90}°C</strong>
                      </span>
                      <span className="font-mono text-[10px] text-white/50">{dSpec.modeLabel}</span>
                    </div>

                    {dMethod === 'steeps' && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {dSteeps.map((sec, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              haptic(6);
                              setSelectedSteep((prev) => ({ ...prev, [detailTea.id]: idx }));
                            }}
                            className={cn(
                              'rounded-lg px-2 py-1 font-mono text-[10px] tabular-nums transition-colors',
                              dSteepIdx === idx
                                ? 'bg-orange-500 font-semibold text-white'
                                : 'bg-white/[0.06] text-white/65 hover:bg-white/10 hover:text-white'
                            )}
                          >
                            {idx + 1}:{sec}с
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        transition={springSnappy}
                        type="button"
                        onClick={() =>
                          startOrToggleTimer(
                            detailTea,
                            dVol,
                            dMethod,
                            dStepIdx,
                            dTargetSec,
                            dTimerLabel
                          )
                        }
                        className={cn(
                          'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors tabular-nums',
                          dIsRunning
                            ? 'bg-white/15 text-white hover:bg-white/25'
                            : 'bg-orange-500 text-white hover:opacity-95'
                        )}
                      >
                        {dIsRunning ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span>Пауза · {formatTimerSeconds(dDisplaySec)}</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>
                              Заварить (
                              {dDisplaySec >= 60 ? formatTimerSeconds(dDisplaySec) : `${dDisplaySec}с`})
                            </span>
                          </>
                        )}
                      </motion.button>

                      <button
                        type="button"
                        title={dNativeInfo.hint}
                        onClick={() => {
                          haptic(8);
                          const res = launchNativePhoneTimer(
                            dDisplaySec,
                            `${detailTea.name} · ${dTimerLabel}`
                          );
                          if (res.platform === 'ios') notify(res.hint, 'neutral');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] px-3.5 py-2.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/15"
                      >
                        <Smartphone className="h-3.5 w-3.5 text-orange-400" />
                        <span>На телефон</span>
                      </button>
                    </div>
                  </div>
                </section>
              </div>

              {/* Footer Actions */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-[#0E0E10] px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = detailTea;
                    setDetailTeaId(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
                >
                  <Pencil className="h-3.5 w-3.5 text-orange-400" />
                  <span>Редактировать</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTeaId(null)}
                  className="rounded-xl bg-orange-500 px-5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95"
                >
                  Закрыть
                </button>
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      {/* Add / Edit Tea Modal (with Google Drive Photo Upload) */}
      <BottomSheet
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        maxWidthClass="sm:max-w-lg"
      >
        <form onSubmit={handleSaveTea} className="space-y-3.5 p-6">
          <h3 className="text-base font-semibold text-ink">
            {editingId ? 'Редактировать сорт чая' : 'Добавить чай на полку'}
          </h3>

          {/* Photo Preview + Upload to Google Drive or Direct URL */}
          <div className="space-y-2.5 rounded-2xl border border-hairline bg-canvas p-3">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl.trim() || getDefaultTeaCover(type)}
                alt="Превью чая"
                onError={(e) => {
                  const fallback = getDefaultTeaCover(type);
                  if (!e.currentTarget.src.endsWith(fallback)) {
                    e.currentTarget.src = fallback;
                  }
                }}
                className="h-16 w-24 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-subtle px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas disabled:opacity-50"
                  >
                    {uploadingPhoto ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    ) : (
                      <Upload className="h-3.5 w-3.5 text-accent" />
                    )}
                    <span>{uploadingPhoto ? 'Загрузка…' : 'Загрузить фото'}</span>
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="text-[11px] text-muted hover:text-ink"
                    >
                      Сбросить
                    </button>
                  )}
                </div>
                <p className="flex items-center gap-1 text-[10px] text-muted">
                  <ImageIcon className="h-3 w-3" />
                  <span>Загрузите на Google Drive или вставьте ссылку ниже</span>
                </p>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadTeaPhoto(f);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>
            </div>

            <input
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://... (прямая ссылка на фото или изображение)"
              className="w-full rounded-xl border border-hairline bg-surface px-3 py-2 font-mono text-[11px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
              Название сорта
            </label>
            <input
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например, Габа Алишань"
              className="w-full rounded-xl bg-subtle px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
                Тип чая
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full rounded-xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none"
              >
                {TEA_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
                Эффект и время дня
              </label>
              <select
                value={effectTag}
                onChange={(e) => setEffectTag(e.target.value)}
                className="w-full rounded-xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none"
              >
                {EFFECT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.label}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
                Температура воды (°C)
              </label>
              <input
                type="number"
                min={60}
                max={100}
                value={tempC}
                onChange={(e) => setTempC(e.target.value)}
                className="w-full rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-ink focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
                Граммовка на 100 мл (г)
              </label>
              <input
                type="number"
                step="0.5"
                min={1}
                max={20}
                value={grams}
                onChange={(e) => setGrams(e.target.value)}
                className="w-full rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-ink focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
              Схема проливов в секундах (через запятую)
            </label>
            <input
              type="text"
              value={steepList}
              onChange={(e) => setSteepList(e.target.value)}
              placeholder="15, 20, 30, 45, 60, 85, 110"
              className="w-full rounded-xl bg-subtle px-3.5 py-2 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
              Вкусовой профиль и заметки
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Медовые ноты, печёное яблоко, мягкое послевкусие…"
              className="w-full rounded-xl bg-subtle px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl bg-subtle px-4 py-2 text-xs text-secondary"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-fg"
            >
              {editingId ? 'Сохранить' : 'Добавить чай'}
            </button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
