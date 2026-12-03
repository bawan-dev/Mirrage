import { useState, type FormEvent } from 'react';

import { setSmartHomeLightBrightness } from '../api';
import type { SmartHomeEntity } from '../types';

interface LightBrightnessControlProps {
  entity: SmartHomeEntity;
  demo: boolean;
  disabled?: boolean;
  onObserved?: (entity: SmartHomeEntity) => void;
}

export default function LightBrightnessControl({
  entity,
  demo,
  disabled = false,
  onObserved,
}: LightBrightnessControlProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [reported, setReported] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  if (
    entity.domain !== 'light' ||
    !entity.supported_actions.includes('set_brightness')
  ) {
    return null;
  }

  const current = onObserved
    ? entity.brightness_pct
    : (reported ?? entity.brightness_pct);
  const target = draft ?? current ?? 50;
  const busy = pending || disabled || !entity.available;

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !Number.isInteger(target) || target < 1 || target > 100) return;
    setPending(true);
    setMessage('');
    try {
      if (demo) {
        onObserved?.({ ...entity, state: 'on', brightness_pct: target });
        setReported(target);
        setDraft(null);
        setMessage(`Sample set to ${target}%. No device was contacted.`);
      } else {
        const result = await setSmartHomeLightBrightness(
          entity.entity_id,
          target,
        );
        if (result.entity) {
          onObserved?.(result.entity);
          setReported(result.entity.brightness_pct ?? null);
        }
        if (result.status === 'ok') setDraft(null);
        setMessage(result.message);
      }
    } catch {
      setMessage(
        'Brightness could not be confirmed. Refresh the device state before trying again.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void apply(event)} className="grid w-full gap-2">
      <label className="grid gap-1 text-sm">
        <span>
          {entity.name} brightness: {target}%
        </span>
        <input
          type="range"
          min={1}
          max={100}
          step={1}
          value={target}
          onChange={(event) => setDraft(event.currentTarget.valueAsNumber)}
          disabled={busy}
          className="w-full accent-amber-200"
        />
      </label>
      <p className="text-sm">
        {entity.state === 'off'
          ? 'Off. Applying a level turns the light on.'
          : current == null
            ? 'No brightness reading from the light.'
            : `${demo ? 'Sample' : 'Reported'}: ${current}%`}
      </p>
      <button type="submit" disabled={busy} className="justify-self-start">
        {pending ? 'Applying…' : 'Apply brightness'}
      </button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </form>
  );
}
