export type SightCommand = 'off' | 'look' | 'recent' | 'count';

export function coreSightCommand(utterance: string): SightCommand | null {
  const phrase = utterance
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/u, '')
    .replace(/['’]/gu, '');
  if (
    /^(?:please )?(?:stop looking|camera off|turn off (?:the )?camera|stop using (?:the )?camera)(?: please)?$/u.test(
      phrase,
    )
  )
    return 'off';
  if (
    /^(?:what did (?:you just see|i (?:just )?show you)|what was (?:that|the object i showed you)(?: a moment ago)?)$/u.test(
      phrase,
    )
  )
    return 'recent';
  if (
    /^(?:what (?:am i holding|is this|s this|is in my hand)|identify (?:this|this object|the object))$/u.test(
      phrase,
    )
  )
    return 'look';
  if (
    /^(?:how many (?:people|faces) (?:are here|can you see|are in the room)|count (?:the )?(?:people|faces)|who (?:is in the room|is here|can you see)|whos (?:here|in the room)|can you see anyone(?: else)?)$/u.test(
      phrase,
    )
  )
    return 'count';
  return null;
}
