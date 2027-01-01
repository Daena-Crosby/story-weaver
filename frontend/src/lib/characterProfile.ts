/** The dossier's sections and fields, shared by the character screen and the story bible export. */
export const CHARACTER_SECTIONS: { id: string; label: string; fields: [string, string, string?][] }[] = [
  { id: 'identity', label: 'Identity', fields: [['identity', 'Identity', 'Full name, aliases, origin, occupation, standing']] },
  { id: 'appearance', label: 'Appearance', fields: [['appearance', 'Appearance']] },
  { id: 'personality', label: 'Personality', fields: [['personality', 'Personality'], ['strengths', 'Strengths'], ['flaws', 'Flaws']] },
  { id: 'motivation', label: 'Motivation', fields: [['motivation', 'What they want'], ['need', 'What they need'], ['fear', 'What they fear']] },
  { id: 'history', label: 'History', fields: [['history', 'History']] },
  { id: 'voice', label: 'Voice', fields: [['voice', 'How they speak']] },
  { id: 'arc', label: 'Arc', fields: [['arcSummary', 'The shape of the change']] },
  { id: 'secrets', label: 'Secrets', fields: [['secrets', 'Secrets'], ['knowledge', 'What they know, and when']] },
  { id: 'relationships', label: 'Relationships', fields: [] },
  { id: 'continuity', label: 'Continuity', fields: [['continuity', 'Continuity notes', 'Details that must stay consistent']] },
  { id: 'custom', label: 'Custom', fields: [] },
];
