import { useRef, useState } from 'react';
import {
  evaluateAmbientGreeting,
  newAmbientGreetingState,
} from '../ambientGreeting';

// Deliberately does not accept identity data, use a sensor, or change mirror settings.
export default function AmbientGreetingPreview() {
  const [optedIn, setOptedIn] = useState(false);
  const [silent, setSilent] = useState(false);
  const [occupied, setOccupied] = useState(false);
  const [message, setMessage] = useState('');
  const state = useRef(newAmbientGreetingState());

  function simulate(entered: boolean) {
    const now = new Date();
    const result = evaluateAmbientGreeting(
      state.current,
      {
        source: 'synthetic-preview',
        occupied: entered,
        observedAtMs: now.getTime(),
      },
      {
        optedIn,
        silent,
        source: 'synthetic-preview',
        nowMs: now.getTime(),
        localHour: now.getHours(),
      },
    );
    state.current = result.state;
    setOccupied(result.state.occupied);
    if (result.greeting) setMessage(result.greeting);
    else if (result.reason === 'silent')
      setMessage('Silent mode: no greeting.');
    else if (result.reason === 'cooldown')
      setMessage('No repeat greeting yet.');
    else setMessage('');
  }

  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          state.current = newAmbientGreetingState();
          setOptedIn(false);
          setSilent(false);
          setOccupied(false);
          setMessage('');
        }
      }}
    >
      <summary>Ambient greeting preview</summary>
      <p>
        Try a guest greeting with a simulated arrival. No sensor, camera or
        microphone is used.
      </p>
      <label>
        <input
          type="checkbox"
          checked={optedIn}
          onChange={(event) => {
            setOptedIn(event.target.checked);
            setMessage('');
          }}
        />{' '}
        Enable this preview
      </label>{' '}
      <label>
        <input
          type="checkbox"
          checked={silent}
          onChange={(event) => {
            setSilent(event.target.checked);
            setMessage('');
          }}
        />{' '}
        Silent mode
      </label>
      <p>
        <button
          type="button"
          disabled={!optedIn || occupied}
          onClick={() => simulate(true)}
        >
          Simulate arrival
        </button>{' '}
        <button
          type="button"
          disabled={!occupied}
          onClick={() => simulate(false)}
        >
          Simulate departure
        </button>
      </p>
      <p role="status">{message}</p>
    </details>
  );
}
