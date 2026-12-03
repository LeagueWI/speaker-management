import {groupId, groupMembers, sharedContact} from './lib/speaker-groups.js';
import { json, errorResponse, readRecords } from './lib/jotform.js';

export async function onRequestGet({ env }) {
  try {
    const data = await readRecords(env);
    const state = { events: [], sessions: [], speakers: [], programBlocks: [], programFlows: [], communications: [], emailTemplates: [] };
    for (const r of data.records) {
      const item = { id: r.id, ...r.payload, _updatedAt: r.updatedAt };
      if (r.type === 'event') state.events.push(item);
      else if (r.type === 'session') state.sessions.push(item);
      else if (r.type === 'speaker') {
        const members = groupMembers(data.records, groupId(r));
        if (members.length > 1 || r.payload.personId) Object.assign(item, sharedContact(members[0]), {personId: groupId(r)});
        state.speakers.push(item);
      }
      else if (r.type === 'program-block') state.programBlocks.push(item);
      else if (r.type === 'program-flow') state.programFlows.push(item);
      else if (r.type === 'communication') state.communications.push(item);
      else if (r.type === 'email-template') state.emailTemplates.push(item);
    }
    return json({ ok: true, form: data.form, state });
  } catch (err) {
    return errorResponse(err);
  }
}
