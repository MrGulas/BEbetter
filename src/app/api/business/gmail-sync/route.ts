import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { getFreshGmailToken } from '@/lib/gmail-auth';
import { OWNER_USER_ID, type ExperimentRow, type LeadRow } from '@/lib/schema';
import { buildUpsertStatement, scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailMessageMeta {
  id?: string;
  threadId?: string;
  internalDate?: string;
  snippet?: string;
  payload?: {
    headers?: GmailHeader[];
  };
}

function getHeader(msg: GmailMessageMeta, name: string): string {
  const lower = name.toLowerCase();
  const h = msg.payload?.headers?.find((x) => (x.name || '').toLowerCase() === lower);
  return h?.value || '';
}

function extractEmailAddress(headerVal: string): string {
  const m = headerVal.match(/<([^>]+)>/);
  return (m ? m[1] : headerVal).trim().toLowerCase();
}

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  let body: { action?: string; contact_email?: string; leadId?: string } = {};
  try {
    body = (await request.json()) as { action?: string; contact_email?: string; leadId?: string };
  } catch {
    // Empty body is valid for full sync
  }

  // Mode A: Find latest sent email to contact_email in Gmail Sent
  if (body.action === 'find_sent') {
    const email = (body.contact_email || '').trim();
    if (!email) {
      return NextResponse.json({ ok: false, error: 'Укажите email получателя.' }, { status: 400 });
    }

    const tokenRes = await getFreshGmailToken(db);
    if (!tokenRes.ok) {
      return NextResponse.json({ ok: false, error: tokenRes.error }, { status: tokenRes.status });
    }

    const q = encodeURIComponent(`in:sent to:${email}`);
    const listRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=1`,
      {
        headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
      }
    );
    if (!listRes.ok) {
      return NextResponse.json(
        { ok: false, error: `Gmail search HTTP ${listRes.status}` },
        { status: listRes.status }
      );
    }

    const listJson = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
    const first = listJson.messages?.[0];
    if (!first) {
      return NextResponse.json({
        ok: false,
        error: `Отправленных писем на ${email} в Gmail не найдено.`,
      });
    }

    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${first.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=Date`,
      {
        headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
      }
    );
    const msg = (await msgRes.json()) as GmailMessageMeta;
    const subject = getHeader(msg, 'Subject');
    const sentAtIso = msg.internalDate
      ? new Date(Number(msg.internalDate)).toISOString()
      : new Date().toISOString();
    const snippet = (msg.snippet || '').slice(0, 240);

    if (body.leadId) {
      const existing = await db
        .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ? LIMIT 1`)
        .bind(body.leadId, OWNER_USER_ID)
        .first<LeadRow>();
      if (existing) {
        const { statement, record, pkValue } = buildUpsertStatement(db, 'leads', {
          ...existing,
          gmail_thread_id: first.threadId,
          sent_subject: existing.sent_subject || subject || null,
          sent_body: existing.sent_body || snippet || null,
          last_sent_at: existing.last_sent_at || sentAtIso,
        });
        await statement.run();
        scheduleGoogleSheetsMirror({ action: 'upsert', table: 'leads', id: pkValue, data: record });
      }
    }

    return NextResponse.json({
      ok: true,
      threadId: first.threadId,
      subject,
      snippet,
      sentAt: sentAtIso,
    });
  }

  // Mode B: Full sync — check Gmail replies + evaluate 4-day follow-up windows
  const [leadsRes, expsRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM leads WHERE user_id = ? AND stage IN ('waiting_reply', 'followup_due')`
      )
      .bind(OWNER_USER_ID)
      .all<LeadRow>(),
    db
      .prepare(`SELECT * FROM experiments WHERE user_id = ?`)
      .bind(OWNER_USER_ID)
      .all<ExperimentRow>(),
  ]);

  const activeLeads = leadsRes.results ?? [];
  const expMap = new Map<string, ExperimentRow>();
  for (const exp of expsRes.results ?? []) {
    expMap.set(exp.id, exp);
  }

  const tokenRes = await getFreshGmailToken(db);
  const gmailReady = tokenRes.ok;
  const ownerEmail = tokenRes.ok ? (tokenRes.ownerEmail || '').toLowerCase() : '';

  let repliesFound = 0;
  let followupsDue = 0;
  let checkedThreads = 0;
  const nowMs = Date.now();

  for (const lead of activeLeads) {
    let transitionedToReplied = false;

    // 1. Check Gmail thread for incoming replies after last_sent_at
    if (gmailReady && lead.gmail_thread_id) {
      checkedThreads += 1;
      try {
        const thrRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(
            lead.gmail_thread_id
          )}?format=metadata&metadataHeaders=From&metadataHeaders=Date`,
          {
            headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
          }
        );

        if (thrRes.ok) {
          const thrJson = (await thrRes.json()) as { messages?: GmailMessageMeta[] };
          const lastSentMs = lead.last_sent_at ? Date.parse(lead.last_sent_at) : 0;

          const incoming = (thrJson.messages ?? []).filter((m) => {
            const msgMs = Number(m.internalDate || 0);
            if (lastSentMs > 0 && msgMs <= lastSentMs + 2000) return false;
            const fromEmail = extractEmailAddress(getHeader(m, 'From'));
            if (!fromEmail) return false;
            if (ownerEmail && fromEmail === ownerEmail) return false;
            return true;
          });

          if (incoming.length > 0) {
            const latestReply = incoming[incoming.length - 1];
            const replyIso = latestReply.internalDate
              ? new Date(Number(latestReply.internalDate)).toISOString()
              : new Date().toISOString();
            const replySnippet = (latestReply.snippet || '').trim().slice(0, 160);

            const { statement, record, pkValue } = buildUpsertStatement(db, 'leads', {
              ...lead,
              stage: 'replied',
              reply_received_at: replyIso,
              reply_snippet: replySnippet || 'Получен ответ в Gmail',
            });
            await statement.run();
            scheduleGoogleSheetsMirror({
              action: 'upsert',
              table: 'leads',
              id: pkValue,
              data: record,
            });

            // Increment experiment replies_count
            if (lead.experiment_id && expMap.has(lead.experiment_id)) {
              const exp = expMap.get(lead.experiment_id)!;
              const updatedExp: ExperimentRow = {
                ...exp,
                replies_count: (Number(exp.replies_count) || 0) + 1,
              };
              expMap.set(exp.id, updatedExp);
              const { statement: expStmt, record: expRec, pkValue: expPk } = buildUpsertStatement(
                db,
                'experiments',
                updatedExp as unknown as Record<string, unknown>
              );
              await expStmt.run();
              scheduleGoogleSheetsMirror({
                action: 'upsert',
                table: 'experiments',
                id: expPk,
                data: expRec,
              });
            }

            repliesFound += 1;
            transitionedToReplied = true;
          }
        }
      } catch {
        // Continue checking remaining leads
      }
    }

    // 2. If still waiting_reply and >= wait_days (default 4) elapsed -> mark followup_due
    if (!transitionedToReplied && lead.stage === 'waiting_reply' && lead.last_sent_at) {
      const waitDays =
        (lead.experiment_id ? Number(expMap.get(lead.experiment_id)?.wait_days) : 0) || 4;
      const lastSentMs = Date.parse(lead.last_sent_at);
      if (Number.isFinite(lastSentMs) && nowMs - lastSentMs >= waitDays * 86400 * 1000) {
        const { statement, record, pkValue } = buildUpsertStatement(db, 'leads', {
          ...lead,
          stage: 'followup_due',
        });
        await statement.run();
        scheduleGoogleSheetsMirror({
          action: 'upsert',
          table: 'leads',
          id: pkValue,
          data: record,
        });
        followupsDue += 1;
      }
    }
  }

  const lastSyncedAt = new Date().toISOString();
  if (gmailReady) {
    try {
      await db
        .prepare(`UPDATE integrations SET last_synced_at = ?, updated_at = ? WHERE provider = 'gmail'`)
        .bind(lastSyncedAt, lastSyncedAt)
        .run();
    } catch {
      // Non-fatal
    }
  }

  return NextResponse.json({
    ok: true,
    gmailConnected: gmailReady,
    checkedLeads: activeLeads.length,
    checkedThreads,
    repliesFound,
    followupsDue,
    lastSyncedAt,
  });
}
