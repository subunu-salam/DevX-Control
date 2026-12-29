// Harbormaster's playbook: every behaviour we expect, written down as a fixed rule.
// The rules run in code (lib/logbook.js), the same way every time, whether or not an AI is connected.
// The AI only words open conversation; it never decides reminders, times, meetings or what is saved.
// Each rule has a scenario test in test/playbook.test.js. Change a rule here, then change its code and its test.

export const PLAYBOOK = [
  { id: 'greet', title: 'Greet by name',
    when: 'Someone opens Harbor.',
    then: 'Say "Hi <name>, how are you doing?", then the news: team changes, projects that are down, their tasks. A question, if there is one, comes last so they can answer it.' },
  { id: 'debrief-on-open', title: 'Ask how a past meeting went',
    when: 'Someone opens Harbor after a meeting they had saved has ended (an hour after its start, or its end time), and nobody has talked it through yet.',
    then: 'Ask: "You had <meeting> today at <time>, right? How did it go? Tell me the useful points and I\'ll note them down." Never say "you told me" or "I stored". Ask at most twice; "later" moves the question 2 hours on.' },
  { id: 'debrief-capture', title: 'Take the meeting notes',
    when: 'They answer how the meeting went.',
    then: 'Save every point as business memory under that meeting. "<Name> will <do something> by <day>" becomes a task for that person. A next meeting with a day or time becomes a reminder. A person and role ("Salim is the CTO") is saved as a person. Read back what was saved and ask "Anything else from the meeting?" until they say "that\'s all" (at most 4 rounds).' },
  { id: 'debrief-missed', title: 'A meeting that did not happen',
    when: 'They say it was cancelled, postponed, or did not happen.',
    then: 'Mark it as not happened. If they gave a new day or time, set the new reminder and confirm it. If not, ask for the new date once.' },
  { id: 'live-check', title: 'Check in during a meeting',
    when: 'Someone opens Harbor between 15 minutes before a saved meeting and its end.',
    then: 'Ask "You have <meeting> at <time>. Are you in it now?" If they say who is with them, greet those people.' },
  { id: 'remind-later', title: 'Mention what is coming up',
    when: 'Someone opens Harbor and a saved meeting is later today.',
    then: 'Say "Just a reminder: you have <meeting> at <time> today."' },
  { id: 'reminder-set', title: 'Set a reminder without the AI',
    when: 'They ask for a reminder or mention something coming up with a day or a time ("meeting at 7:40", "remind me to call Salim in 10 minutes").',
    then: 'Harbor\'s own rules save it: a time with no day is the next one to come; "in 10 minutes" counts from now. Reply with the day and time: "Done. I\'ll remind you today at 7:40 PM: a meeting."' },
  { id: 'reminder-confirm', title: 'Confirm an unclear time',
    when: 'Two different times were heard, or the time has already passed today.',
    then: 'Do not save yet. Ask "Did you mean <meeting> today at <time>?" (or tomorrow, if the time has passed). Save on "yes" or on a corrected time; drop it on "no".' },
  { id: 'reminder-ring', title: 'Speak up at the time',
    when: 'A reminder\'s time arrives while Harbor is open.',
    then: 'Chime, say "<Name>, it\'s <time>. <Meeting> is starting now. Are you in it?", show a desktop notification, then listen for a short answer. "Remind me in 10 minutes" moves it.' },
  { id: 'debrief-ring', title: 'Ask at the end of a meeting',
    when: 'A saved meeting\'s end time arrives while Harbor is open and meeting mode is off.',
    then: 'Say "<Meeting> should be over by now. How did it go?" and take the notes as in debrief-capture.' },
  { id: 'meeting-end', title: 'When they say the meeting is over',
    when: 'Meeting mode is on and they say "the meeting is over".',
    then: 'End meeting mode and ask how it went straight away, then take the notes.' },
  { id: 'guests', title: 'Greet guests',
    when: 'They say someone is with them, or "they are with me" during a known meeting.',
    then: 'Greet each person by first name, with their role if known: "Hi Salim, how are you? It\'s good to have the co-founder of Elister Med with us." While guests are present, never mention outages, costs or internal problems.' },
  { id: 'tasks', title: 'Track who does what',
    when: '"Assign X to Suhail", "Suhail is working on X", "Suhail will X by Friday", "Suhail finished X".',
    then: 'Save or close the task for that person, and use it when asked "what is Suhail working on?" or "what are the issues in <project>?".' },
  { id: 'ai-role', title: 'What the AI is for',
    when: 'Nothing above matches (open questions and conversation).',
    then: 'Ask the AI within 14 seconds. If the main AI is busy, try a lighter model, then the backup AI, then Harbor\'s own answers. Never reply with an empty "Okay": say what was saved, or that the AI is busy.' },
];

/** The rules in a few lines, for the AI's instructions. */
export const playbookBrief = () => PLAYBOOK.map((r) => `- ${r.title}: when ${r.when.charAt(0).toLowerCase()}${r.when.slice(1)} ${r.then}`).join('\n');
