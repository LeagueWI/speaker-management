import { groupId, groupMembers, sharedContact, contactFields, conflict } from './speaker-groups.js';
const DEFAULT_BASE = 'https://api.jotform.com';
export const DATA_FORM_TITLE = 'League Speaker Management Data';
export const EMAIL_FORM_TITLE = 'League Speaker Email Dispatcher';

export function apiBase(env) {
  return (env.JOTFORM_API_BASE || DEFAULT_BASE).replace(/\/$/, '');
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

export function requireKey(env) {
  if (!env.JOTFORM_API_KEY) {
    const err = new Error('JOTFORM_API_KEY is not configured in Cloudflare.');
    err.status = 503;
    throw err;
  }
  return env.JOTFORM_API_KEY;
}

export async function jf(env, path, init = {}) {
  const key = requireKey(env);
  const url = new URL(`${apiBase(env)}${path}`);
  url.searchParams.set('apiKey', key);
  const res = await fetch(url.toString(), init);
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok || (body && body.responseCode && body.responseCode >= 400)) {
    const err = new Error(body?.message || `Jotform returned HTTP ${res.status}`);
    err.status = res.status || 502;
    err.detail = body;
    throw err;
  }
  return body;
}

export async function listForms(env) {
  const r = await jf(env, '/user/forms?limit=100&orderby=updated_at');
  return Array.isArray(r.content) ? r.content : [];
}

export async function findFormByTitle(env, title) {
  const forms = await listForms(env);
  return forms.find(f => String(f.title || '').trim().toLowerCase() === title.toLowerCase()) || null;
}

function question(type, text, name, order, extra = {}) {
  return {
    type, text, name, order: String(order), required: 'No', readonly: 'No', labelAlign: 'Auto', ...extra
  };
}

export async function createDataForm(env) {
  const body = {
    questions: [
      question('control_textbox', 'Record Type', 'recordType', 1),
      question('control_textbox', 'Record ID', 'recordId', 2),
      question('control_textarea', 'Payload JSON', 'payloadJson', 3),
      question('control_textbox', 'Updated At', 'updatedAt', 4)
    ],
    properties: { title: DATA_FORM_TITLE, height: '600' }
  };
  const r = await jf(env, '/form', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  return r.content;
}

export async function createEmailForm(env) {
  const body = {
    questions: [
      question('control_email', 'Recipient Email', 'recipientEmail', 1),
      question('control_textbox', 'Recipient Name', 'recipientName', 2),
      question('control_textbox', 'Sender Name', 'senderName', 3),
      question('control_email', 'Reply-To Email', 'replyToEmail', 4),
      question('control_textbox', 'Subject', 'emailSubject', 5),
      question('control_textarea', 'Message', 'emailMessage', 6),
      question('control_textbox', 'Speaker ID', 'speakerId', 7),
      question('control_textbox', 'Event ID', 'eventId', 8),
      question('control_textbox', 'Message Type', 'messageType', 9)
    ],
    properties: { title: EMAIL_FORM_TITLE, height: '700' }
  };
  const r = await jf(env, '/form', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  return r.content;
}

export async function resolveDataForm(env) {
  if (env.JOTFORM_DATA_FORM_ID) return { id: env.JOTFORM_DATA_FORM_ID, source: 'environment' };
  const existing = await findFormByTitle(env, DATA_FORM_TITLE);
  if (existing) return { id: existing.id, source: 'title-search' };
  return null;
}

export async function resolveEmailForm(env) {
  if (env.JOTFORM_EMAIL_FORM_ID) return { id: env.JOTFORM_EMAIL_FORM_ID, source: 'environment' };
  const existing = await findFormByTitle(env, EMAIL_FORM_TITLE);
  if (existing) return { id: existing.id, source: 'title-search' };
  return null;
}

export async function questionMap(env, formId) {
  const r = await jf(env, `/form/${encodeURIComponent(formId)}/questions`);
  const values = Array.isArray(r.content) ? r.content : Object.values(r.content || {});
  const map = {};
  for (const q of values) if (q?.name && q?.qid) map[q.name] = String(q.qid);
  return map;
}

export async function formSubmissions(env, formId) {
  const submissions = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await jf(env, `/form/${encodeURIComponent(formId)}/submissions?limit=1000&offset=${offset}&orderby=id`);
    if (!Array.isArray(r.content)) throw new Error('Could not read Jotform submissions.');
    submissions.push(...r.content);
    if (r.content.length < 1000) return submissions;
  }
}

export function answerByName(submission, qmap, name) {
  const qid = qmap[name];
  if (!qid) return '';
  const item = submission?.answers?.[qid];
  if (!item) return '';
  if (typeof item.answer === 'string') return item.answer;
  if (item.answer == null) return '';
  return typeof item.answer === 'object' ? JSON.stringify(item.answer) : String(item.answer);
}

export async function readRecords(env) {
  const form = await resolveDataForm(env);
  if (!form) return { form: null, records: [] };
  const [qmap, submissions] = await Promise.all([questionMap(env, form.id), formSubmissions(env, form.id)]);
  const records = [];
  for (const s of submissions) {
    const type = answerByName(s, qmap, 'recordType');
    const id = answerByName(s, qmap, 'recordId');
    const raw = answerByName(s, qmap, 'payloadJson');
    const updatedAt = answerByName(s, qmap, 'updatedAt') || s.updated_at || s.created_at || '';
    if (!type || !id) continue;
    let payload = {};
    try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = { _raw: raw }; }
    records.push({ type, id, payload, updatedAt, submissionId: s.id });
  }
  return { form, records, qmap };
}

function submissionBody(qmap, values) {
  const body = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    const qid = qmap[name];
    if (qid && value != null) body.set(`submission[${qid}]`, String(value));
  }
  return body;
}

export async function upsertRecord(env, record, snapshot) {
  if (!record?.type || !record?.id || typeof record.payload !== 'object') {
    const err = new Error('Record requires type, id, and payload.');
    err.status = 400;
    throw err;
  }
  const data = snapshot || await readRecords(env);
  if (!data.form) {
    const err = new Error('The Jotform data form has not been created. Run /api/setup first.');
    err.status = 409;
    throw err;
  }
  const existing = data.records.find(r => r.type === record.type && r.id === record.id);
  if (record.type === 'program-flow') {
    if (!data.records.some(r => r.type === 'event' && r.id === record.payload.eventId)) {
      throw conflict('This event no longer exists. Refresh the event list.');
    }
    if ('expectedUpdatedAt' in record && record.expectedUpdatedAt !== (existing?.updatedAt ?? null)) {
      throw conflict('Another layout was saved for this event. Your draft is still here. Refresh sessions to load the saved layout.');
    }
  }
  if (record.expectedUpdatedAt && !existing) throw conflict('This assignment has been removed. Refresh to continue.');
  if (record.type === 'speaker' && existing) {
    const members = groupMembers(data.records, groupId(existing));
    const contactOwner = members[0];
    const incoming = { ...record.payload };
    delete incoming._updatedAt;
    delete incoming.personId;
    if (incoming.sessionId && members.some(r => r.id !== existing.id && r.payload.sessionId === incoming.sessionId)) {
      throw conflict('This speaker is already assigned to that session.');
    }
    if (record.expectedUpdatedAt && record.expectedUpdatedAt !== existing.updatedAt) {
      throw conflict('Someone updated this assignment. Reopen it to see their changes.');
    }
    if (record.expectedContact && contactFields.some(key => record.expectedContact[key] !== sharedContact(contactOwner)[key])) {
      throw conflict('Someone updated this contact. Reopen the speaker to see their changes.');
    }
    if (contactOwner.id !== existing.id) {
      const changes = Object.fromEntries(contactFields.filter(key => key in incoming &&
        incoming[key] !== (contactOwner.payload[key] ?? '')).map(key => [key, incoming[key]]));
      if (Object.keys(changes).length) {
        await upsertRecord(env, {type: 'speaker', id: contactOwner.id, payload: changes}, data);
      }
      for (const field of contactFields) delete incoming[field];
    }
    record = {...record, payload: {...existing.payload, ...incoming}};
  }
  const values = {
    recordType: record.type,
    recordId: record.id,
    payloadJson: JSON.stringify(record.payload),
    updatedAt: new Date().toISOString()
  };
  const body = submissionBody(data.qmap, values);
  if (existing) {
    const r = await jf(env, `/submission/${encodeURIComponent(existing.submissionId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body
    });
    return { action: 'updated', updatedAt: values.updatedAt, submissionId: existing.submissionId, jotform: r.content };
  }
  const r = await jf(env, `/form/${encodeURIComponent(data.form.id)}/submissions`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body
  });
  return { action: 'created', updatedAt: values.updatedAt, submissionId: r.content?.submissionID, jotform: r.content };
}

export async function deleteRecord(env, type, id) {
  const data = await readRecords(env);
  const existing = data.records.find(r => r.type === type && r.id === id);
  if (!existing) return { action: 'not-found' };
  if (type === 'session' && data.records.some(r => r.type === 'speaker' && r.payload.sessionId === id)) {
    throw conflict('The session still has a speaker assignment. Refresh before removing it.');
  }
  if (type === 'event' && data.records.some(r => ['session','speaker'].includes(r.type) && r.payload.eventId === id)) {
    throw conflict('The event still has sessions or speakers. Refresh before removing it.');
  }
  if (type === 'speaker') {
    const members = groupMembers(data.records, groupId(existing));
    if (members.length > 1 && members[0].id === id) {
      // Transfer the latest shared details before deleting their current owner.
      const next = members[1];
      const values = {...next.payload, ...sharedContact(existing)};
      const encoded = submissionBody(data.qmap, {payloadJson: JSON.stringify(values), updatedAt: new Date().toISOString()});
      await jf(env, '/submission/' + encodeURIComponent(next.submissionId), {
        method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded;charset=UTF-8'}, body: encoded
      });
    }
  }
  await jf(env, `/submission/${encodeURIComponent(existing.submissionId)}`, { method: 'DELETE' });
  return { action: 'deleted', submissionId: existing.submissionId };
}

export function errorResponse(err) {
  console.error(err);
  return json({ ok: false, error: err.message || 'Unexpected error', detail: err.detail || undefined }, err.status || 500);
}
