import type { CommandFocusTarget } from './intentRouting';

export type AmbientCommand =
  | { kind: 'unlock' | 'lock' }
  | { kind: 'location'; city: string }
  | { kind: 'open'; target: CommandFocusTarget }
  | { kind: 'silent'; enabled: boolean }
  | { kind: 'dismiss' }
  | { kind: 'unavailable'; feature: 'email' | 'news' }
  | { kind: 'empty' }
  | { kind: 'unrecognized'; text: string };

// Browsers sometimes spell the spoken name with one r. Match only a leading
// address with a word boundary. Never search for it inside conversations.
const leadAddress =
  /^(?:(?:hey|okay|ok)[,\s]+)?mirr?age(?=$|[\s,.:;!?–—-])[\s,.:;!?–—-]*/iu;

export function stripAmbientAddress(input: string): string {
  return input.trim().replace(leadAddress, '').trim();
}

const phrasesByTarget: Record<CommandFocusTarget, readonly string[]> = {
  context: [
    'briefing',
    'daily briefing',
    'morning briefing',
    'good morning briefing',
    'good morning',
    'brief me',
    'give me my briefing',
    'give me my daily briefing',
    'what do i have today',
    'what should i know today',
    'what does my day look like',
    'context',
  ],
  weather: [
    'weather',
    'whether', // Common homophone returned by the offline recogniser.
    'weather today',
    'today s weather',
    'forecast',
    'weather forecast',
    'what s the weather',
    'what is the weather',
    'what s the weather today',
    'what is the weather today',
  ],
  calendar: [
    'calendar',
    'calendar today',
    'today s calendar',
    'today s schedule',
    'schedule',
    'my day',
    'what s on my calendar',
    'what is on my calendar',
    'what s on my calendar today',
    'what is on my calendar today',
  ],
  media: ['media', 'music', 'spotify', 'now playing', 'what s playing'],
  assistant: ['assistant', 'chat', 'assistant view'],
  'smart-home': ['smart home', 'home controls', 'lights'],
};

const emailPhrases = new Set([
  'email',
  'emails',
  'mail',
  'inbox',
  'read my email',
  'read my emails',
  'check my email',
  'check my inbox',
]);
const silentOn = new Set([
  'silent',
  'silent mode',
  'silent mode on',
  'go silent',
  'turn on silent mode',
  'enable silent mode',
  'mute',
  'mute voice',
  'mute speech',
  'stop speaking',
]);
const silentOff = new Set([
  'silent mode off',
  'turn off silent mode',
  'disable silent mode',
  'exit silent mode',
  'unmute',
  'unmute voice',
  'unmute speech',
  'voice mode on',
]);
const dismiss = new Set([
  'dismiss',
  'dismiss this',
  'close',
  'close this',
  'close the panel',
  'back',
  'go back',
  'back to mirror',
  'back to the mirror',
  'return to mirror',
  'return to the mirror',
]);

const leadingRequest =
  /^(?:open|show(?: me)?|bring up|go to|take me to|switch to|display) (?:(?:my|the) )?/u;

function normalize(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function interpretAmbientCommand(input: string): AmbientCommand {
  const text = stripAmbientAddress(input);
  const phrase = normalize(text)
    .replace(/^(?:(?:can|could|would) you )?please /u, '')
    .replace(/^(?:can|could|would) you /u, '')
    .replace(/ please$/u, '');
  if (!phrase) return { kind: 'empty' };
  if (
    [
      'unlock',
      'unlock mirror',
      'unlock the mirror',
      'unlock with windows hello',
    ].includes(phrase)
  )
    return { kind: 'unlock' };
  if (
    [
      'lock',
      'lock display',
      'lock the display',
      'lock mirror',
      'lock the mirror',
    ].includes(phrase)
  )
    return { kind: 'lock' };
  const location = text.match(
    /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:changed?|set|updated?) (?:my |the )?(?:weather )?location(?: to (.+))?[.!?]*$/iu,
  );
  if (location)
    return {
      kind: 'location',
      city: (location[1] ?? '').replace(/[.!?]+$/u, '').trim(),
    };
  if (silentOn.has(phrase)) return { kind: 'silent', enabled: true };
  if (silentOff.has(phrase)) return { kind: 'silent', enabled: false };
  if (dismiss.has(phrase)) return { kind: 'dismiss' };

  const target = phrase.replace(leadingRequest, '');
  if (emailPhrases.has(phrase) || emailPhrases.has(target)) {
    return { kind: 'unavailable', feature: 'email' };
  }
  if (
    /^(?:news|local news|headlines|local headlines|read the local news|what s happening locally)$/u.test(
      target,
    )
  ) {
    return { kind: 'unavailable', feature: 'news' };
  }
  for (const [view, aliases] of Object.entries(phrasesByTarget) as [
    CommandFocusTarget,
    readonly string[],
  ][]) {
    if (aliases.includes(phrase) || aliases.includes(target)) {
      return { kind: 'open', target: view };
    }
  }
  return { kind: 'unrecognized', text };
}
