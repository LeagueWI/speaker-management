import { readRecords, upsertRecord, json, errorResponse } from './lib/jotform.js';
import { newAssignment } from './lib/speaker-groups.js';

export async function onRequestPost({env, request}) {
  try {
    const {speakerId, sessionId} = await request.json();
    const data = await readRecords(env);
    const {existing, record} = newAssignment(data.records, speakerId, sessionId);
    if (existing) return json({ok: true, id: existing.id});
    await upsertRecord(env, record, data);
    return json({ok: true, id: record.id});
  } catch (err) {
    return errorResponse(err);
  }
}
