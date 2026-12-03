import { useEffect, useRef, useState } from 'react';
import {
  checkHouseholdFace,
  householdSalutation,
  normaliseGreetingName,
  validHouseholdDescriptor,
  type HouseholdFace,
} from '../householdFaceDecision';
import {
  clearHouseholdFaces,
  forgetHouseholdFace,
  listHouseholdFaces,
  saveHouseholdFace,
} from '../householdFaceStore';
import {
  describeLocalFace,
  loadLocalFaceRuntime,
  takeFaceFrame,
} from '../localFaceMatch';

type Action = 'introduce' | 'recognize';
export type HouseholdGreetingProps = {
  requested?: { action: Action; sequence: number };
  suggestedName?: string;
  manage?: boolean;
  onGreeting?: (line: string) => void;
};

type RememberedPerson = Pick<HouseholdFace, 'id' | 'name'>;
const GUEST = 'Welcome, Guest. How may I help?';

function explainCameraError(error: unknown): string {
  if (
    error instanceof DOMException &&
    ['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(
      error.name,
    )
  ) {
    return 'I couldn’t use the camera. Check its shutter, connection and browser permission, or continue as Guest.';
  }
  return error instanceof Error
    ? error.message
    : 'I couldn’t finish the camera check. You can still continue as Guest.';
}

/** Independent of profiles, auth, session issuance, device identity and private data. */
export default function HouseholdGreeting({
  requested,
  suggestedName,
  manage: canManage = false,
  onGreeting,
}: HouseholdGreetingProps = {}) {
  const [step, setStep] = useState<Action | 'manage' | null>(null);
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [roomGreetingConsent, setRoomGreetingConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [managementBusy, setManagementBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [message, setMessage] = useState('');
  const [people, setPeople] = useState<RememberedPerson[]>([]);
  const pending = useRef<AbortController | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const requestedSequence = useRef<number | undefined>(undefined);
  const currentStep = useRef<Action | 'manage' | null>(null);

  useEffect(() => {
    function stopWhenHidden() {
      if (!document.hidden || !pending.current) return;
      pending.current.abort();
      pending.current = null;
      setBusy(false);
      setConsent(false);
      setMessage('The camera check was cancelled when you left this page.');
    }
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      pending.current?.abort();
      pending.current = null;
      currentStep.current = null;
    };
  }, []);

  useEffect(() => {
    const sequence = requested?.sequence;
    const action = requested?.action;
    if (
      sequence === undefined ||
      !action ||
      sequence === requestedSequence.current
    )
      return;
    requestedSequence.current = sequence;
    pending.current?.abort();
    pending.current = null;
    if (details.current) details.current.open = true;
    currentStep.current = action;
    setStep(action);
    setRoomGreetingConsent(false);
    setBusy(false);
    setConfirmClear(false);
    setPeople([]);
    setConsent(false);
    setName(
      action === 'introduce' && suggestedName
        ? (normaliseGreetingName(suggestedName) ?? '')
        : '',
    );
    setMessage('');
  }, [requested?.action, requested?.sequence, suggestedName]);

  useEffect(() => {
    if (canManage || currentStep.current !== 'manage') return;
    currentStep.current = null;
    setStep(null);
    setPeople([]);
    setConfirmClear(false);
    setMessage('');
  }, [canManage]);

  function goTo(next: Action | 'manage' | null) {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    currentStep.current = next;
    setStep(next);
    setRoomGreetingConsent(false);
    setName('');
    setConsent(false);
    setConfirmClear(false);
    setMessage('');
    setPeople([]);
  }

  async function startCapture(action: Action) {
    if (
      pending.current ||
      !consent ||
      document.hidden ||
      currentStep.current !== action
    )
      return;
    const approvedName =
      action === 'introduce' ? normaliseGreetingName(name) : null;
    if (action === 'introduce' && !approvedName) {
      setMessage(
        'Please enter a first name or nickname of up to 30 letters and spaces.',
      );
      return;
    }
    const approvedRoomGreeting = action === 'introduce' && roomGreetingConsent;
    setRoomGreetingConsent(false);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setConsent(false);
    setMessage('Preparing a quick local camera check…');
    let probe: Float32Array | null = null;
    let saved: HouseholdFace[] = [];
    try {
      const runtime = await loadLocalFaceRuntime();
      if (controller.signal.aborted) return;
      setMessage('Please look towards the camera.');
      const frame = await takeFaceFrame(controller.signal);
      if (controller.signal.aborted) {
        frame.width = 0;
        frame.height = 0;
        return;
      }
      probe = await describeLocalFace(runtime, frame);
      if (controller.signal.aborted) return;
      if (!validHouseholdDescriptor(probe))
        throw new Error(
          'I couldn’t get a usable face template from that frame.',
        );
      if (action === 'introduce' && approvedName) {
        await saveHouseholdFace(approvedName, probe, controller.signal, {
          roomGreetingConsent: approvedRoomGreeting,
        });
        if (controller.signal.aborted) return;
        setName('');
        const line = `A pleasure, ${approvedName}. I'll know how to greet you next time.`;
        setMessage(line);
        onGreeting?.(line);
      } else {
        saved = await listHouseholdFaces();
        if (controller.signal.aborted) return;
        const match = checkHouseholdFace(probe, saved);
        const line =
          match.kind === 'known'
            ? `${householdSalutation(new Date().getHours())}, ${match.profile.name}. How may I help?`
            : 'How do you do? I don’t think we’ve met. What shall I call you? You can stay a guest, of course.';
        if (match.kind !== 'known') {
          // A completed check never supplies consent to enrol. Reset the form.
          currentStep.current = 'introduce';
          setStep('introduce');
          setName('');
          setConsent(false);
        }
        setMessage(line);
        onGreeting?.(line);
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(explainCameraError(error));
    } finally {
      probe?.fill(0);
      saved.forEach((profile) => profile.descriptor.fill(0));
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  async function loadPeople() {
    const stored = await listHouseholdFaces();
    try {
      if (currentStep.current === 'manage')
        setPeople(stored.map(({ id, name }) => ({ id, name })));
    } finally {
      stored.forEach((profile) => profile.descriptor.fill(0));
    }
  }

  async function manage() {
    if (!canManage || managementBusy) return;
    goTo('manage');
    setManagementBusy(true);
    try {
      await loadPeople();
    } catch (err) {
      if (currentStep.current === 'manage') setMessage(explainCameraError(err));
    } finally {
      setManagementBusy(false);
    }
  }

  async function remove(id: string | null) {
    if (!canManage || managementBusy || currentStep.current !== 'manage')
      return;
    setConfirmClear(false);
    setManagementBusy(true);
    try {
      if (id === null) await clearHouseholdFaces();
      else await forgetHouseholdFace(id);
      if (currentStep.current === 'manage') {
        await loadPeople();
        if (currentStep.current === 'manage')
          setMessage(
            id === null
              ? 'All introductions removed.'
              : 'Introduction removed.',
          );
      }
    } catch (err) {
      if (currentStep.current === 'manage') setMessage(explainCameraError(err));
    } finally {
      setManagementBusy(false);
    }
  }

  return (
    <details
      ref={details}
      onToggle={(event) => {
        if (!event.currentTarget.open) goTo(null);
      }}
    >
      <summary>Household greetings</summary>
      <p>
        Let me greet you by name. Entirely optional, and never used to unlock
        anything.
      </p>
      <p>
        <button
          type="button"
          disabled={managementBusy}
          onClick={() => goTo('introduce')}
        >
          Introduce yourself
        </button>{' '}
        <button
          type="button"
          disabled={managementBusy}
          onClick={() => goTo('recognize')}
        >
          Check who’s here
        </button>{' '}
        {canManage && (
          <>
            <button
              type="button"
              disabled={managementBusy}
              onClick={() => void manage()}
            >
              Manage introductions
            </button>{' '}
          </>
        )}
        <button
          type="button"
          disabled={managementBusy}
          onClick={() => {
            goTo(null);
            setMessage(GUEST);
            onGreeting?.(GUEST);
          }}
        >
          Continue as Guest
        </button>
      </p>
      {(step === 'introduce' || step === 'recognize') && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void startCapture(step);
          }}
        >
          {step === 'introduce' && (
            <label>
              What shall I call you?{' '}
              <input
                type="text"
                value={name}
                maxLength={30}
                required
                autoComplete="off"
                disabled={busy}
                onChange={(event) => {
                  setName(event.target.value);
                  setConsent(false);
                  setRoomGreetingConsent(false);
                }}
              />
            </label>
          )}
          <p>
            <label>
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(event) => setConsent(event.target.checked)}
              />{' '}
              {step === 'introduce'
                ? 'I agree to one camera frame and to this mirror saving my name and face template in this browser.'
                : 'I agree to one camera frame for a local match. No new template will be saved.'}
            </label>
          </p>
          {step === 'introduce' && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={roomGreetingConsent}
                  disabled={busy}
                  onChange={(event) =>
                    setRoomGreetingConsent(event.target.checked)
                  }
                />{' '}
                You may also recognise me by name when the visible Room mode is
                on. I can ask the owner to remove my greeting. This never
                unlocks a profile.
              </label>
            </p>
          )}
          <p>
            No picture or video is saved or sent. This is a standard webcam
            check, not infrared or an identity check.
          </p>
          <button
            type="submit"
            disabled={
              busy ||
              !consent ||
              (step === 'introduce' && !normaliseGreetingName(name))
            }
          >
            {step === 'introduce'
              ? 'Take one frame and save introduction'
              : 'Take one frame and check'}
          </button>{' '}
          {busy && (
            <button
              type="button"
              onClick={() => {
                pending.current?.abort();
                pending.current = null;
                setBusy(false);
                setMessage('Camera check cancelled.');
              }}
            >
              Cancel camera check
            </button>
          )}
        </form>
      )}
      {canManage && step === 'manage' && (
        <>
          {managementBusy ? (
            <p>Checking this mirror’s local introductions…</p>
          ) : people.length === 0 ? (
            <p>No introductions saved.</p>
          ) : (
            <ul>
              {people.map((profile) => (
                <li key={profile.id}>
                  {profile.name}{' '}
                  <button type="button" onClick={() => void remove(profile.id)}>
                    Forget {profile.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {people.length > 0 &&
            (confirmClear ? (
              <p>
                Remove every introduction from this browser?{' '}
                <button type="button" onClick={() => void remove(null)}>
                  Yes, remove all
                </button>{' '}
                <button type="button" onClick={() => setConfirmClear(false)}>
                  Keep introductions
                </button>
              </p>
            ) : (
              <button
                type="button"
                disabled={managementBusy}
                onClick={() => setConfirmClear(true)}
              >
                Forget all introductions
              </button>
            ))}
        </>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
