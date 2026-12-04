export const factLabels: Record<string, string> = {
  name: 'Name',
  age: 'Age',
  work: 'Work',
  routine: 'Routine',
  coffee: 'Coffee preference',
  tea: 'Tea preference',
};

export function requestedFact(phrase: string): string | null {
  const text = phrase
    .toLowerCase()
    .trim()
    .replace(/’/gu, "'")
    .replace(/[.!?]+$/u, '');
  if (
    /^(?:what do you (?:know|remember) about me|show my (?:memory|memories|profile))$/u.test(
      text,
    )
  )
    return '*';
  if (/^what(?: is|'s| s) my name$/u.test(text)) return 'name';
  if (/^(?:how old am i|what(?: is|'s) my age)$/u.test(text)) return 'age';
  if (
    /^(?:what do i do for work|where do i work|what(?: is|'s) my job)$/u.test(
      text,
    )
  )
    return 'work';
  if (/^(?:what(?: is|'s) my routine|what do i do every day)$/u.test(text))
    return 'routine';
  return null;
}
