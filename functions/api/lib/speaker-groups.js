export const contactFields = ['firstName', 'lastName', 'email', 'organization', 'title', 'bioStatus', 'headshotStatus'];

export function groupId(record) {
  return record.payload.personId || record.id;
}

export function groupMembers(records, personId) {
  return records.filter(r => r.type === 'speaker' && groupId(r) === personId)
    .sort((a, b) => Number(b.id === personId) - Number(a.id === personId) || a.id.localeCompare(b.id));
}

export function sharedContact(record) {
  return Object.fromEntries(contactFields.map(field => [field, record.payload[field] ?? '']));
}

export function conflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}

export function newAssignment(records, speakerId, sessionId) {
  const source = records.find(r => r.type === 'speaker' && r.id === speakerId);
  const session = records.find(r => r.type === 'session' && r.id === sessionId);
  if (!source || !session) throw conflict('The speaker or session has changed. Refresh and try again.');
  const personId = groupId(source);
  const members = groupMembers(records, personId);
  const existing = members.find(r => r.payload.sessionId === sessionId);
  if (existing) return { existing };
  const contact = sharedContact(members[0]);
  if (records.some(r => r.type === 'speaker' && r.payload.sessionId === sessionId &&
      String(r.payload.email || '').trim().toLowerCase() === contact.email.trim().toLowerCase())) {
    throw conflict('A speaker with this email is already assigned to that session. Review the existing assignment.');
  }
  return { record: { type: 'speaker', id: 'spk_' + crypto.randomUUID(), payload: {
    ...contact, personId, eventId: session.payload.eventId, sessionId,
    speakerStatus: 'Invited', slidesStatus: 'Missing', registrationStatus: 'Not started',
    logisticsStatus: 'Not sent', notes: '', owner: '', avNeeds: ''
  } } };
}
