import { useState } from 'react';
import {
  forgetHouseholdFact,
  getHouseholdOverview,
  setHouseholdMemoryConsent,
  type HouseholdProfile,
  type HouseholdOverview,
} from '../api';

import { factLabels } from '../householdRecall';

export default function HouseholdMemory({
  profile,
  owner,
  onChange,
}: {
  profile: HouseholdProfile;
  owner: boolean;
  onChange: (profile: HouseholdProfile) => void;
}) {
  const [overview, setOverview] = useState<HouseholdOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<void>) {
    setNotice('');
    setBusy(true);
    try {
      await action();
    } catch {
      setNotice(
        'That change couldn’t be completed. Check that you’re still unlocked.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="personal-memory">
      <h3 id="personal-memory">Your memories</h3>
      <p>
        Useful facts from things you say directly to Mirrage can be saved on
        this device. The verified household owner can review them. Background
        speech and full conversations aren’t saved.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const result = await setHouseholdMemoryConsent(!profile.enabled);
            onChange(result);
            setOverview(null);
            setNotice(
              result.enabled
                ? 'Automatic memory is on.'
                : 'New facts won’t be saved. Remove old facts below.',
            );
          })
        }
      >
        {profile.enabled ? 'Pause automatic memory' : 'Allow automatic memory'}
      </button>
      {profile.facts.length ? (
        <dl>
          {profile.facts.map(({ key, value }) => (
            <div key={key}>
              <dt>{factLabels[key] ?? key}</dt>
              <dd>
                {value}{' '}
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Forget ${factLabels[key] ?? key}`}
                  onClick={() =>
                    void run(async () => {
                      onChange(await forgetHouseholdFact(key));
                      setOverview(null);
                      setNotice('Forgotten.');
                    })
                  }
                >
                  Forget
                </button>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>No facts saved yet.</p>
      )}
      {owner && (
        <section aria-labelledby="household-review">
          <h3 id="household-review">Owner review</h3>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => setOverview(await getHouseholdOverview()))
            }
          >
            Review household activity
          </button>
          {overview && (
            <>
              <button type="button" onClick={() => setOverview(null)}>
                Hide household activity
              </button>
              {overview.profiles.map((member) => (
                <div key={member.user_id}>
                  <h4>
                    {member.display_name} · {member.role}
                  </h4>
                  <ul>
                    {member.facts.map(({ key, value }) => (
                      <li key={key}>
                        {factLabels[key] ?? key}: {value}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <h4>Recent activity</h4>
              <ul>
                {overview.activity.map(
                  (
                    { actor_user_id, subject_user_id, action, key, created_at },
                    index,
                  ) => {
                    const who =
                      overview.profiles.find(
                        ({ user_id }) => user_id === actor_user_id,
                      )?.display_name ?? 'Former profile';
                    const subject = overview.profiles.find(
                      ({ user_id }) => user_id === subject_user_id,
                    )?.display_name;
                    return (
                      <li key={`${created_at}-${index}`}>
                        {who}
                        {subject && subject !== who
                          ? ` → ${subject}`
                          : ''} · {action.replaceAll('_', ' ')}
                        {key ? ` · ${factLabels[key] ?? key}` : ''}
                      </li>
                    );
                  },
                )}
              </ul>
            </>
          )}
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
