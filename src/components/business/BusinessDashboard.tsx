'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FlaskConical,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type {
  BusinessCurrency,
  BusinessUnitRow,
  ExperimentRow,
  LeadRow,
  LeadStage,
} from '@/lib/schema';
import { cn, formatDateDMY, todayISO } from '@/lib/utils';

const OFFER_TEMPLATES = [
  {
    id: 'cz_local',
    title: '🇨🇿 Чешский локальный бизнес',
    subject: 'Rychlý nápad pro web {{company}}',
    body: `Dobrý den,

díval jsem se na web {{company}} a všiml jsem si dvou drobností, které dnes zbytečně brzdí poptávky z mobilu (rychlost načítání a struktura hlavního CTA).

Pomáhám českým firmám s moderními weby, e-shopy a AI automatizací (ivanmedvedev.cz). Můžu Vám zítra poslat 2minutové video s konkrétním návrhem, co upravit — úplně nezávazně?

S pozdravem,
Ivan Medvedev
ivanmedvedev.cz`,
  },
  {
    id: 'en_whitelabel',
    title: '🇪🇺 Английский White-label (Агентствам)',
    subject: 'Reliable Next.js & AI dev partner for {{company}}',
    body: `Hi {{client_name}},

Really liked the recent projects by {{company}}. I'm a Prague-based senior frontend / Next.js & AI automation engineer (ivanmedvedev.cz) partnering white-label with EU design studios when dev capacity gets tight.

If you ever need a fast, clean turnaround on React/Next.js builds or AI workflows, happy to share 2–3 relevant case studies or jump on a 10-min intro call.

Best,
Ivan Medvedev
ivanmedvedev.cz`,
  },
  {
    id: 'followup_4d',
    title: '🔔 Follow-up через 4 дня',
    subject: 'Re: {{subject}}',
    body: `Dobrý den {{client_name}},

jen se krátce připomínám k mé zprávě z minulého týdne — zapadlo to v poště?
Pokud to teď není aktuální, úplně v pohodě, stačí napsat „ne teď“ a nebudu dál rušit.

S pozdravem,
Ivan Medvedev`,
  },
] as const;

const STAGE_META: Record<LeadStage, { label: string; color: string; bg: string }> = {
  waiting_reply: { label: 'В ожидании', color: 'text-sky-400', bg: 'bg-sky-500/15' },
  followup_due: { label: 'Пора Follow-up', color: 'text-amber-400', bg: 'bg-amber-500/15' },
  replied: { label: 'Ответил', color: 'text-emerald-400', bg: 'bg-emerald-500/15' },
  call_scheduled: { label: 'Созвон', color: 'text-violet-400', bg: 'bg-violet-500/15' },
  proposal_sent: { label: 'Оффер', color: 'text-indigo-400', bg: 'bg-indigo-500/15' },
  won: { label: 'Сделка', color: 'text-emerald-300', bg: 'bg-emerald-500/25' },
  no_reply_closed: { label: 'Без ответа', color: 'text-muted', bg: 'bg-subtle' },
};

function formatMoney(amount: number, currency = 'CZK'): string {
  return `${Math.round(amount).toLocaleString('ru-RU')} ${currency}`;
}

function getExperimentVerdict(exp: ExperimentRow): {
  label: string;
  shortLabel: string;
  tone: 'neutral' | 'green' | 'amber' | 'red';
} {
  const vol = Number(exp.current_volume) || 0;
  const target = Math.max(1, Number(exp.target_volume) || 40);
  const replies = Number(exp.replies_count) || 0;
  const deals = Number(exp.deals_count) || 0;
  const replyRate = vol > 0 ? (replies / vol) * 100 : 0;

  if (exp.status === 'killed') {
    return { label: '🔴 Остановить тест', shortLabel: '🔴 Стоп', tone: 'red' };
  }
  if (exp.status === 'scaling' || deals > 0 || (vol >= 10 && replyRate >= 8)) {
    return { label: '🟢 Масштабировать', shortLabel: '🟢 Масштаб', tone: 'green' };
  }
  if (vol >= target && deals === 0 && replyRate < 2) {
    return { label: '🔴 Остановить тест', shortLabel: '🔴 Стоп', tone: 'red' };
  }
  if (exp.status === 'adjust' || (vol >= 15 && replyRate < 4)) {
    return { label: '🟡 Сменить оффер (<4%)', shortLabel: '🟡 Оффер', tone: 'amber' };
  }
  return { label: '⏳ Сбор данных', shortLabel: '⏳ Сбор', tone: 'neutral' };
}

function getLeadTimerInfo(
  lead: LeadRow,
  waitDays: number
): { text: string; tone: 'sky' | 'amber' | 'emerald' | 'muted' } {
  const stage = (lead.stage || 'waiting_reply') as LeadStage;
  if (stage === 'won') {
    return { text: '✅ Сделка', tone: 'emerald' };
  }
  if (stage === 'no_reply_closed') {
    return { text: 'Закрыто', tone: 'muted' };
  }
  if (stage === 'replied' || stage === 'call_scheduled' || stage === 'proposal_sent') {
    const dt = lead.reply_received_at ? formatDateDMY(lead.reply_received_at.slice(0, 10)) : '';
    return { text: `🟢 Ответил${dt ? ` ${dt}` : ''}`, tone: 'emerald' };
  }
  if (!lead.last_sent_at) {
    return { text: 'Новый лид', tone: 'muted' };
  }
  const elapsedDays = (Date.now() - Date.parse(lead.last_sent_at)) / 86400000;
  if (stage === 'followup_due' || elapsedDays >= waitDays) {
    const fullDays = Math.max(waitDays, Math.floor(elapsedDays));
    return { text: `🔔 ${fullDays} дн. — пора напомнить`, tone: 'amber' };
  }
  const left = Math.max(1, Math.ceil(waitDays - elapsedDays));
  return { text: `⏳ Осталось ${left} дн.`, tone: 'sky' };
}

export function BusinessDashboard() {
  const searchParams = useSearchParams();
  const { notify } = useSync();

  const businessUnits = useTable('business_units');
  const experiments = useTable('experiments');
  const leads = useTable('leads');
  const tasksTable = useTable('tasks');

  const [selectedBizId, setSelectedBizId] = useState<string>('biz_ivanmedvedev');
  const [selectedExpFilter, setSelectedExpFilter] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'today' | 'tests' | 'leads'>('today');
  const [periodMode, setPeriodMode] = useState<'all' | 7 | 14 | 30 | 'custom'>('all');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState<string>(() => todayISO());
  const [strategyOpen, setStrategyOpen] = useState(false);
  const [strategyDraft, setStrategyDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [leadFilter, setLeadFilter] = useState<
    'all' | 'new' | 'waiting' | 'followup_due' | 'active' | 'won'
  >('all');

  // Gmail integration state
  const [gmailStatus, setGmailStatus] = useState<{
    connected: boolean;
    configured: boolean;
    email: string | null;
    lastSyncedAt: string | null;
  }>({ connected: false, configured: false, email: null, lastSyncedAt: null });
  const [syncingGmail, setSyncingGmail] = useState(false);

  // Modals
  const [newBizOpen, setNewBizOpen] = useState(false);
  const [bizName, setBizName] = useState('');
  const [bizDesc, setBizDesc] = useState('');
  const [bizCurrency, setBizCurrency] = useState<BusinessCurrency>('CZK');
  const [bizTargetRev, setBizTargetRev] = useState('20000');
  const [bizAvgDeal, setBizAvgDeal] = useState('10000');
  const [bizDailyTarget, setBizDailyTarget] = useState('8');

  const [newExpOpen, setNewExpOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expHypothesis, setExpHypothesis] = useState('');
  const [expChannel, setExpChannel] = useState('Email');
  const [expFunnel, setExpFunnel] = useState<'outreach' | 'content'>('outreach');
  const [expWaitDays, setExpWaitDays] = useState('4');
  const [expTargetVol, setExpTargetVol] = useState('40');

  // Compose modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeLeadId, setComposeLeadId] = useState<string | null>(null);
  const [composeIsFollowup, setComposeIsFollowup] = useState(false);
  const [composeExpId, setComposeExpId] = useState<string>('');
  const [composeClient, setComposeClient] = useState('');
  const [composeCompany, setComposeCompany] = useState('');
  const [composeEmail, setComposeEmail] = useState('');
  const [composeChannel, setComposeChannel] = useState('Email');
  const [composeOffer, setComposeOffer] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeEstValue, setComposeEstValue] = useState('10000');
  const [composeThreadId, setComposeThreadId] = useState<string | null>(null);
  const [composeSendGmail, setComposeSendGmail] = useState(true);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [findingInGmail, setFindingInGmail] = useState(false);

  // Lead Side Drawer & Experiment Detail Modal
  const [detailLead, setDetailLead] = useState<LeadRow | null>(null);
  const [activeExpId, setActiveExpId] = useState<string | null>(null);
  const [expEditTitle, setExpEditTitle] = useState('');
  const [expEditChannel, setExpEditChannel] = useState('');
  const [expEditHyp, setExpEditHyp] = useState('');
  const [expEditOffer, setExpEditOffer] = useState('');

  const activeExperiment = useMemo(
    () => (activeExpId ? experiments.rows.find((e) => e.id === activeExpId) ?? null : null),
    [activeExpId, experiments.rows]
  );

  const openExperimentModal = (exp: ExperimentRow) => {
    haptic(8);
    setActiveExpId(exp.id);
    setExpEditTitle(exp.title || '');
    setExpEditChannel(exp.channel || '');
    setExpEditHyp(exp.hypothesis_text || '');
    setExpEditOffer(exp.offer_template || '');
  };

  const patchActiveExperiment = async (patch: Partial<ExperimentRow>) => {
    if (!activeExperiment) return;
    haptic(8);
    await experiments.upsert({ ...activeExperiment, ...patch });
  };

  const loadGmailStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/gmail/status', { cache: 'no-store' });
      const json = (await res.json()) as {
        ok?: boolean;
        connected?: boolean;
        configured?: boolean;
        email?: string | null;
        lastSyncedAt?: string | null;
      };
      if (json.ok) {
        setGmailStatus({
          connected: Boolean(json.connected),
          configured: Boolean(json.configured),
          email: json.email || null,
          lastSyncedAt: json.lastSyncedAt || null,
        });
      }
    } catch {
      // Ignore offline
    }
  }, []);

  useEffect(() => {
    void loadGmailStatus();
  }, [loadGmailStatus]);

  useEffect(() => {
    const gmailOk = searchParams?.get('gmail');
    const gmailErr = searchParams?.get('gmail_error');
    if (gmailOk === 'connected') {
      notify('Gmail успешно подключён! Авто-трекинг писем и ответов активен.', 'success');
      void loadGmailStatus();
    } else if (gmailErr) {
      notify(
        gmailErr === 'missing_config'
          ? 'Добавьте GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET в Cloudflare Worker для OAuth Gmail.'
          : `Ошибка подключения Gmail: ${gmailErr}`,
        'error'
      );
    }
  }, [loadGmailStatus, notify, searchParams]);

  useEffect(() => {
    if (selectedBizId === 'all') return;
    if (businessUnits.rows.length > 0 && !businessUnits.rows.some((b) => b.id === selectedBizId)) {
      setSelectedBizId(businessUnits.rows[0].id);
    }
  }, [businessUnits.rows, selectedBizId]);

  const activeBusiness: BusinessUnitRow | null = useMemo(() => {
    if (selectedBizId === 'all') return null;
    return businessUnits.rows.find((b) => b.id === selectedBizId) ?? businessUnits.rows[0] ?? null;
  }, [businessUnits.rows, selectedBizId]);

  useEffect(() => {
    setStrategyDraft(activeBusiness?.strategy_notes || '');
  }, [activeBusiness?.id, activeBusiness?.strategy_notes]);

  const filteredExperiments = useMemo(() => {
    if (selectedBizId === 'all') return experiments.rows;
    return experiments.rows.filter((e) => e.business_id === (activeBusiness?.id || selectedBizId));
  }, [activeBusiness?.id, experiments.rows, selectedBizId]);

  const filteredLeads = useMemo(() => {
    const byBiz =
      selectedBizId === 'all'
        ? leads.rows
        : leads.rows.filter((l) => l.business_id === (activeBusiness?.id || selectedBizId));
    if (periodMode === 'all') return byBiz;

    let fromIso: string;
    let toIso: string;
    if (periodMode === 'custom') {
      fromIso = customFrom || '2000-01-01';
      toIso = customTo || '2999-12-31';
      if (fromIso > toIso) {
        const tmp = fromIso;
        fromIso = toIso;
        toIso = tmp;
      }
    } else {
      toIso = todayISO();
      const d = new Date();
      d.setDate(d.getDate() - (periodMode - 1));
      fromIso = d.toISOString().slice(0, 10);
    }

    return byBiz.filter((l) => {
      const dt = (l.last_sent_at || l.reply_received_at || '').slice(0, 10);
      if (!dt) return true;
      return dt >= fromIso && dt <= toIso;
    });
  }, [activeBusiness?.id, customFrom, customTo, leads.rows, periodMode, selectedBizId]);

  const expById = useMemo(() => {
    const m = new Map<string, ExperimentRow>();
    for (const e of experiments.rows) m.set(e.id, e);
    return m;
  }, [experiments.rows]);

  // Sprint tasks linked to the active business goal
  const sprintTasks = useMemo(() => {
    const goalId = activeBusiness?.goal_id;
    return tasksTable.rows
      .filter((t) => {
        if (t.status === 'done' || t.status === 'completed') return false;
        if (goalId && t.goal_id === goalId) return true;
        const proj = (t.project || '').toLowerCase();
        return proj.includes('бизнес') || proj.includes('ivanmedvedev') || proj.includes('клиент');
      })
      .slice(0, 5);
  }, [activeBusiness?.goal_id, tasksTable.rows]);

  const metrics = useMemo(() => {
    const currency = activeBusiness?.currency || 'CZK';
    const targetRev =
      selectedBizId === 'all'
        ? businessUnits.rows.reduce((s, b) => s + (Number(b.target_revenue) || 0), 0)
        : Number(activeBusiness?.target_revenue) || 20000;
    const avgDeal =
      selectedBizId === 'all'
        ? Math.max(
            1,
            Math.round(
              businessUnits.rows.reduce((s, b) => s + (Number(b.avg_deal_value) || 0), 0) /
                Math.max(1, businessUnits.rows.length)
            )
          )
        : Math.max(1, Number(activeBusiness?.avg_deal_value) || 10000);
    const dailyTarget =
      selectedBizId === 'all'
        ? businessUnits.rows.reduce((s, b) => s + (Number(b.daily_touch_target) || 8), 0)
        : Number(activeBusiness?.daily_touch_target) || 8;

    const neededDeals = Math.max(1, Math.ceil(targetRev / avgDeal));
    const earned = filteredLeads
      .filter((l) => l.stage === 'won')
      .reduce((s, l) => s + (Number(l.est_value) || 0), 0);
    const inPipeline = filteredLeads
      .filter(
        (l) => l.stage === 'replied' || l.stage === 'call_scheduled' || l.stage === 'proposal_sent'
      )
      .reduce((s, l) => s + (Number(l.est_value) || 0), 0);

    const today = todayISO();
    const todayTouches = filteredLeads.filter(
      (l) => l.last_sent_at && l.last_sent_at.slice(0, 10) === today
    ).length;

    let waitingCount = 0;
    let followupDueCount = 0;
    const nowMs = Date.now();
    for (const l of filteredLeads) {
      const waitDays = (l.experiment_id ? Number(expById.get(l.experiment_id)?.wait_days) : 0) || 4;
      const elapsedDays = l.last_sent_at ? (nowMs - Date.parse(l.last_sent_at)) / 86400000 : 0;
      if (l.stage === 'followup_due' || (l.stage === 'waiting_reply' && elapsedDays >= waitDays)) {
        followupDueCount += 1;
      } else if (l.stage === 'waiting_reply') {
        waitingCount += 1;
      }
    }

    const progressPct = targetRev > 0 ? Math.min(100, Math.round((earned / targetRev) * 100)) : 0;

    return {
      currency,
      targetRev,
      avgDeal,
      dailyTarget,
      neededDeals,
      earned,
      inPipeline,
      todayTouches,
      waitingCount,
      followupDueCount,
      progressPct,
    };
  }, [activeBusiness, businessUnits.rows, expById, filteredLeads, selectedBizId]);

  const followupQueue = useMemo(() => {
    const nowMs = Date.now();
    return filteredLeads.filter((l) => {
      if (l.stage === 'followup_due') return true;
      if (l.stage !== 'waiting_reply' || !l.last_sent_at) return false;
      const waitDays = (l.experiment_id ? Number(expById.get(l.experiment_id)?.wait_days) : 0) || 4;
      return nowMs - Date.parse(l.last_sent_at) >= waitDays * 86400000;
    });
  }, [expById, filteredLeads]);

  const visibleLeads = useMemo(() => {
    const today = todayISO();
    return filteredLeads.filter((l) => {
      if (selectedExpFilter && l.experiment_id !== selectedExpFilter) return false;
      if (leadFilter === 'new') {
        return !l.last_sent_at || l.last_sent_at.slice(0, 10) === today;
      }
      if (leadFilter === 'followup_due') return followupQueue.some((f) => f.id === l.id);
      if (leadFilter === 'waiting') return l.stage === 'waiting_reply';
      if (leadFilter === 'active') {
        return l.stage === 'replied' || l.stage === 'call_scheduled' || l.stage === 'proposal_sent';
      }
      if (leadFilter === 'won') return l.stage === 'won';
      return true;
    });
  }, [filteredLeads, followupQueue, leadFilter, selectedExpFilter]);

  const handleSyncGmail = async () => {
    haptic(10);
    setSyncingGmail(true);
    try {
      const res = await fetch('/api/business/gmail-sync', { method: 'POST' });
      const json = (await res.json()) as {
        ok?: boolean;
        repliesFound?: number;
        followupsDue?: number;
        checkedThreads?: number;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify(json.error || 'Не удалось проверить Gmail', 'error');
        return;
      }
      await Promise.all([leads.refresh(), experiments.refresh()]);
      notify(
        `Проверено тредов: ${json.checkedThreads ?? 0} · ответов: ${json.repliesFound ?? 0} · ждут Follow-up: ${json.followupsDue ?? 0}`,
        'success'
      );
    } catch {
      notify('Ошибка сети при проверке Gmail', 'error');
    } finally {
      setSyncingGmail(false);
    }
  };

  const openNewTouchModal = (presetTemplate?: (typeof OFFER_TEMPLATES)[number]) => {
    haptic(10);
    setComposeLeadId(null);
    setComposeIsFollowup(false);
    setComposeExpId(selectedExpFilter || filteredExperiments[0]?.id || '');
    setComposeClient('');
    setComposeCompany('');
    setComposeEmail('');
    setComposeChannel('Email');
    setComposeOffer('');
    setComposeSubject(presetTemplate?.subject || '');
    setComposeBody(presetTemplate?.body || '');
    setComposeEstValue(String(activeBusiness?.avg_deal_value || 10000));
    setComposeThreadId(null);
    setComposeSendGmail(gmailStatus.connected);
    setComposeOpen(true);
  };

  const openFollowupModal = (lead: LeadRow) => {
    haptic(10);
    const tpl = OFFER_TEMPLATES[2];
    const subj = lead.sent_subject
      ? lead.sent_subject.toLowerCase().startsWith('re:')
        ? lead.sent_subject
        : `Re: ${lead.sent_subject}`
      : `Re: ${lead.offer_summary || lead.company || 'Spolupráce'}`;
    const body = tpl.body.replace('{{client_name}}', lead.client_name || '').trim();

    setComposeLeadId(lead.id);
    setComposeIsFollowup(true);
    setComposeExpId(lead.experiment_id || '');
    setComposeClient(lead.client_name || '');
    setComposeCompany(lead.company || '');
    setComposeEmail(lead.contact_email || '');
    setComposeChannel(lead.contact_channel || 'Email');
    setComposeOffer(lead.offer_summary || '');
    setComposeSubject(subj);
    setComposeBody(body);
    setComposeEstValue(String(lead.est_value || activeBusiness?.avg_deal_value || 10000));
    setComposeThreadId(lead.gmail_thread_id || null);
    setComposeSendGmail(gmailStatus.connected && Boolean(lead.contact_email));
    setComposeOpen(true);
  };

  const handleFindInGmail = async () => {
    if (!composeEmail.trim()) {
      notify('Сначала введите Email получателя', 'error');
      return;
    }
    haptic(8);
    setFindingInGmail(true);
    try {
      const res = await fetch('/api/business/gmail-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'find_sent',
          contact_email: composeEmail.trim(),
          leadId: composeLeadId || undefined,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        threadId?: string;
        subject?: string;
        snippet?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify(json.error || 'Письмо в Gmail не найдено', 'error');
        return;
      }
      setComposeThreadId(json.threadId || null);
      if (json.subject && !composeSubject) setComposeSubject(json.subject);
      if (json.snippet && !composeBody) setComposeBody(json.snippet);
      setComposeSendGmail(false);
      notify('Тред Gmail найден и привязан!', 'success');
    } catch {
      notify('Ошибка поиска в Gmail', 'error');
    } finally {
      setFindingInGmail(false);
    }
  };

  const handleSubmitCompose = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBizId = activeBusiness?.id || businessUnits.rows[0]?.id || 'biz_ivanmedvedev';
    haptic(12);
    setSendingEmail(true);
    try {
      const res = await fetch('/api/business/leads/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: composeLeadId,
          business_id: targetBizId,
          experiment_id: composeExpId || null,
          client_name: composeClient.trim() || null,
          company: composeCompany.trim() || null,
          contact_email: composeEmail.trim() || null,
          contact_channel: composeChannel,
          offer_summary: composeOffer.trim() || composeSubject.trim() || null,
          sent_subject: composeSubject.trim() || null,
          sent_body: composeBody.trim() || null,
          est_value: Number(composeEstValue) || 0,
          currency: activeBusiness?.currency || 'CZK',
          sendViaGmail: composeSendGmail && Boolean(composeEmail.trim()),
          isFollowup: composeIsFollowup,
          gmail_thread_id: composeThreadId,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; sentViaGmail?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        notify(json.error || 'Не удалось сохранить/отправить письмо', 'error');
        return;
      }
      await Promise.all([leads.refresh(), experiments.refresh()]);
      setComposeOpen(false);
      notify(
        json.sentViaGmail
          ? composeIsFollowup
            ? 'Follow-up отправлен через Gmail · таймер 4 дн. перезапущен'
            : 'Письмо отправлено через Gmail · запущен 4-дневный таймер'
          : 'Касание сохранено · запущен 4-дневный таймер ожидания',
        'success'
      );
    } catch {
      notify('Ошибка сети при отправке', 'error');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleStageChange = async (lead: LeadRow, nextStage: LeadStage) => {
    haptic(8);
    const prevStage = lead.stage;
    await leads.upsert({
      ...lead,
      stage: nextStage,
      reply_received_at:
        nextStage === 'replied' && !lead.reply_received_at
          ? new Date().toISOString()
          : lead.reply_received_at,
    });

    if (lead.experiment_id && expById.has(lead.experiment_id)) {
      const exp = expById.get(lead.experiment_id)!;
      const patch: Partial<ExperimentRow> = {};
      if (nextStage === 'replied' && prevStage !== 'replied') {
        patch.replies_count = (Number(exp.replies_count) || 0) + 1;
      }
      if (nextStage === 'call_scheduled' && prevStage !== 'call_scheduled') {
        patch.calls_count = (Number(exp.calls_count) || 0) + 1;
      }
      if (nextStage === 'won' && prevStage !== 'won') {
        patch.deals_count = (Number(exp.deals_count) || 0) + 1;
        patch.revenue_amount = (Number(exp.revenue_amount) || 0) + (Number(lead.est_value) || 0);
      }
      if (Object.keys(patch).length > 0) {
        await experiments.upsert({ ...exp, ...patch });
      }
    }
  };

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bizName.trim()) return;
    haptic(12);
    const id = `biz_${crypto.randomUUID().slice(0, 8)}`;
    await businessUnits.upsert({
      id,
      name: bizName.trim(),
      description: bizDesc.trim() || null,
      currency: bizCurrency,
      target_revenue: Number(bizTargetRev) || 0,
      avg_deal_value: Number(bizAvgDeal) || 0,
      daily_touch_target: Number(bizDailyTarget) || 8,
      status: 'active',
      created_at: new Date().toISOString(),
    });
    setSelectedBizId(id);
    setNewBizOpen(false);
    setBizName('');
    setBizDesc('');
    notify('Бизнес-проект создан', 'success');
  };

  const handleCreateExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expTitle.trim()) return;
    haptic(12);
    const targetBizId = activeBusiness?.id || businessUnits.rows[0]?.id || 'biz_ivanmedvedev';
    await experiments.upsert({
      id: `exp_${crypto.randomUUID().slice(0, 10)}`,
      business_id: targetBizId,
      title: expTitle.trim(),
      hypothesis_text: expHypothesis.trim() || null,
      channel: expChannel,
      funnel_type: expFunnel,
      wait_days: Number(expWaitDays) || 4,
      target_volume: Number(expTargetVol) || 40,
      current_volume: 0,
      replies_count: 0,
      calls_count: 0,
      deals_count: 0,
      revenue_amount: 0,
      status: 'active',
      start_date: todayISO(),
    });
    setNewExpOpen(false);
    setExpTitle('');
    setExpHypothesis('');
    notify('Эксперимент добавлен', 'success');
  };

  const handleSaveStrategy = async () => {
    if (!activeBusiness) return;
    haptic(10);
    await businessUnits.upsert({
      ...activeBusiness,
      strategy_notes: strategyDraft.trim() || null,
    });
    notify('Стратегия сохранена', 'success');
  };

  const copyTemplate = (id: string, text: string) => {
    haptic(8);
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    notify('Шаблон скопирован', 'success');
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
  };

  const todayActionCount = followupQueue.length + sprintTasks.length;

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 overflow-x-hidden">
      {/* ==================== TIER 1: HEADER + PROJECT SWITCHER + 4 KPI ROW ==================== */}
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              <Briefcase className="h-6 w-6 shrink-0 text-accent sm:h-7 sm:w-7" />
              <span>Бизнес</span>
            </h1>

            {/* Desktop inline business switcher */}
            <div className="hidden items-center gap-1.5 pl-2 lg:flex">
              {businessUnits.rows.map((biz) => (
                <button
                  key={biz.id}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setSelectedBizId(biz.id);
                    setSelectedExpFilter(null);
                  }}
                  className={cn(
                    'rounded-pill px-3 py-1 text-xs font-medium transition-colors',
                    selectedBizId === biz.id
                      ? 'bg-ink text-canvas shadow-gallery'
                      : 'bg-surface text-secondary hover:text-ink'
                  )}
                >
                  {biz.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  haptic(6);
                  setSelectedBizId('all');
                  setSelectedExpFilter(null);
                }}
                className={cn(
                  'rounded-pill px-3 py-1 text-xs font-medium transition-colors',
                  selectedBizId === 'all'
                    ? 'bg-ink text-canvas shadow-gallery'
                    : 'bg-surface text-secondary hover:text-ink'
                )}
              >
                Все проекты
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic(6);
                  setNewBizOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-pill border border-dashed border-hairline px-2.5 py-1 text-xs text-muted hover:border-ink/40 hover:text-ink"
              >
                <Plus className="h-3 w-3" />
                <span>Новый бизнес</span>
              </button>
            </div>
          </div>

          {/* Mobile compact CTAs */}
          <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
            {gmailStatus.connected ? (
              <button
                type="button"
                disabled={syncingGmail}
                onClick={() => void handleSyncGmail()}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-pill bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-400"
              >
                {syncingGmail ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Gmail</span>
              </button>
            ) : (
              <a
                href="/api/gmail/connect"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-pill bg-sky-500/15 px-2.5 text-xs font-semibold text-sky-400"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Gmail</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => openNewTouchModal()}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-pill bg-accent px-3 text-xs font-semibold text-accent-fg shadow-gallery"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Письмо</span>
            </button>
          </div>
        </div>

        {/* Desktop CTAs */}
        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          {gmailStatus.connected ? (
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              type="button"
              disabled={syncingGmail}
              onClick={() => void handleSyncGmail()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-pill bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/25 disabled:opacity-60"
            >
              {syncingGmail ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Проверить Gmail</span>
            </motion.button>
          ) : (
            <a
              href="/api/gmail/connect"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-pill bg-sky-500/15 px-3.5 text-xs font-semibold text-sky-400 transition-colors hover:bg-sky-500/25"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Подключить Gmail</span>
            </a>
          )}

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => openNewTouchModal()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-pill bg-accent px-4 text-xs font-semibold text-accent-fg shadow-gallery"
          >
            <Plus className="h-4 w-4" />
            <span>Новое письмо / касание</span>
          </motion.button>
        </div>

        {/* Mobile/Tablet horizontal business switcher */}
        <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 no-scrollbar lg:hidden">
          {businessUnits.rows.map((biz) => (
            <button
              key={biz.id}
              type="button"
              onClick={() => {
                haptic(6);
                setSelectedBizId(biz.id);
                setSelectedExpFilter(null);
              }}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-pill px-3 py-1.5 text-xs font-medium transition-colors',
                selectedBizId === biz.id
                  ? 'bg-ink text-canvas shadow-gallery'
                  : 'bg-surface text-secondary'
              )}
            >
              {biz.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              haptic(6);
              setSelectedBizId('all');
              setSelectedExpFilter(null);
            }}
            className={cn(
              'shrink-0 whitespace-nowrap rounded-pill px-3 py-1.5 text-xs font-medium transition-colors',
              selectedBizId === 'all' ? 'bg-ink text-canvas shadow-gallery' : 'bg-surface text-secondary'
            )}
          >
            Все проекты
          </button>
          <button
            type="button"
            onClick={() => setNewBizOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-pill border border-dashed border-hairline px-3 py-1.5 text-xs text-muted"
          >
            <Plus className="h-3 w-3" />
            <span>Новый бизнес</span>
          </button>
        </div>
      </header>

      {/* Tier 1 KPI Strip: 4 metrics in 1 horizontal row + Strategy toggle */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
          <div className="rounded-2xl border border-hairline bg-surface p-3.5 shadow-gallery">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span className="inline-flex items-center gap-1">
                <Target className="h-3 w-3 text-accent" />
                Цель выручки
              </span>
              <span className="text-[10px] text-secondary">{metrics.neededDeals} сд.</span>
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums sm:text-xl">
              {formatMoney(metrics.targetRev, metrics.currency)}
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-muted">
              Чек {formatMoney(metrics.avgDeal, metrics.currency)}
            </p>
          </div>

          <div className="rounded-2xl border border-hairline bg-surface p-3.5 shadow-gallery">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-muted">
              <span>Заработано</span>
              <span className="text-emerald-400">{metrics.progressPct}%</span>
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-emerald-400 tabular-nums sm:text-xl">
              {formatMoney(metrics.earned, metrics.currency)}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all"
                style={{ width: `${metrics.progressPct}%` }}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-hairline bg-surface p-3.5 shadow-gallery">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
              В переговорах (Pipeline)
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-sky-400 tabular-nums sm:text-xl">
              {formatMoney(metrics.inPipeline, metrics.currency)}
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-muted">Ответили · Созвон · Оффер</p>
          </div>

          <div className="rounded-2xl border border-hairline bg-surface p-3.5 shadow-gallery">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span>Дневной темп</span>
              <button
                type="button"
                onClick={() => {
                  haptic(6);
                  setStrategyOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-subtle px-1.5 py-0.5 font-sans text-[10px] font-medium normal-case text-ink hover:bg-ink hover:text-canvas"
              >
                <BookOpen className="h-3 w-3" />
                <span>Шаблоны</span>
                {strategyOpen ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums sm:text-xl">
              {metrics.todayTouches} / {metrics.dailyTarget}
              <span className="ml-1 text-xs font-normal text-muted">касаний</span>
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-muted tabular-nums">
              Ждём (&lt;4д): <strong className="text-sky-400">{metrics.waitingCount}</strong> ·
              Follow-up: <strong className="text-amber-400">{metrics.followupDueCount}</strong>
            </p>
          </div>
        </div>

        {/* Collapsible Strategy & Templates Panel */}
        {strategyOpen && (
          <Card className="space-y-4">
            {activeBusiness && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                    Стратегия: ЦА, правило 4 дней и критерии остановки
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSaveStrategy()}
                    className="rounded-lg bg-ink px-2.5 py-1 text-[11px] font-medium text-canvas"
                  >
                    Сохранить
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={strategyDraft}
                  onChange={(e) => setStrategyDraft(e.target.value)}
                  className="w-full rounded-xl border border-hairline bg-canvas p-3 text-xs leading-relaxed text-ink focus:outline-none"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {OFFER_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-col justify-between rounded-2xl border border-hairline bg-canvas p-3.5"
                >
                  <div>
                    <div className="text-xs font-semibold text-ink">{tpl.title}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-muted">
                      Тема: {tpl.subject}
                    </div>
                    <p className="mt-2 line-clamp-4 whitespace-pre-line text-[11px] leading-relaxed text-secondary">
                      {tpl.body}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyTemplate(tpl.id, `${tpl.subject}\n\n${tpl.body}`)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-subtle"
                    >
                      {copiedId === tpl.id ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedId === tpl.id ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewTouchModal(tpl)}
                      className="inline-flex items-center gap-1 rounded-xl bg-accent/15 px-2.5 py-1.5 text-[11px] font-medium text-accent hover:bg-accent/25"
                    >
                      <Send className="h-3 w-3" />
                      <span>Написать</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* ==================== MOBILE SEGMENTED TABS (< md) ==================== */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1 shadow-gallery md:hidden">
        {(
          [
            { id: 'today', label: `⚡ Сегодня (${todayActionCount})` },
            { id: 'tests', label: `🧪 Тесты (${filteredExperiments.length})` },
            { id: 'leads', label: `👥 Лиды (${filteredLeads.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              haptic(8);
              setMobileTab(tab.id);
            }}
            className={cn(
              'min-h-[40px] rounded-xl px-2 text-xs font-semibold transition-colors',
              mobileTab === tab.id ? 'bg-accent text-accent-fg shadow-gallery' : 'text-secondary'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ==================== TIER 2: EXPERIMENTS IN 1 HORIZONTAL 4-COL ROW ==================== */}
      <section className={cn(mobileTab !== 'tests' && 'hidden md:block')}>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
            Активные эксперименты · Светофор гипотез
          </span>
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setNewExpOpen(true);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-surface px-3 py-1 text-xs font-medium text-ink shadow-gallery hover:bg-subtle"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Эксперимент</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
          {filteredExperiments.map((exp) => {
            const verdict = getExperimentVerdict(exp);
            const vol = Number(exp.current_volume) || 0;
            const target = Math.max(1, Number(exp.target_volume) || 40);
            const replies = Number(exp.replies_count) || 0;
            const replyPct = vol > 0 ? Math.round((replies / vol) * 100) : 0;
            const waitingInExp = filteredLeads.filter(
              (l) => l.experiment_id === exp.id && l.stage === 'waiting_reply'
            ).length;

            return (
              <button
                key={exp.id}
                type="button"
                onClick={() => openExperimentModal(exp)}
                className="flex flex-col justify-between rounded-2xl border border-hairline bg-surface p-3.5 text-left shadow-gallery transition-all hover:border-accent/50"
              >
                <div className="w-full">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <FlaskConical className="h-3.5 w-3.5 shrink-0 text-accent" />
                        <h3 className="truncate text-sm font-semibold text-ink">{exp.title}</h3>
                      </div>
                      <span className="font-mono text-[10px] text-muted">
                        {exp.channel || 'Канал'} · {exp.wait_days || 4}д
                      </span>
                    </div>

                    <span
                      className={cn(
                        'shrink-0 rounded-lg px-2 py-0.5 font-mono text-[10px] font-semibold',
                        verdict.tone === 'green'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : verdict.tone === 'amber'
                            ? 'bg-amber-500/20 text-amber-300'
                            : verdict.tone === 'red'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-canvas text-secondary'
                      )}
                    >
                      {verdict.shortLabel}
                    </span>
                  </div>

                  {/* Compact 5-step Funnel Strip */}
                  <div className="mt-3 grid grid-cols-5 gap-1 rounded-xl bg-canvas p-1.5 text-center font-mono tabular-nums">
                    <div>
                      <div className="text-[8.5px] uppercase text-muted">Отпр</div>
                      <div className="text-[11px] font-semibold text-ink">
                        {vol}/{target}
                      </div>
                    </div>
                    <div>
                      <div className="text-[8.5px] uppercase text-muted">Ждём</div>
                      <div className="text-[11px] font-semibold text-sky-400">{waitingInExp}</div>
                    </div>
                    <div>
                      <div className="text-[8.5px] uppercase text-muted">Отв</div>
                      <div className="text-[11px] font-semibold text-emerald-400">
                        {replies}
                        <span className="text-[9px] font-normal">({replyPct}%)</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[8.5px] uppercase text-muted">Созв</div>
                      <div className="text-[11px] font-semibold text-violet-400">
                        {exp.calls_count ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-[8.5px] uppercase text-muted">Сдел</div>
                      <div className="text-[11px] font-semibold text-amber-400">
                        {exp.deals_count ?? 0}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex w-full items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[10px] text-muted">
                    Выручка: {formatMoney(Number(exp.revenue_amount) || 0, metrics.currency)}
                  </span>
                  <span className="font-mono text-[10px] font-medium text-accent">
                    Открыть →
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ==================== TIER 3: WORKING AREA (4-COL ACTION QUEUE / 8-COL LEADS) ==================== */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        {/* LEFT COLUMN (xl:col-span-4): Today Action Queue + Sprint Tasks */}
        <div className={cn('space-y-4 xl:col-span-4', mobileTab !== 'today' && 'hidden md:block')}>
          <Card>
            <SectionLabel>Требуют действия сегодня ({todayActionCount})</SectionLabel>

            {followupQueue.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-hairline bg-canvas px-4 py-6 text-center">
                <Bell className="h-5 w-5 text-muted/60" />
                <p className="text-xs text-secondary">
                  Просроченных Follow-up (4+ дн.) сейчас нет.
                  {metrics.todayTouches < metrics.dailyTarget
                    ? ` Осталось ${metrics.dailyTarget - metrics.todayTouches} касаний до дневной нормы.`
                    : ' Дневная норма касаний выполнена!'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {followupQueue.map((lead) => (
                  <div
                    key={lead.id}
                    className="space-y-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-ink">
                          {lead.company || lead.client_name || 'Контакт'}
                        </div>
                        <div className="truncate font-mono text-[10px] text-secondary">
                          {lead.contact_email || lead.contact_channel}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300">
                        4+ дн.
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openFollowupModal(lead)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-accent-fg"
                      >
                        <Mail className="h-3 w-3" />
                        <span>Follow-up</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStageChange(lead, 'no_reply_closed')}
                        className="rounded-xl border border-hairline bg-surface px-2.5 py-1.5 text-[11px] text-secondary hover:text-ink"
                      >
                        Закрыть
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Sprint Tasks linked to Business Goal */}
            {sprintTasks.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-hairline pt-3.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                  Задачи спринта по цели
                </div>
                {sprintTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      void tasksTable.upsert({ ...task, status: 'done' });
                      notify('Задача выполнена!', 'success');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl bg-canvas px-3 py-2 text-left text-xs text-ink transition-colors hover:bg-subtle"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-muted hover:text-emerald-400" />
                    <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* RIGHT COLUMN (xl:col-span-8): Leads & Sent Emails Registry */}
        <div className={cn('xl:col-span-8', mobileTab !== 'leads' && 'hidden md:block')}>
          <Card>
            <div className="mb-3 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                  Реестр писем и лидов ({visibleLeads.length})
                </div>

                {/* Compact Experiment Filter Select */}
                <select
                  value={selectedExpFilter || ''}
                  onChange={(e) => setSelectedExpFilter(e.target.value || null)}
                  aria-label="Фильтр по эксперименту"
                  className="max-w-[190px] rounded-xl border border-hairline bg-canvas px-2.5 py-1 text-xs text-ink focus:outline-none"
                >
                  <option value="">Все эксперименты</option>
                  {filteredExperiments.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Period Filter inside Registry (strict max-w-full horizontal scroll) */}
              <div className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar">
                <div className="inline-flex shrink-0 rounded-xl bg-canvas p-0.5 font-mono text-[10.5px] ring-1 ring-hairline">
                  {(
                    [
                      { id: 'all', label: 'Всё' },
                      { id: 7, label: '7д' },
                      { id: 14, label: '14д' },
                      { id: 30, label: '30д' },
                      { id: 'custom', label: '📅 Период' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={String(opt.id)}
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setPeriodMode(opt.id);
                      }}
                      className={cn(
                        'whitespace-nowrap rounded-lg px-2 py-1 transition-colors',
                        periodMode === opt.id ? 'bg-ink text-canvas' : 'text-secondary hover:text-ink'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {periodMode === 'custom' && (
                  <div className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-hairline bg-canvas px-2 py-1 font-mono text-[10.5px]">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="rounded bg-surface px-1 py-0.5 text-[10.5px] text-ink focus:outline-none"
                    />
                    <span className="text-muted">—</span>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="rounded bg-surface px-1 py-0.5 text-[10.5px] text-ink focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Stage Status Filter Ribbon (strict max-w-full horizontal scroll) */}
            <div className="mb-3 flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: `Все (${filteredLeads.length})` },
                  { id: 'new', label: 'Новые' },
                  { id: 'waiting', label: 'В ожидании' },
                  { id: 'followup_due', label: `Follow-up (${followupQueue.length})` },
                  { id: 'active', label: 'Ответили' },
                  { id: 'won', label: 'Сделки' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLeadFilter(tab.id)}
                  className={cn(
                    'shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 font-mono text-[10.5px] font-medium transition-colors',
                    leadFilter === tab.id
                      ? 'bg-accent text-accent-fg'
                      : 'bg-canvas text-secondary hover:text-ink'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {visibleLeads.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-hairline bg-canvas p-8 text-center">
                <p className="text-xs text-muted">
                  Нет лидов по выбранным фильтрам. Нажмите «+ Новое письмо / касание», чтобы
                  добавить контакт.
                </p>
              </div>
            ) : (
              <>
                {/* MOBILE VERTICAL LEAD CARDS (< md, zero horizontal scroll) */}
                <div className="space-y-2.5 md:hidden">
                  {visibleLeads.map((lead) => {
                    const waitDays =
                      (lead.experiment_id ? Number(expById.get(lead.experiment_id)?.wait_days) : 0) ||
                      4;
                    const timer = getLeadTimerInfo(lead, waitDays);
                    const stage = ((lead.stage as LeadStage) || 'waiting_reply') as LeadStage;
                    const stMeta = STAGE_META[stage] || STAGE_META.waiting_reply;

                    return (
                      <div
                        key={lead.id}
                        onClick={() => setDetailLead(lead)}
                        className="cursor-pointer space-y-2 rounded-2xl border border-hairline bg-canvas p-3.5 active:bg-subtle/60"
                      >
                        {/* Row 1: Company + Sum */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 font-semibold text-ink">
                            {lead.company || lead.client_name || 'Без названия'}
                          </div>
                          <span className="shrink-0 font-mono text-xs font-semibold text-ink tabular-nums">
                            {formatMoney(Number(lead.est_value) || 0, lead.currency || metrics.currency)}
                          </span>
                        </div>

                        {/* Row 2: Email + Subject (line-clamp-1) */}
                        <div className="space-y-0.5">
                          {(lead.contact_email || lead.client_name) && (
                            <div className="truncate font-mono text-[11px] text-secondary">
                              {lead.contact_email || lead.client_name}
                            </div>
                          )}
                          <div className="line-clamp-1 text-xs text-muted">
                            {lead.reply_snippet
                              ? `Ответ: ${lead.reply_snippet}`
                              : lead.sent_subject || lead.offer_summary || 'Без темы'}
                          </div>
                        </div>

                        {/* Row 3: Timer Badge + Stage Selector */}
                        <div
                          className="flex items-center justify-between gap-2 pt-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span
                            className={cn(
                              'inline-flex items-center rounded-lg px-2 py-1 font-mono text-[10.5px]',
                              timer.tone === 'amber'
                                ? 'bg-amber-500/15 text-amber-300'
                                : timer.tone === 'emerald'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : timer.tone === 'sky'
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : 'bg-surface text-muted'
                            )}
                          >
                            {timer.text}
                          </span>

                          <select
                            value={stage}
                            onChange={(e) => void handleStageChange(lead, e.target.value as LeadStage)}
                            className={cn(
                              'min-h-[32px] rounded-lg px-2 py-1 font-mono text-[10.5px] font-medium focus:outline-none',
                              stMeta.bg,
                              stMeta.color
                            )}
                          >
                            {Object.entries(STAGE_META).map(([k, v]) => (
                              <option key={k} value={k} className="bg-[#121214] text-white">
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* DESKTOP TABLE (md+) */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[10px] uppercase tracking-wider text-muted">
                        <th className="py-2 pr-3">Компания / Клиент</th>
                        <th className="py-2 pr-3">Канал</th>
                        <th className="py-2 pr-3">Тема и письмо</th>
                        <th className="py-2 pr-3">Таймер</th>
                        <th className="py-2 pr-3">Этап</th>
                        <th className="py-2 text-right">Сумма</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline/60">
                      {visibleLeads.map((lead) => {
                        const waitDays =
                          (lead.experiment_id
                            ? Number(expById.get(lead.experiment_id)?.wait_days)
                            : 0) || 4;
                        const timer = getLeadTimerInfo(lead, waitDays);
                        const stage = ((lead.stage as LeadStage) || 'waiting_reply') as LeadStage;
                        const stMeta = STAGE_META[stage] || STAGE_META.waiting_reply;

                        return (
                          <tr
                            key={lead.id}
                            onClick={() => setDetailLead(lead)}
                            className="cursor-pointer transition-colors hover:bg-canvas/70"
                          >
                            <td className="py-2.5 pr-3 align-top">
                              <div className="font-semibold text-ink">
                                {lead.company || lead.client_name || 'Без названия'}
                              </div>
                              {lead.contact_email && (
                                <div className="font-mono text-[10px] text-muted">
                                  {lead.contact_email}
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 pr-3 align-top">
                              <span className="rounded-md bg-canvas px-2 py-0.5 font-mono text-[10px] text-secondary">
                                {lead.contact_channel || 'Email'}
                              </span>
                            </td>

                            <td className="max-w-[240px] py-2.5 pr-3 align-top">
                              <div className="truncate font-medium text-ink">
                                {lead.sent_subject || lead.offer_summary || 'Открыть детали'}
                              </div>
                              {lead.reply_snippet ? (
                                <div className="mt-0.5 truncate text-[11px] text-emerald-400">
                                  Ответ: {lead.reply_snippet}
                                </div>
                              ) : lead.sent_body ? (
                                <div className="mt-0.5 truncate text-[11px] text-muted">
                                  {lead.sent_body}
                                </div>
                              ) : null}
                            </td>

                            <td className="py-2.5 pr-3 align-top font-mono text-[10.5px]">
                              <span
                                className={cn(
                                  'inline-flex whitespace-nowrap rounded-lg px-2 py-0.5',
                                  timer.tone === 'amber'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : timer.tone === 'emerald'
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : timer.tone === 'sky'
                                        ? 'bg-sky-500/15 text-sky-300'
                                        : 'bg-canvas text-muted'
                                )}
                              >
                                {timer.text}
                              </span>
                            </td>

                            <td
                              className="py-2.5 pr-3 align-top"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <select
                                value={stage}
                                onChange={(e) =>
                                  void handleStageChange(lead, e.target.value as LeadStage)
                                }
                                className={cn(
                                  'rounded-lg px-2 py-1 font-mono text-[10.5px] font-medium focus:outline-none',
                                  stMeta.bg,
                                  stMeta.color
                                )}
                              >
                                {Object.entries(STAGE_META).map(([k, v]) => (
                                  <option key={k} value={k} className="bg-[#121214] text-white">
                                    {v.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="py-2.5 text-right align-top font-mono font-semibold text-ink tabular-nums">
                              {formatMoney(
                                Number(lead.est_value) || 0,
                                lead.currency || metrics.currency
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>

      {/* ==================== RIGHT SIDE DRAWER FOR LEAD DETAILS ==================== */}
      <AnimatePresence>
        {detailLead && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDetailLead(null)}
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-white/10 bg-[#121214] text-white shadow-2xl"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0E0E10] px-5 py-4">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold">
                    {detailLead.company || detailLead.client_name || 'Детали лида'}
                  </h2>
                  <p className="truncate font-mono text-[11px] text-white/60">
                    {detailLead.client_name ? `${detailLead.client_name} · ` : ''}
                    {detailLead.contact_email || detailLead.contact_channel || 'Контакт'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailLead(null)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-white/10 bg-[#0B0B0D] p-3">
                    <div className="font-mono text-[10px] uppercase text-white/45">Оценка сделки</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-white">
                      {formatMoney(
                        Number(detailLead.est_value) || 0,
                        detailLead.currency || metrics.currency
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#0B0B0D] p-3">
                    <div className="font-mono text-[10px] uppercase text-white/45">Канал / Тест</div>
                    <div className="mt-1 truncate text-xs font-medium text-white">
                      {detailLead.contact_channel || 'Email'}
                      {detailLead.experiment_id && expById.get(detailLead.experiment_id)
                        ? ` · ${expById.get(detailLead.experiment_id)?.title}`
                        : ''}
                    </div>
                  </div>
                </div>

                {detailLead.reply_snippet && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                    <div className="font-mono text-[10px] uppercase text-emerald-300">
                      Получен ответ{' '}
                      {detailLead.reply_received_at
                        ? formatDateDMY(detailLead.reply_received_at.slice(0, 10))
                        : ''}
                    </div>
                    <p className="mt-1 leading-relaxed text-white">{detailLead.reply_snippet}</p>
                  </div>
                )}

                <div>
                  <div className="font-mono text-[10px] uppercase text-white/45">Тема письма</div>
                  <p className="mt-1 font-semibold text-white">
                    {detailLead.sent_subject || detailLead.offer_summary || '—'}
                  </p>
                </div>

                <div>
                  <div className="font-mono text-[10px] uppercase text-white/45">Текст письма</div>
                  <p className="mt-1 whitespace-pre-line rounded-xl border border-white/10 bg-[#0B0B0D] p-3.5 leading-relaxed text-white/85">
                    {detailLead.sent_body || 'Текст письма не сохранён'}
                  </p>
                </div>

                {detailLead.notes && (
                  <div>
                    <div className="font-mono text-[10px] uppercase text-white/45">
                      Заметки и контакты
                    </div>
                    <p className="mt-1 whitespace-pre-line rounded-xl border border-white/10 bg-[#0B0B0D] p-3 leading-relaxed text-white/75">
                      {detailLead.notes}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center justify-between border-t border-white/10 bg-[#0E0E10] px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = detailLead;
                    setDetailLead(null);
                    openFollowupModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-pill bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-400"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Отправить Follow-up</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void leads.remove(detailLead.id);
                    setDetailLead(null);
                    notify('Лид удалён', 'neutral');
                  }}
                  className="inline-flex items-center gap-1 rounded-pill px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Удалить</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* ==================== MODAL: COMPOSE / SEND EMAIL / FOLLOW-UP ==================== */}
      <BottomSheet open={composeOpen} onClose={() => setComposeOpen(false)} maxWidthClass="sm:max-w-xl">
        <form
          onSubmit={handleSubmitCompose}
          className="flex max-h-[90dvh] flex-col overflow-hidden bg-[#121214] text-white"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0E0E10] px-5 py-4">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-orange-400" />
              <h2 className="text-base font-semibold">
                {composeIsFollowup ? 'Отправить Follow-up' : 'Новое письмо / касание'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-white/55">Компания</label>
                <input
                  type="text"
                  value={composeCompany}
                  onChange={(e) => setComposeCompany(e.target.value)}
                  placeholder="Studio Praha s.r.o."
                  className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-white/55">Имя контакта</label>
                <input
                  type="text"
                  value={composeClient}
                  onChange={(e) => setComposeClient(e.target.value)}
                  placeholder="Jan Novák"
                  className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-white/55">Email получателя</label>
                <input
                  type="email"
                  value={composeEmail}
                  onChange={(e) => setComposeEmail(e.target.value)}
                  placeholder="jan@company.cz"
                  className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={findingInGmail || !composeEmail.trim()}
                onClick={() => void handleFindInGmail()}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 font-medium text-white/90 hover:bg-white/10 disabled:opacity-45"
              >
                {findingInGmail ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                <span>Найти в Gmail</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-white/55">Эксперимент</label>
                <select
                  value={composeExpId}
                  onChange={(e) => setComposeExpId(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 py-2 text-xs text-white focus:outline-none"
                >
                  <option value="">Без теста</option>
                  {filteredExperiments.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-white/55">Канал</label>
                <select
                  value={composeChannel}
                  onChange={(e) => setComposeChannel(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 py-2 text-xs text-white focus:outline-none"
                >
                  <option value="Email">Email</option>
                  <option value="LinkedIn">LinkedIn</option>
                  <option value="Webtrh.cz">Webtrh.cz</option>
                  <option value="Reels / DM">Reels / DM</option>
                  <option value="Telegram">Telegram</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-white/55">
                  Оценка ({metrics.currency})
                </label>
                <input
                  type="number"
                  value={composeEstValue}
                  onChange={(e) => setComposeEstValue(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Тема письма</label>
              <input
                type="text"
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Rychlý nápad pro web..."
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Текст письма</label>
              <textarea
                rows={6}
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Текст оффера…"
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] p-3 text-xs leading-relaxed text-white focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs">
              <input
                type="checkbox"
                checked={composeSendGmail}
                onChange={(e) => setComposeSendGmail(e.target.checked)}
                disabled={!gmailStatus.connected || !composeEmail.trim()}
                className="h-4 w-4 accent-orange-500"
              />
              <span className="text-white/85">
                {gmailStatus.connected
                  ? `Отправить напрямую через Gmail (${gmailStatus.email || 'подключён'})`
                  : 'Отправка через Gmail (подключите Gmail в шапке — сейчас сохранится в трекер)'}
              </span>
            </label>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/10 bg-[#0E0E10] px-5 py-3.5">
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              className="rounded-pill px-4 py-2 text-xs text-white/70 hover:text-white"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={sendingEmail}
              className="inline-flex items-center gap-1.5 rounded-pill bg-orange-500 px-5 py-2 text-xs font-semibold text-white hover:bg-orange-400 disabled:opacity-60"
            >
              {sendingEmail ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>
                {composeSendGmail && gmailStatus.connected
                  ? 'Отправить через Gmail'
                  : 'Сохранить касание'}
              </span>
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* ==================== MODAL: NEW BUSINESS UNIT ==================== */}
      <BottomSheet open={newBizOpen} onClose={() => setNewBizOpen(false)} maxWidthClass="sm:max-w-md">
        <form onSubmit={handleCreateBusiness} className="space-y-3 bg-[#121214] p-5 text-xs text-white">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Новый бизнес-проект</h2>
            <button type="button" onClick={() => setNewBizOpen(false)}>
              <X className="h-4 w-4 text-white/70" />
            </button>
          </div>
          <input
            required
            value={bizName}
            onChange={(e) => setBizName(e.target.value)}
            placeholder="Название (напр. AI Studio CZ)"
            className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white"
          />
          <input
            value={bizDesc}
            onChange={(e) => setBizDesc(e.target.value)}
            placeholder="Краткое описание"
            className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Валюта</label>
              <select
                value={bizCurrency}
                onChange={(e) => setBizCurrency(e.target.value as BusinessCurrency)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-2 py-2 text-xs text-white"
              >
                <option value="CZK">CZK</option>
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Цель</label>
              <input
                type="number"
                value={bizTargetRev}
                onChange={(e) => setBizTargetRev(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Ср. чек</label>
              <input
                type="number"
                value={bizAvgDeal}
                onChange={(e) => setBizAvgDeal(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-mono text-[10px] text-white/55">Касаний в день</label>
            <input
              type="number"
              value={bizDailyTarget}
              onChange={(e) => setBizDailyTarget(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-pill bg-orange-500 py-2.5 text-xs font-semibold text-white"
          >
            Создать проект
          </button>
        </form>
      </BottomSheet>

      {/* ==================== MODAL: EXPERIMENT DETAILS & COUNTERS ==================== */}
      <BottomSheet
        open={Boolean(activeExperiment)}
        onClose={() => setActiveExpId(null)}
        maxWidthClass="sm:max-w-xl"
      >
        {activeExperiment && (() => {
          const expLeads = filteredLeads.filter((l) => l.experiment_id === activeExperiment.id);
          const vol = Number(activeExperiment.current_volume) || 0;
          const replies = Number(activeExperiment.replies_count) || 0;
          const calls = Number(activeExperiment.calls_count) || 0;
          const deals = Number(activeExperiment.deals_count) || 0;
          return (
            <div className="flex max-h-[90dvh] flex-col overflow-hidden bg-[#121214] text-white">
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0E0E10] px-5 py-4">
                <div className="flex items-center gap-2 min-w-0">
                  <FlaskConical className="h-4 w-4 shrink-0 text-orange-400" />
                  <h2 className="truncate text-base font-semibold">{activeExperiment.title}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveExpId(null)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 text-xs">
                {/* Status Switcher */}
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase text-white/45">Статус теста</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'active', label: 'Активен' },
                        { id: 'scaling', label: 'Масштаб' },
                        { id: 'adjust', label: 'Пауза' },
                        { id: 'killed', label: 'Остановить' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => void patchActiveExperiment({ status: st.id })}
                        className={cn(
                          'min-h-[36px] rounded-xl px-2 font-medium transition-colors',
                          (activeExperiment.status || 'active') === st.id
                            ? 'bg-orange-500 text-white'
                            : 'bg-white/[0.06] text-white/70 hover:text-white'
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Big Tap-Friendly Counter Controls */}
                <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0B0B0D] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase text-white/50">
                      Объём касаний / роликов
                    </span>
                    <span className="font-mono text-sm font-bold text-white tabular-nums">
                      {vol} / {activeExperiment.target_volume || 40}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 5, 10].map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() => void patchActiveExperiment({ current_volume: vol + inc })}
                        className="min-h-[40px] rounded-xl bg-orange-500/20 font-mono text-xs font-semibold text-orange-300 hover:bg-orange-500/30"
                      >
                        +{inc} касаний
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void patchActiveExperiment({ replies_count: replies + 1 })}
                      className="min-h-[40px] rounded-xl bg-emerald-500/15 px-2 font-mono text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      +1 Ответ ({replies})
                    </button>
                    <button
                      type="button"
                      onClick={() => void patchActiveExperiment({ calls_count: calls + 1 })}
                      className="min-h-[40px] rounded-xl bg-violet-500/15 px-2 font-mono text-[11px] font-semibold text-violet-300 hover:bg-violet-500/25"
                    >
                      +1 Созвон ({calls})
                    </button>
                    <button
                      type="button"
                      onClick={() => void patchActiveExperiment({ deals_count: deals + 1 })}
                      className="min-h-[40px] rounded-xl bg-amber-500/15 px-2 font-mono text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
                    >
                      +1 Сделка ({deals})
                    </button>
                  </div>
                </div>

                {/* Editable Hypothesis & Offer Template */}
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block font-mono text-[10px] text-white/50">Название</label>
                      <input
                        value={expEditTitle}
                        onChange={(e) => setExpEditTitle(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-mono text-[10px] text-white/50">Канал</label>
                      <input
                        value={expEditChannel}
                        onChange={(e) => setExpEditChannel(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] text-white/50">Гипотеза</label>
                    <textarea
                      rows={2}
                      value={expEditHyp}
                      onChange={(e) => setExpEditHyp(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] p-3 text-xs leading-relaxed text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] text-white/50">Шаблон оффера</label>
                    <textarea
                      rows={3}
                      value={expEditOffer}
                      onChange={(e) => setExpEditOffer(e.target.value)}
                      placeholder="Текст оффера для этого эксперимента…"
                      className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] p-3 text-xs leading-relaxed text-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await patchActiveExperiment({
                        title: expEditTitle.trim() || activeExperiment.title,
                        channel: expEditChannel.trim() || activeExperiment.channel,
                        hypothesis_text: expEditHyp.trim() || null,
                        offer_template: expEditOffer.trim() || null,
                      });
                      notify('Изменения эксперимента сохранены', 'success');
                    }}
                    className="rounded-pill bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-400"
                  >
                    Сохранить описание
                  </button>
                </div>

                {/* Linked Leads */}
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <div className="font-mono text-[10px] uppercase text-white/45">
                    Лиды эксперимента ({expLeads.length})
                  </div>
                  {expLeads.length === 0 ? (
                    <p className="text-white/50">К этому тесту пока не привязано ни одного лида.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {expLeads.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => {
                            setActiveExpId(null);
                            setDetailLead(l);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-left hover:border-orange-500/40"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-white">
                              {l.company || l.client_name || 'Лид'}
                            </div>
                            <div className="truncate font-mono text-[10px] text-white/50">
                              {l.contact_email || l.sent_subject || '—'}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] text-orange-300">
                            {STAGE_META[(l.stage as LeadStage) || 'waiting_reply']?.label || l.stage}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      {/* ==================== MODAL: NEW EXPERIMENT ==================== */}
      <BottomSheet open={newExpOpen} onClose={() => setNewExpOpen(false)} maxWidthClass="sm:max-w-md">
        <form onSubmit={handleCreateExperiment} className="space-y-3 bg-[#121214] p-5 text-xs text-white">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Новый эксперимент / гипотеза</h2>
            <button type="button" onClick={() => setNewExpOpen(false)}>
              <X className="h-4 w-4 text-white/70" />
            </button>
          </div>
          <input
            required
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
            placeholder="Название (напр. Cold Email E-shops)"
            className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white"
          />
          <textarea
            rows={2}
            value={expHypothesis}
            onChange={(e) => setExpHypothesis(e.target.value)}
            placeholder="Гипотеза: что тестируем и какой результат считаем успехом"
            className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] p-3 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Канал</label>
              <input
                value={expChannel}
                onChange={(e) => setExpChannel(e.target.value)}
                placeholder="Email / LinkedIn / Reels"
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Тип воронки</label>
              <select
                value={expFunnel}
                onChange={(e) => setExpFunnel(e.target.value as 'outreach' | 'content')}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 py-2 text-xs text-white"
              >
                <option value="outreach">Outreach</option>
                <option value="content">Content</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Окно ожидания (дн.)</label>
              <input
                type="number"
                value={expWaitDays}
                onChange={(e) => setExpWaitDays(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-white/55">Целевой объём</label>
              <input
                type="number"
                value={expTargetVol}
                onChange={(e) => setExpTargetVol(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full rounded-pill bg-orange-500 py-2.5 text-xs font-semibold text-white"
          >
            Добавить эксперимент
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
