export interface PremiumPrivacyProps {
  mode: 'guest' | 'personal' | 'demo';
  onLock?: () => void;
}

const statusLabels: Record<PremiumPrivacyProps['mode'], string> = {
  guest: 'Guest view',
  personal: 'Personal view',
  demo: 'Demo mode',
};

export default function PremiumPrivacy({ mode, onLock }: PremiumPrivacyProps) {
  return (
    <div
      className="mirrage-privacy inline-flex flex-wrap items-center gap-2"
      data-privacy-mode={mode}
    >
      <span
        className="mirrage-privacy-status inline-flex min-h-8 items-center gap-2 rounded-full border border-white/15 bg-black/30 px-3 text-xs font-medium text-white/85"
        role="status"
      >
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${mode === 'personal' ? 'bg-amber-300' : 'bg-white/70'}`}
        />
        {statusLabels[mode]}
      </span>
      {mode === 'personal' && onLock && (
        <button
          className="mirrage-privacy-lock inline-flex min-h-11 items-center rounded-full border border-white/20 bg-black/40 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          onClick={onLock}
          type="button"
        >
          Lock display
        </button>
      )}
    </div>
  );
}
