import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { buildGmailRawMessage, getFreshGmailToken } from '@/lib/gmail-auth';
import { OWNER_USER_ID, type ExperimentRow, type LeadRow } from '@/lib/schema';
import { buildUpsertStatement, scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';

interface SendEmailBody {
  leadId?: string | null;
  business_id: string;
  experiment_id?: string | null;
  client_name?: string | null;
  company?: string | null;
  contact_email?: string | null;
  contact_channel?: string | null;
  offer_summary?: string | null;
  sent_subject?: string | null;
  sent_body?: string | null;
  est_value?: number | null;
  currency?: string | null;
  notes?: string | null;
  sendViaGmail?: boolean;
  isFollowup?: boolean;
  gmail_thread_id?: string | null;
}

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  let body: SendEmailBody;
  try {
    body = (await request.json()) as SendEmailBody;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body.business_id) {
    return NextResponse.json({ ok: false, error: 'business_id is required.' }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  let existingLead: LeadRow | null = null;
  if (body.leadId) {
    existingLead = await db
      .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(body.leadId, OWNER_USER_ID)
      .first<LeadRow>();
  }

  let gmailThreadId = body.gmail_thread_id || existingLead?.gmail_thread_id || null;
  let sentViaGmail = false;

  if (body.sendViaGmail) {
    const to = (body.contact_email || existingLead?.contact_email || '').trim();
    const subject = (body.sent_subject || existingLead?.sent_subject || '').trim();
    const textBody = (body.sent_body || '').trim();

    if (!to || !subject || !textBody) {
      return NextResponse.json(
        { ok: false, error: 'Для отправки через Gmail укажите Email, тему и текст письма.' },
        { status: 400 }
      );
    }

    const tokenRes = await getFreshGmailToken(db);
    if (!tokenRes.ok) {
      return NextResponse.json({ ok: false, error: tokenRes.error }, { status: tokenRes.status });
    }

    const raw = buildGmailRawMessage({
      to,
      subject,
      body: textBody,
      from: tokenRes.ownerEmail,
    });

    const gmailPayload: Record<string, unknown> = { raw };
    if (gmailThreadId) {
      gmailPayload.threadId = gmailThreadId;
    }

    const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRes.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(gmailPayload),
    });

    if (!gmailRes.ok) {
      const errTxt = await gmailRes.text().catch(() => '');
      return NextResponse.json(
        { ok: false, error: `Gmail API HTTP ${gmailRes.status}: ${errTxt.slice(0, 160)}` },
        { status: gmailRes.status }
      );
    }

    const sentJson = (await gmailRes.json()) as { id?: string; threadId?: string };
    gmailThreadId = sentJson.threadId || gmailThreadId;
    sentViaGmail = true;
  }

  const isNew = !existingLead;
  const leadId = existingLead?.id || `lead_${crypto.randomUUID().slice(0, 12)}`;
  const nextFollowupCount = body.isFollowup
    ? (Number(existingLead?.followup_count) || 0) + 1
    : Number(existingLead?.followup_count) || 0;

  const leadRecord: Record<string, unknown> = {
    ...(existingLead ?? {}),
    id: leadId,
    business_id: body.business_id || existingLead?.business_id,
    experiment_id: body.experiment_id ?? existingLead?.experiment_id ?? null,
    client_name: body.client_name ?? existingLead?.client_name ?? null,
    company: body.company ?? existingLead?.company ?? null,
    contact_email: body.contact_email ?? existingLead?.contact_email ?? null,
    contact_channel: body.contact_channel ?? existingLead?.contact_channel ?? 'Email',
    offer_summary: body.offer_summary ?? existingLead?.offer_summary ?? null,
    sent_subject: body.sent_subject ?? existingLead?.sent_subject ?? null,
    sent_body: body.sent_body ?? existingLead?.sent_body ?? null,
    gmail_thread_id: gmailThreadId,
    last_sent_at: nowIso,
    followup_count: nextFollowupCount,
    est_value: body.est_value ?? existingLead?.est_value ?? 0,
    currency: body.currency ?? existingLead?.currency ?? 'CZK',
    stage: 'waiting_reply',
    notes: body.notes ?? existingLead?.notes ?? null,
  };

  const { statement, record: sanitizedLead, pkValue } = buildUpsertStatement(db, 'leads', leadRecord);
  await statement.run();
  scheduleGoogleSheetsMirror({
    action: 'upsert',
    table: 'leads',
    id: pkValue,
    data: sanitizedLead,
  });

  // Increment experiment current_volume for a newly created outreach lead
  const expId = sanitizedLead.experiment_id ? String(sanitizedLead.experiment_id) : null;
  if (isNew && expId) {
    try {
      const exp = await db
        .prepare(`SELECT * FROM experiments WHERE id = ? AND user_id = ? LIMIT 1`)
        .bind(expId, OWNER_USER_ID)
        .first<ExperimentRow>();
      if (exp) {
        const updatedExp = {
          ...exp,
          current_volume: (Number(exp.current_volume) || 0) + 1,
        };
        const { statement: expStmt, record: sanitizedExp, pkValue: expPk } = buildUpsertStatement(
          db,
          'experiments',
          updatedExp
        );
        await expStmt.run();
        scheduleGoogleSheetsMirror({
          action: 'upsert',
          table: 'experiments',
          id: expPk,
          data: sanitizedExp,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  return NextResponse.json({
    ok: true,
    sentViaGmail,
    gmailThreadId,
    lead: sanitizedLead,
  });
}
