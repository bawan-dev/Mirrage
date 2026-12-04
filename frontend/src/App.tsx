import { coreSightCommand } from './coreSightCommands';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';

import PhoneApproval from './components/PhoneApproval';
import PremiumPrivacy from './components/PremiumPrivacy';
import HouseholdGreeting from './components/HouseholdGreeting';
import RoomVision, { type RoomVisionHandle } from './components/RoomVision';
import HouseholdMemory from './components/HouseholdMemory';
import { factLabels, requestedFact } from './householdRecall';
import FaceRecognitionLab from './components/FaceRecognitionLab';
import LightBrightnessControl from './components/LightBrightnessControl';
import AmbientGreetingPreview from './components/AmbientGreetingPreview';
import { interpretAmbientCommand } from './ambientVoiceCommands';
import {
  localVoiceEnabled,
  LocalVoiceInput,
  type LocalVoiceEvent,
} from './localVoice';
import {
  approximateBrowserLocation,
  askLocalAssistant,
  findBenchLocation,
  getBenchWeather,
  getLocalNews,
  type LocalNews,
  initiallyUnsetWeather,
  readBenchLocation,
  saveBenchLocation,
  type BenchLocation,
} from './benchLocation';
import { stripAmbientAddress } from './ambientVoiceCommands';
import './mirror-ambient.css';

import {
  activateSmartHomeScene,
  answerRelationship,
  archiveSharedContext,
  claimMirrorUnlock,
  claimHouseholdHandoff,
  getHouseholdProfile,
  observeHouseholdTurn,
  type HouseholdProfile,
  localPasskeyStatus,
  registerLocalPasskey,
  unlockLocalPasskey,
  createHumanSession,
  fetchCoreSight,
  confirmCoreMemory,
  sendCoreTurn,
  type CoreMemoryProposal,
  setCoreSight,
  type CoreSightStatus,
  createRelationship,
  createSharedContext,
  disableIdentityUser,
  endHumanSession,
  getApprovals,
  getAuditEvents,
  getCalendarLoginUrl,
  getCalendarStatus,
  getCalendarToday,
  getCalendarUpcoming,
  getDailyContext,
  getHealthStatus,
  getIdentityDevices,
  getIdentityMe,
  getIdentityUsers,
  getMyProfile,
  getPresenceEventsUrl,
  getPresenceSettings,
  getPresenceStatus,
  getProactiveSummary,
  getProfileDirectory,
  getRelationships,
  getSmartHomeEntities,
  getSmartHomeSensors,
  getSmartHomeStatus,
  getSpotifyLoginUrl,
  getSpotifyPlayback,
  getSpotifyStatus,
  getSharedContext,
  getSystemStatus,
  getVoiceStatus,
  getWakeEngineStatus,
  getWeather,
  runSmartHomeEntityAction,
  runSpotifyAction,
  revokeTrustedDevice,
  revokeContextShare,
  sendAssistantMessage,
  sendPresenceTransition,
  sendWakeWordDetection,
  setHumanSessionToken,
  shareContext,
  setTrustedDeviceToken,
  startMirrorUnlock,
  updateMyProfile,
} from './api';
import { AgentWorkspace } from './components/AgentWorkspace';
import {
  routeAssistantCommand,
  type AssistantCommandRoute,
  type AssistantUiAction,
} from './intentRouting';
import { demoModeConfig, mirrorModeConfig, wakeWordConfig } from './config';
import {
  demoCalendarStatus,
  demoCalendarToday,
  demoCalendarUpcoming,
  demoDailyContext,
  demoHealthStatus,
  demoIdentityPrincipal,
  demoIdentityUsers,
  demoPresenceSettings,
  demoPresenceSnapshot,
  demoProactiveSummary,
  demoSmartHomeEntities,
  demoSmartHomeSensors,
  demoSmartHomeStatus,
  demoSpotifyPlayback,
  demoSpotifyStatus,
  demoSystemStatus,
  demoTrustedDevices,
  demoVoiceStatus,
  demoWakeEngineStatus,
  demoWeather,
} from './demoData';
import type {
  Approval,
  AssistantReply,
  AuditEvent,
  CalendarEvent,
  CalendarSchedule,
  CalendarStatus,
  DailyContext,
  HealthStatus,
  IdentityPrincipal,
  IdentityUser,
  PersonalizationProfile,
  PersonalizationProfileUpdate,
  PresenceSettings,
  PresenceSnapshot,
  PresenceState,
  PresenceTransition,
  ProactiveSummary,
  Relationship,
  SmartHomeEntitiesResponse,
  SmartHomeEntity,
  SmartHomeStatus,
  SpotifyPlayback,
  SpotifyStatus,
  SharedContextItem,
  SystemStatus,
  TrustedDevice,
  VoiceStatus,
  WakeEngineStatus,
  WeatherInfo,
  VisibleProfile,
} from './types';

type FocusView =
  | 'home'
  | 'weather'
  | 'assistant'
  | 'media'
  | 'calendar'
  | 'context'
  | 'smart-home'
  | 'identity'
  | 'profile'
  | 'agents';

const focusViewValues: FocusView[] = [
  'home',
  'weather',
  'assistant',
  'media',
  'calendar',
  'context',
  'smart-home',
  'identity',
  'profile',
  'agents',
];

interface BackendState {
  error: string | null;
  isLoading: boolean;
}

interface SpotifyUiState {
  actionMessage: string | null;
  error: string | null;
  isLoading: boolean;
}

interface CalendarUiState {
  error: string | null;
  isLoading: boolean;
}

interface ContextUiState {
  error: string | null;
  isLoading: boolean;
}

interface ProactiveUiState {
  error: string | null;
  isLoading: boolean;
}

interface SmartHomeUiState {
  actionMessage: string | null;
  error: string | null;
  isLoading: boolean;
}

interface IdentityUiState {
  error: string | null;
  isLoading: boolean;
  message: string | null;
}

interface RelationshipUiState {
  error: string | null;
  isLoading: boolean;
  message: string | null;
}

type AssistantOrbState =
  | 'error'
  | 'idle'
  | 'listening'
  | 'returning'
  | 'sleeping'
  | 'speaking'
  | 'thinking'
  | 'wake';

type MirrorInactivityLevel = 'active' | 'dimmed' | 'sleep';

interface MirrorStartupCheck {
  label: string;
  status: string;
  tone: 'checking' | 'offline' | 'online' | 'planned';
}

interface AssistantMessage {
  role: 'user' | 'assistant';
  text: string;
  meta?: string;
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  [index: number]: BrowserSpeechRecognitionAlternative | undefined;
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult | undefined;
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onaudiostart: (() => void) | null;
  onaudioend: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  abort: () => void;
  start: () => void;
  stop: () => void;
}

interface BrowserSpeechRecognitionConstructor {
  new (): BrowserSpeechRecognition;
}

const focusButtonBase =
  'ambient-focus-word text-left transition duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan';
const labelClass =
  'text-[0.72rem] font-bold uppercase tracking-[0.18em] text-cyan';
const focusPanelClass =
  'focus-panel animate-focus-in px-2 py-2 md:px-6 md:py-4';

function getInitialFocusView(): FocusView {
  const requestedView = new URLSearchParams(window.location.search).get('view');

  if (focusViewValues.includes(requestedView as FocusView)) {
    return requestedView as FocusView;
  }

  return 'home';
}

function formatStatus(value?: string): string {
  if (!value) {
    return 'Unknown';
  }

  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeWakePhrase(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function transcriptIncludesWakePhrase(transcript: string, wakePhrase: string) {
  const normalizedTranscript = normalizeWakePhrase(transcript);
  const normalizedWakePhrase = normalizeWakePhrase(wakePhrase);

  return Boolean(
    normalizedWakePhrase && normalizedTranscript.includes(normalizedWakePhrase),
  );
}

function mapPresenceStateToAssistantState(
  state: PresenceState | undefined,
  fallback: AssistantOrbState,
): AssistantOrbState {
  switch (state) {
    case 'sleeping':
      return 'sleeping';
    case 'wake_detected':
      return 'wake';
    case 'listening':
      return 'listening';
    case 'processing':
      return 'thinking';
    case 'speaking':
      return 'speaking';
    case 'returning_to_idle':
      return 'returning';
    case 'idle':
      return 'idle';
    default:
      return fallback;
  }
}

function getPresenceLabel(
  snapshot: PresenceSnapshot | null,
  fallback: string,
): string {
  if (!snapshot) {
    return fallback;
  }

  if (snapshot.state === 'idle' && snapshot.wake_word_enabled) {
    return `Say ${snapshot.wake_phrase}`;
  }

  return snapshot.message || formatStatus(snapshot.state);
}

function formatTemperature(weather: WeatherInfo | null): string {
  if (
    !weather ||
    weather.temperature_c == null ||
    weather.status !== 'online'
  ) {
    return '-- C';
  }

  return `${Math.round(weather.temperature_c)} C`;
}

function formatUpdated(value: string | null | undefined): string {
  if (!value) {
    return 'Not updated yet';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function formatDuration(milliseconds: number | null | undefined): string {
  if (milliseconds == null) {
    return '--:--';
  }

  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function formatCalendarEventTime(event: CalendarEvent): string {
  if (event.is_all_day) {
    return 'All day';
  }

  const parsed = new Date(event.start);
  if (Number.isNaN(parsed.getTime())) {
    return event.start;
  }

  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function formatCalendarEventDateTime(event: CalendarEvent): string {
  if (event.is_all_day) {
    const parsed = new Date(`${event.start}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return event.start;
    }

    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
    }).format(parsed);
  }

  const parsed = new Date(event.start);
  if (Number.isNaN(parsed.getTime())) {
    return event.start;
  }

  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
  }).format(parsed);
}

function summarizeCalendarToday(
  schedule: CalendarSchedule,
  status: CalendarStatus | null,
): string {
  if (!status?.configured || schedule.status === 'not_configured') {
    return 'Google Calendar is not configured yet. Add the Calendar OAuth credentials, then connect it from the calendar view.';
  }

  if (!schedule.authenticated || schedule.status === 'not_authenticated') {
    return 'Google Calendar is configured, but it is not connected yet. Open the calendar view and connect your account.';
  }

  if (schedule.events.length === 0) {
    return 'You do not have anything on your calendar today.';
  }

  const visibleEvents = schedule.events
    .slice(0, 3)
    .map((event) => `${formatCalendarEventTime(event)} ${event.title}`)
    .join('; ');
  const remaining = schedule.events.length - 3;

  return `You have ${schedule.events.length} event${
    schedule.events.length === 1 ? '' : 's'
  } today: ${visibleEvents}${remaining > 0 ? `; plus ${remaining} more.` : '.'}`;
}

function getSpeechRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  const speechWindow = window as Window & {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };

  return (
    speechWindow.SpeechRecognition ??
    speechWindow.webkitSpeechRecognition ??
    null
  );
}

function getVoiceErrorMessage(error: string): string {
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    return 'Microphone permission was blocked.';
  }

  if (error === 'no-speech') {
    return 'No speech was detected.';
  }

  if (error === 'audio-capture') {
    return 'No microphone was found.';
  }

  return `Speech recognition failed: ${error}.`;
}

export default function App() {
  const [activeView, setActiveView] = useState<FocusView>(() =>
    getInitialFocusView(),
  );
  const briefingOpener = useRef<HTMLElement | null>(null);
  const mirrorFocusSection = useRef<HTMLElement>(null);
  const mirrorLockedRef = useRef(false);
  const [mirrorLocked, setMirrorLocked] = useState(false);
  const [mirrorCode, setMirrorCode] = useState<{
    code: string;
    expiresAt: number;
  } | null>(null);
  const [mirrorSessionExpiry, setMirrorSessionExpiry] = useState(0);
  const [mirrorPairingBusy, setMirrorPairingBusy] = useState(false);
  const [passkeyRegistered, setPasskeyRegistered] = useState(false);
  const [ownerLaunch, setOwnerLaunch] = useState(false);
  const startupHelloAttempted = useRef(false);
  const helloUnlockBusy = useRef(false);
  const [mirrorPairingMessage, setMirrorPairingMessage] = useState('');
  const householdEnabled =
    localVoiceEnabled && import.meta.env.VITE_MIRRAGE_HOUSEHOLD === 'true';
  const [householdOpen, setHouseholdOpen] = useState(false);
  const [roomVisionOpen, setRoomVisionOpen] = useState(false);
  const roomVision = useRef<RoomVisionHandle>(null);
  const [householdProfile, setHouseholdProfile] =
    useState<HouseholdProfile | null>(null);
  const [greetingRequest, setGreetingRequest] = useState<{
    action: 'introduce' | 'recognize';
    sequence: number;
  }>();
  const [greetingName, setGreetingName] = useState('');
  const greetingSequence = useRef(0);
  const householdActionRevision = useRef(0);
  const [mirrorDeviceSetup, setMirrorDeviceSetup] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const localInputRef = useRef<LocalVoiceInput | null>(null);
  const [localMicWantsOn, setLocalMicWantsOn] = useState(
    localVoiceEnabled && import.meta.env.VITE_MIRRAGE_CORE !== 'true',
  );
  const [localMicStatus, setLocalMicStatus] = useState<
    'starting' | 'gesture' | 'ready' | 'error'
  >('starting');
  const voiceCapturePendingRef = useRef(false);
  const voiceCaptureGenerationRef = useRef(0);
  const assistantSessionGenerationRef = useRef(0);
  const coreConversationId = useRef<string | null>(null);
  const [coreMemoryProposal, setCoreMemoryProposal] =
    useState<CoreMemoryProposal | null>(null);
  const wakeRecognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const handledWakeSequenceRef = useRef<number | null>(null);
  const inactivityDimTimerRef = useRef<number | null>(null);
  const inactivitySleepTimerRef = useRef<number | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const isDemoMode = demoModeConfig.enabled;
  const coreSightEnabled =
    !isDemoMode && import.meta.env.VITE_MIRRAGE_CORE === 'true';
  const [sightStatus, setSightStatus] = useState<CoreSightStatus | null>(null);
  const [sightChanging, setSightChanging] = useState(false);
  const [sightConsentOpen, setSightConsentOpen] = useState(false);
  const sightRevision = useRef(0);
  const isMirrorMode = mirrorModeConfig.enabled;
  const [mirrorInactivityLevel, setMirrorInactivityLevel] =
    useState<MirrorInactivityLevel>('active');
  const [mirrorControlsOpen, setMirrorControlsOpen] = useState(false);
  const [ambientFeedback, setAmbientFeedback] = useState('');
  const [localNews, setLocalNews] = useState<LocalNews | null>(null);
  const ambientFeedbackTimeout = useRef<number | null>(null);
  const [healthStatus, setHealthStatus] = useState<HealthStatus | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [presenceSnapshot, setPresenceSnapshot] =
    useState<PresenceSnapshot | null>(null);
  const [presenceSettings, setPresenceSettings] =
    useState<PresenceSettings | null>(null);
  const [wakeEngineStatus, setWakeEngineStatus] =
    useState<WakeEngineStatus | null>(null);
  const [presenceConnected, setPresenceConnected] = useState(false);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [pendingWakeSequence, setPendingWakeSequence] = useState<number | null>(
    null,
  );
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const locationConversation = useRef<{
    candidate?: BenchLocation;
    until: number;
  } | null>(null);
  const locationLookupBusy = useRef(false);
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatus | null>(
    null,
  );
  const [calendarToday, setCalendarToday] = useState<CalendarSchedule | null>(
    null,
  );
  const [calendarUpcoming, setCalendarUpcoming] =
    useState<CalendarSchedule | null>(null);
  const [dailyContext, setDailyContext] = useState<DailyContext | null>(null);
  const [proactiveSummary, setProactiveSummary] =
    useState<ProactiveSummary | null>(null);
  const [smartHomeStatus, setSmartHomeStatus] =
    useState<SmartHomeStatus | null>(null);
  const [smartHomeEntities, setSmartHomeEntities] =
    useState<SmartHomeEntitiesResponse | null>(null);
  const [smartHomeSensors, setSmartHomeSensors] =
    useState<SmartHomeEntitiesResponse | null>(null);
  const [identityPrincipal, setIdentityPrincipal] =
    useState<IdentityPrincipal | null>(null);
  const personalMirror =
    !mirrorLocked &&
    identityPrincipal?.device_type === 'mirror' &&
    identityPrincipal.human_session_active &&
    mirrorSessionExpiry > now.getTime();
  const canManageSight =
    coreSightEnabled && personalMirror && identityPrincipal?.role === 'owner';
  const sightDeviceId =
    coreSightEnabled && identityPrincipal?.device_type === 'mirror'
      ? identityPrincipal.device_id
      : null;

  useEffect(() => {
    if (!sightDeviceId) return;
    let current = true;
    const refresh = () => {
      if (document.hidden) return;
      const revision = sightRevision.current;
      void fetchCoreSight()
        .then((status) => {
          if (current && revision === sightRevision.current)
            setSightStatus(status);
        })
        .catch(() => {
          if (current && revision === sightRevision.current)
            setSightStatus(null);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [sightDeviceId]);

  const privateFocusAllowed = !isMirrorMode || isDemoMode || personalMirror;
  const [identityUsers, setIdentityUsers] = useState<IdentityUser[]>([]);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<Approval[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [identityTokenDraft, setIdentityTokenDraft] = useState('');
  const [identitySessionVersion, setIdentitySessionVersion] = useState(0);
  const [profile, setProfile] = useState<PersonalizationProfile | null>(null);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [sharedContext, setSharedContext] = useState<SharedContextItem[]>([]);
  const [profileDirectory, setProfileDirectory] = useState<VisibleProfile[]>(
    [],
  );
  const [relationshipState, setRelationshipState] =
    useState<RelationshipUiState>({
      error: null,
      isLoading: false,
      message: null,
    });
  const [spotifyStatus, setSpotifyStatus] = useState<SpotifyStatus | null>(
    null,
  );
  const [spotifyPlayback, setSpotifyPlayback] =
    useState<SpotifyPlayback | null>(null);
  const [backendState, setBackendState] = useState<BackendState>({
    error: null,
    isLoading: true,
  });
  const [spotifyState, setSpotifyState] = useState<SpotifyUiState>({
    actionMessage: null,
    error: null,
    isLoading: true,
  });
  const [calendarState, setCalendarState] = useState<CalendarUiState>({
    error: null,
    isLoading: true,
  });
  const [contextState, setContextState] = useState<ContextUiState>({
    error: null,
    isLoading: true,
  });
  const [proactiveState, setProactiveState] = useState<ProactiveUiState>({
    error: null,
    isLoading: true,
  });
  const [smartHomeState, setSmartHomeState] = useState<SmartHomeUiState>({
    actionMessage: null,
    error: null,
    isLoading: true,
  });
  const [identityState, setIdentityState] = useState<IdentityUiState>({
    error: null,
    isLoading: true,
    message: null,
  });
  const [draft, setDraft] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [assistantProvider, setAssistantProvider] = useState<string | null>(
    null,
  );
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceAudioActive, setVoiceAudioActive] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceInterimTranscript, setVoiceInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [microphoneReady, setMicrophoneReady] = useState(false);
  const speechRequestRef = useRef(0);
  const localSpeechRef = useRef<WebSocket | null>(null);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [ttsMuted, setTtsMuted] = useState(false);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);
  const [ttsVoices, setTtsVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [ttsVoiceURI, setTtsVoiceURI] = useState('');
  const ttsMutedRef = useRef(false);
  const ttsSupportedRef = useRef(false);
  const ttsVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const ttsVoiceURIRef = useRef('');
  const [assistantMessages, setAssistantMessages] = useState<
    AssistantMessage[]
  >([
    {
      role: 'assistant',
      text: 'Assistant route is ready. Real responses depend on the configured provider.',
      meta: 'Provider status appears after the first message.',
    },
  ]);

  const refreshIdentity = useCallback(async () => {
    setIdentityState((current) => ({
      ...current,
      error: null,
      isLoading: true,
    }));

    if (isDemoMode) {
      setIdentityPrincipal(demoIdentityPrincipal);
      setIdentityUsers(demoIdentityUsers);
      setTrustedDevices(demoTrustedDevices);
      setPendingApprovals([]);
      setAuditEvents([]);
      setIdentityState({
        error: null,
        isLoading: false,
        message: 'Showing isolated sample identity data.',
      });
      return;
    }

    try {
      const principal = await getIdentityMe();
      setIdentityPrincipal(principal);

      if (principal.role === 'owner') {
        const [users, devices, approvals, audit] = await Promise.all([
          getIdentityUsers(),
          getIdentityDevices(),
          getApprovals(),
          getAuditEvents(),
        ]);
        setIdentityUsers(users);
        setTrustedDevices(devices);
        setPendingApprovals(approvals.items);
        setAuditEvents(audit.items);
      } else {
        setIdentityUsers([]);
        setTrustedDevices([]);
        setPendingApprovals([]);
        setAuditEvents([]);
      }

      setIdentityState({
        error: null,
        isLoading: false,
        message: null,
      });
    } catch {
      setIdentityPrincipal(null);
      setIdentityUsers([]);
      setTrustedDevices([]);
      setPendingApprovals([]);
      setAuditEvents([]);
      setIdentityState({
        error: 'Enter a trusted-device token for this browser session.',
        isLoading: false,
        message: null,
      });
    }
  }, [isDemoMode]);

  const refreshPersonalization = useCallback(async () => {
    if (!identityPrincipal) {
      setProfile(null);
      setRelationships([]);
      setSharedContext([]);
      setProfileDirectory([]);
      return;
    }

    setRelationshipState((current) => ({
      ...current,
      error: null,
      isLoading: true,
    }));

    if (isDemoMode) {
      setProfile({
        user_id: 'demo-owner',
        preferred_display_name: 'Sample Owner',
        preferred_language: 'en-GB',
        response_tone: 'neutral',
        response_length: 'concise',
        greeting_style: 'minimal',
        humour: 'off',
        proactivity: 'low',
        quiet_hours_start: '22:00',
        quiet_hours_end: '07:00',
        time_zone: 'Europe/London',
        spoken_announcements: false,
        personalized_greeting: true,
        cloud_personalization_opt_in: false,
        visibility: {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      setRelationships([]);
      setSharedContext([]);
      setProfileDirectory([]);
      setRelationshipState({
        error: null,
        isLoading: false,
        message: 'Showing isolated sample preferences.',
      });
      return;
    }

    try {
      const [nextProfile, relationshipResult, contextResult, directory] =
        await Promise.all([
          getMyProfile(),
          getRelationships(),
          getSharedContext(),
          getProfileDirectory(),
        ]);
      setProfile(nextProfile);
      setRelationships(relationshipResult.items);
      setSharedContext(contextResult.items);
      setProfileDirectory(directory);
      setRelationshipState({
        error: null,
        isLoading: false,
        message: null,
      });
    } catch {
      setProfile(null);
      setRelationships([]);
      setSharedContext([]);
      setProfileDirectory([]);
      setRelationshipState({
        error: identityPrincipal.human_session_active
          ? 'Personalization data could not be loaded.'
          : 'Activate a temporary human session before opening private preferences.',
        isLoading: false,
        message: null,
      });
    }
  }, [identityPrincipal, isDemoMode]);

  const reportPresenceTransition = useCallback(
    async (transition: PresenceTransition) => {
      if (isDemoMode) {
        setPresenceSnapshot((current) => ({
          ...demoPresenceSnapshot,
          ...current,
          ...transition,
          event: transition.event ?? 'demo_presence_transition',
          message: transition.message ?? 'Demo presence transition.',
          previous_state: current?.state ?? demoPresenceSnapshot.state,
          sequence: (current?.sequence ?? demoPresenceSnapshot.sequence) + 1,
          source: transition.source ?? 'demo',
          state: transition.state,
          updated_at: new Date().toISOString(),
        }));
        setPresenceError(null);
        return;
      }

      try {
        const snapshot = await sendPresenceTransition({
          source: 'frontend',
          ...transition,
        });
        setPresenceSnapshot(snapshot);
        setPresenceError(null);
      } catch {
        setPresenceError('Presence service unavailable');
      }
    },
    [isDemoMode],
  );

  const clearMirrorInactivityTimers = useCallback(() => {
    if (inactivityDimTimerRef.current !== null) {
      window.clearTimeout(inactivityDimTimerRef.current);
      inactivityDimTimerRef.current = null;
    }

    if (inactivitySleepTimerRef.current !== null) {
      window.clearTimeout(inactivitySleepTimerRef.current);
      inactivitySleepTimerRef.current = null;
    }
  }, []);

  const registerMirrorActivity = useCallback(() => {
    if (!isMirrorMode) {
      return;
    }

    clearMirrorInactivityTimers();
    setMirrorInactivityLevel('active');

    inactivityDimTimerRef.current = window.setTimeout(() => {
      setMirrorInactivityLevel('dimmed');
    }, mirrorModeConfig.dimTimeoutMs);

    inactivitySleepTimerRef.current = window.setTimeout(() => {
      setActiveView('home');
      setMirrorControlsOpen(false);
      setAmbientFeedback('');
      setMirrorInactivityLevel('sleep');
      void reportPresenceTransition({
        state: 'sleeping',
        event: 'mirror_inactivity_sleep',
        message: 'Mirror is sleeping after inactivity.',
      });
    }, mirrorModeConfig.sleepTimeoutMs);
  }, [clearMirrorInactivityTimers, isMirrorMode, reportPresenceTransition]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void refreshIdentity();
  }, [identitySessionVersion, refreshIdentity]);

  useEffect(() => {
    if (activeView === 'profile') {
      void refreshPersonalization();
    }
  }, [activeView, identitySessionVersion, refreshPersonalization]);

  useEffect(() => {
    if (
      isMirrorMode &&
      (['identity', 'profile', 'agents'].includes(activeView) ||
        (!privateFocusAllowed &&
          !['home', 'weather', 'context'].includes(activeView)))
    ) {
      setActiveView('home');
    }
  }, [activeView, isMirrorMode, privateFocusAllowed]);

  useEffect(() => {
    if (!isMirrorMode) {
      clearMirrorInactivityTimers();
      setMirrorInactivityLevel('active');
      return;
    }

    const activityEvents = [
      'click',
      'keydown',
      'mousemove',
      'pointerdown',
      'touchstart',
      'wheel',
    ] as const;

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, registerMirrorActivity, {
        passive: true,
      });
    });
    registerMirrorActivity();

    return () => {
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, registerMirrorActivity);
      });
      clearMirrorInactivityTimers();
    };
  }, [clearMirrorInactivityTimers, isMirrorMode, registerMirrorActivity]);

  useEffect(() => {
    setVoiceSupported(
      !demoModeConfig.enabled &&
        (localVoiceEnabled || getSpeechRecognitionConstructor() !== null),
    );

    return () => {
      recognitionRef.current?.abort();
      wakeRecognitionRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (
      isDemoMode ||
      localVoiceEnabled ||
      !privateFocusAllowed ||
      !wakeWordConfig.browserListenerEnabled ||
      !SpeechRecognition ||
      !presenceSettings?.wake_word_enabled
    ) {
      wakeRecognitionRef.current?.abort();
      wakeRecognitionRef.current = null;
      return;
    }

    let shouldRestart = true;
    const wakePhrase = presenceSettings.wake_phrase;
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-GB';

    recognition.onresult = (event) => {
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index += 1
      ) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript.trim();

        if (!result?.isFinal || !transcript) {
          continue;
        }

        if (transcriptIncludesWakePhrase(transcript, wakePhrase)) {
          void sendWakeWordDetection(
            wakePhrase,
            'experimental_browser_listener',
          )
            .then((snapshot) => {
              setPresenceSnapshot(snapshot);
              setPendingWakeSequence(snapshot.sequence);
            })
            .catch(() => {
              setPresenceError(
                'Wake phrase was heard, but the backend rejected it.',
              );
            });
        }
      }
    };

    recognition.onerror = (event) => {
      setPresenceError(
        `Wake listener error: ${getVoiceErrorMessage(event.error)}`,
      );
    };

    recognition.onend = () => {
      wakeRecognitionRef.current = null;

      if (shouldRestart && !mirrorLockedRef.current) {
        window.setTimeout(() => {
          if (!shouldRestart || mirrorLockedRef.current) return;
          try {
            recognition.start();
            wakeRecognitionRef.current = recognition;
          } catch {
            setPresenceError('Wake listener could not restart.');
          }
        }, 700);
      }
    };

    try {
      recognition.start();
      wakeRecognitionRef.current = recognition;
      setPresenceError(null);
    } catch {
      setPresenceError('Wake listener could not start.');
    }

    return () => {
      shouldRestart = false;
      recognition.abort();
      wakeRecognitionRef.current = null;
    };
  }, [
    isDemoMode,
    presenceSettings?.wake_phrase,
    presenceSettings?.wake_word_enabled,
    privateFocusAllowed,
  ]);

  useEffect(() => {
    if (demoModeConfig.enabled) return;
    if (localVoiceEnabled) {
      ttsSupportedRef.current = true;
      setTtsSupported(true);
      const close = () => localSpeechRef.current?.close();
      window.addEventListener('pagehide', close);
      return () => {
        close();
        window.removeEventListener('pagehide', close);
      };
    }
    if (
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setTtsSupported(false);
      return;
    }

    const synthesis = window.speechSynthesis;

    function loadSpeechVoices() {
      const availableVoices = synthesis.getVoices();

      ttsVoicesRef.current = availableVoices;
      setTtsVoices(availableVoices);
    }

    ttsSupportedRef.current = true;
    setTtsSupported(true);
    loadSpeechVoices();
    synthesis.addEventListener('voiceschanged', loadSpeechVoices);

    return () => {
      speechRequestRef.current += 1;
      synthesis.cancel();
      synthesis.removeEventListener('voiceschanged', loadSpeechVoices);
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setActiveView('home');
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const savedLocation = readBenchLocation();
    if (!localVoiceEnabled || (savedLocation && !savedLocation.automatic))
      return;
    let active = true;
    const timer = window.setTimeout(() => {
      void approximateBrowserLocation()
        .then(async (location) => {
          const saved = readBenchLocation();
          if (!active || !location || (saved && !saved.automatic)) return;
          saveBenchLocation(location);
          const current = await getBenchWeather(location);
          if (active && readBenchLocation()?.label === location.label)
            setWeather(current);
        })
        .catch(() => undefined);
    }, 2200); // Let the browser show the microphone prompt first.
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let isActive = true;

    async function loadBackendStatus() {
      if (isDemoMode) {
        setHealthStatus(demoHealthStatus);
        setSystemStatus(demoSystemStatus);
        setVoiceStatus(demoVoiceStatus);
        setWeather(demoWeather);
        setBackendState({ error: null, isLoading: false });
        return;
      }

      try {
        const [health, system, voice, currentWeather] = await Promise.all([
          getHealthStatus(),
          getSystemStatus(),
          getVoiceStatus(),
          localVoiceEnabled
            ? getBenchWeather(readBenchLocation()).catch(initiallyUnsetWeather)
            : getWeather(),
        ]);

        if (!isActive) {
          return;
        }

        setHealthStatus(health);
        setSystemStatus(system);
        setVoiceStatus(voice);
        setWeather((existing) => existing ?? currentWeather);
        setBackendState({ error: null, isLoading: false });
      } catch {
        if (!isActive) {
          return;
        }

        setBackendState({
          error: 'Backend unavailable',
          isLoading: false,
        });
      }
    }

    loadBackendStatus();

    return () => {
      isActive = false;
    };
  }, [isDemoMode]);

  useEffect(() => {
    let isActive = true;

    async function loadPresence() {
      if (isDemoMode) {
        setPresenceSnapshot(demoPresenceSnapshot);
        setPresenceSettings(demoPresenceSettings);
        setWakeEngineStatus(demoWakeEngineStatus);
        setPresenceConnected(true);
        setPresenceError(null);
        return;
      }

      try {
        const [snapshot, settings, wakeEngine] = await Promise.all([
          getPresenceStatus(),
          getPresenceSettings(),
          getWakeEngineStatus(),
        ]);

        if (!isActive) {
          return;
        }

        setPresenceSnapshot(snapshot);
        setPresenceSettings(settings);
        setWakeEngineStatus(wakeEngine);
        setPresenceError(null);
      } catch {
        if (!isActive) {
          return;
        }

        setPresenceError('Presence service unavailable');
      }
    }

    loadPresence();

    if (isDemoMode) {
      return () => {
        isActive = false;
      };
    }

    const events = new EventSource(getPresenceEventsUrl());

    events.addEventListener('presence', (event) => {
      const snapshot = JSON.parse(
        (event as MessageEvent<string>).data,
      ) as PresenceSnapshot;

      setPresenceSnapshot(snapshot);
      setPresenceConnected(true);
      setPresenceError(null);

      if (snapshot.state === 'wake_detected') {
        setPendingWakeSequence(snapshot.sequence);
      }
    });

    events.onerror = () => {
      setPresenceConnected(false);
      setPresenceError('Presence event stream disconnected');
    };

    return () => {
      isActive = false;
      events.close();
    };
  }, [isDemoMode]);

  useEffect(() => {
    let isActive = true;

    async function loadSpotify() {
      if (isDemoMode) {
        setSpotifyStatus(demoSpotifyStatus);
        setSpotifyPlayback(demoSpotifyPlayback);
        setSpotifyState({
          actionMessage: null,
          error: null,
          isLoading: false,
        });
        return;
      }

      try {
        const [status, playback] = await Promise.all([
          getSpotifyStatus(),
          getSpotifyPlayback(),
        ]);

        if (!isActive) {
          return;
        }

        setSpotifyStatus(status);
        setSpotifyPlayback(playback);
        setSpotifyState({
          actionMessage: null,
          error: null,
          isLoading: false,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setSpotifyState({
          actionMessage: null,
          error: 'Spotify API unavailable',
          isLoading: false,
        });
      }
    }

    loadSpotify();

    return () => {
      isActive = false;
    };
  }, [identitySessionVersion, isDemoMode]);

  useEffect(() => {
    let isActive = true;

    async function loadCalendar() {
      if (isDemoMode) {
        setCalendarStatus(demoCalendarStatus);
        setCalendarToday(demoCalendarToday);
        setCalendarUpcoming(demoCalendarUpcoming);
        setCalendarState({
          error: null,
          isLoading: false,
        });
        return;
      }

      try {
        const [status, today, upcoming] = await Promise.all([
          getCalendarStatus(),
          getCalendarToday(),
          getCalendarUpcoming(),
        ]);

        if (!isActive) {
          return;
        }

        setCalendarStatus(status);
        setCalendarToday(today);
        setCalendarUpcoming(upcoming);
        setCalendarState({
          error: null,
          isLoading: false,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setCalendarState({
          error: 'Calendar API unavailable',
          isLoading: false,
        });
      }
    }

    loadCalendar();

    return () => {
      isActive = false;
    };
  }, [identitySessionVersion, isDemoMode]);

  useEffect(() => {
    let isActive = true;

    async function loadContext() {
      if (isDemoMode) {
        setDailyContext(demoDailyContext);
        setContextState({
          error: null,
          isLoading: false,
        });
        return;
      }

      try {
        const context = await getDailyContext();

        if (!isActive) {
          return;
        }

        setDailyContext(context);
        setContextState({
          error: null,
          isLoading: false,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setContextState({
          error: 'Context API unavailable',
          isLoading: false,
        });
      }
    }

    loadContext();

    return () => {
      isActive = false;
    };
  }, [identitySessionVersion, isDemoMode]);

  useEffect(() => {
    let isActive = true;

    async function loadProactiveSummary() {
      if (isDemoMode) {
        setProactiveSummary(demoProactiveSummary);
        setProactiveState({
          error: null,
          isLoading: false,
        });
        return;
      }

      try {
        const summary = await getProactiveSummary();

        if (!isActive) {
          return;
        }

        setProactiveSummary(summary);
        setProactiveState({
          error: null,
          isLoading: false,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setProactiveState({
          error: 'Proactive summary unavailable',
          isLoading: false,
        });
      }
    }

    loadProactiveSummary();

    return () => {
      isActive = false;
    };
  }, [identitySessionVersion, isDemoMode]);

  useEffect(() => {
    let isActive = true;

    async function loadSmartHome() {
      if (isDemoMode) {
        setSmartHomeStatus(demoSmartHomeStatus);
        setSmartHomeEntities(demoSmartHomeEntities);
        setSmartHomeSensors(demoSmartHomeSensors);
        setSmartHomeState({
          actionMessage: null,
          error: null,
          isLoading: false,
        });
        return;
      }

      try {
        const [status, entities, sensors] = await Promise.all([
          getSmartHomeStatus(),
          getSmartHomeEntities(),
          getSmartHomeSensors(),
        ]);

        if (!isActive) {
          return;
        }

        setSmartHomeStatus(status);
        setSmartHomeEntities(entities);
        setSmartHomeSensors(sensors);
        setSmartHomeState({
          actionMessage: null,
          error: null,
          isLoading: false,
        });
      } catch {
        if (!isActive) {
          return;
        }

        setSmartHomeState({
          actionMessage: null,
          error: 'Smart home API unavailable',
          isLoading: false,
        });
      }
    }

    loadSmartHome();

    return () => {
      isActive = false;
    };
  }, [identitySessionVersion, isDemoMode]);

  const currentTime = useMemo(
    () =>
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(now),
    [now],
  );

  const currentDate = useMemo(
    () =>
      new Intl.DateTimeFormat('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(now),
    [now],
  );

  const backendLabel = useMemo(() => {
    if (backendState.isLoading) {
      return 'Checking backend';
    }

    if (backendState.error) {
      return 'Backend offline';
    }

    return `Backend ${formatStatus(healthStatus?.status)}`;
  }, [backendState.error, backendState.isLoading, healthStatus]);

  const weatherSummary = useMemo(() => {
    if (backendState.isLoading) {
      return 'Reading weather';
    }

    if (backendState.error || !weather || weather.status !== 'online') {
      return 'Weather unavailable';
    }

    return `${weather.condition}. ${weather.location}.`;
  }, [backendState.error, backendState.isLoading, weather]);

  const calendarSummary = useMemo(() => {
    if (calendarState.isLoading) {
      return 'Checking schedule';
    }

    if (calendarState.error) {
      return 'Calendar unavailable';
    }

    if (!calendarStatus?.configured) {
      return 'Setup needed';
    }

    if (!calendarStatus.authenticated) {
      return 'Connect Google Calendar';
    }

    const eventCount = calendarToday?.events.length ?? 0;
    if (eventCount === 0) {
      return 'No events today';
    }

    return `${eventCount} event${eventCount === 1 ? '' : 's'} today`;
  }, [
    calendarState.error,
    calendarState.isLoading,
    calendarStatus,
    calendarToday,
  ]);

  const contextSummary = useMemo(() => {
    if (contextState.isLoading) {
      return 'Building daily context';
    }

    if (contextState.error || !dailyContext) {
      return 'Context unavailable';
    }

    const suggestion = dailyContext.suggested_focus[0];
    if (suggestion) {
      return suggestion.title;
    }

    return dailyContext.message;
  }, [contextState.error, contextState.isLoading, dailyContext]);

  const smartHomeSummary = useMemo(() => {
    if (smartHomeState.isLoading) {
      return 'Checking smart home';
    }

    if (smartHomeState.error || !smartHomeStatus) {
      return 'Smart home unavailable';
    }

    if (!smartHomeStatus.enabled) {
      return 'Smart home disabled';
    }

    if (!smartHomeStatus.configured) {
      return 'Home Assistant setup needed';
    }

    if (smartHomeStatus.connection_status !== 'connected') {
      return formatStatus(smartHomeStatus.connection_status);
    }

    return `${smartHomeStatus.entity_count} home item${
      smartHomeStatus.entity_count === 1 ? '' : 's'
    }`;
  }, [smartHomeState.error, smartHomeState.isLoading, smartHomeStatus]);

  const proactiveNudge = useMemo(() => {
    if (proactiveState.isLoading) {
      return 'Reading the day';
    }

    if (proactiveState.error || !proactiveSummary) {
      return contextSummary;
    }

    if (proactiveSummary.priority === 'none') {
      return proactiveSummary.message;
    }

    return `${proactiveSummary.headline}. ${proactiveSummary.message}`;
  }, [
    contextSummary,
    proactiveState.error,
    proactiveState.isLoading,
    proactiveSummary,
  ]);

  const localAssistantState: AssistantOrbState = voiceListening
    ? 'listening'
    : assistantBusy
      ? 'thinking'
      : ttsSpeaking
        ? 'speaking'
        : assistantError || voiceError || backendState.error
          ? 'error'
          : 'idle';
  const assistantOrbState = mapPresenceStateToAssistantState(
    presenceSnapshot?.state,
    localAssistantState,
  );
  const voiceLabel = presenceSnapshot
    ? getPresenceLabel(presenceSnapshot, 'Voice ready')
    : voiceListening
      ? 'Listening now'
      : voiceSupported
        ? 'Voice ready'
        : voiceStatus?.listening
          ? 'Listening'
          : 'Voice planned';
  const presenceDetail = presenceSnapshot
    ? `${formatStatus(presenceSnapshot.state)} / ${presenceConnected ? 'event stream online' : 'snapshot only'}`
    : (presenceError ?? 'Presence service connecting');
  const systemLabel = backendState.error
    ? 'System offline'
    : formatStatus(systemStatus?.status);
  const mirrorStartupChecks = useMemo<MirrorStartupCheck[]>(
    () => [
      {
        label: 'Backend',
        status: backendLabel,
        tone: backendState.isLoading
          ? 'checking'
          : backendState.error
            ? 'offline'
            : 'online',
      },
      {
        label: 'Weather',
        status: weatherSummary,
        tone: backendState.isLoading
          ? 'checking'
          : weather?.status === 'online'
            ? 'online'
            : 'offline',
      },
      {
        label: 'Voice',
        status: voiceLabel,
        tone: voiceSupported || voiceStatus?.listening ? 'online' : 'planned',
      },
      {
        label: 'Calendar',
        status: calendarSummary,
        tone: calendarState.isLoading
          ? 'checking'
          : calendarState.error || !calendarStatus?.configured
            ? 'planned'
            : calendarStatus.authenticated
              ? 'online'
              : 'planned',
      },
      {
        label: 'Context',
        status: contextSummary,
        tone: contextState.isLoading
          ? 'checking'
          : contextState.error
            ? 'offline'
            : 'online',
      },
      {
        label: 'Proactive',
        status: proactiveNudge,
        tone: proactiveState.isLoading
          ? 'checking'
          : proactiveState.error
            ? 'planned'
            : 'online',
      },
      {
        label: 'Home',
        status: smartHomeSummary,
        tone: smartHomeState.isLoading
          ? 'checking'
          : smartHomeStatus?.connection_status === 'connected'
            ? 'online'
            : 'planned',
      },
    ],
    [
      backendLabel,
      backendState.error,
      backendState.isLoading,
      calendarState.error,
      calendarState.isLoading,
      calendarStatus,
      calendarSummary,
      contextState.error,
      contextState.isLoading,
      contextSummary,
      proactiveNudge,
      proactiveState.error,
      proactiveState.isLoading,
      smartHomeState.isLoading,
      smartHomeStatus,
      smartHomeSummary,
      voiceLabel,
      voiceStatus,
      voiceSupported,
      weather,
      weatherSummary,
    ],
  );

  function performUiAction(action: AssistantUiAction) {
    registerMirrorActivity();

    if (action.type === 'open_focus_view' && !mirrorLockedRef.current) {
      setActiveView(action.target);
    }
  }

  async function handleAssistantCommand(
    message: string,
    source: 'typed' | 'voice',
    command: AssistantCommandRoute,
  ) {
    setAssistantError(null);
    setDraft('');
    performUiAction(command.action);
    setAssistantMessages((messages) => [
      ...messages,
      {
        role: 'user',
        text: message,
        meta: source === 'voice' ? 'Voice transcript' : undefined,
      },
    ]);
    void reportPresenceTransition({
      state: 'processing',
      event: 'intent_processing_started',
      transcript: message,
      message: 'Processing local intent command.',
    });

    if (command.intent === 'daily_context') {
      setAssistantBusy(true);

      try {
        const [context, result] = isDemoMode
          ? await Promise.resolve([
              demoDailyContext,
              {
                context_action: 'daily',
                model: null,
                provider: 'demo',
                reply:
                  'Daily briefing: weather is calm, calendar has two focused blocks, and the best next step is finishing Mirrage v1 polish.',
              } satisfies AssistantReply,
            ])
          : await Promise.all([
              getDailyContext(),
              sendAssistantMessage(message),
            ]);

        setDailyContext(context);
        setContextState({
          error: null,
          isLoading: false,
        });
        setAssistantProvider(result.provider);
        setAssistantMessages((messages) => [
          ...messages,
          {
            role: 'assistant',
            text: result.reply,
            meta: `Context / ${formatStatus(result.context_action ?? command.intent)}`,
          },
        ]);
        void reportPresenceTransition({
          state: 'speaking',
          event: 'assistant_response_ready',
          transcript: message,
          assistant_reply: result.reply,
          message: 'Assistant response is ready to speak.',
        });
        speakText(result.reply);
      } catch {
        const fallback =
          'Daily context is unavailable right now. Check the backend context route.';
        setContextState({
          error: 'Context API unavailable',
          isLoading: false,
        });
        setAssistantMessages((messages) => [
          ...messages,
          {
            role: 'assistant',
            text: fallback,
            meta: 'Context fallback',
          },
        ]);
        speakText(fallback);
      } finally {
        setAssistantBusy(false);
      }

      return;
    }

    if (command.intent === 'calendar_today') {
      setAssistantBusy(true);

      try {
        const [status, today, upcoming] = isDemoMode
          ? await Promise.resolve([
              demoCalendarStatus,
              demoCalendarToday,
              demoCalendarUpcoming,
            ])
          : await Promise.all([
              getCalendarStatus(),
              getCalendarToday(),
              getCalendarUpcoming(),
            ]);
        const response = summarizeCalendarToday(today, status);

        setCalendarStatus(status);
        setCalendarToday(today);
        setCalendarUpcoming(upcoming);
        setCalendarState({
          error: null,
          isLoading: false,
        });
        setAssistantMessages((messages) => [
          ...messages,
          {
            role: 'assistant',
            text: response,
            meta: `UI action / ${formatStatus(command.intent)}`,
          },
        ]);
        void reportPresenceTransition({
          state: 'speaking',
          event: 'assistant_response_ready',
          transcript: message,
          assistant_reply: response,
          message: 'Assistant response is ready to speak.',
        });
        speakText(response);
      } catch {
        const fallback =
          'Calendar is unavailable right now. Check the backend and Google Calendar setup.';
        setCalendarState({
          error: 'Calendar API unavailable',
          isLoading: false,
        });
        setAssistantMessages((messages) => [
          ...messages,
          {
            role: 'assistant',
            text: fallback,
            meta: 'Calendar fallback',
          },
        ]);
        speakText(fallback);
      } finally {
        setAssistantBusy(false);
      }

      return;
    }

    setAssistantMessages((messages) => [
      ...messages,
      {
        role: 'assistant',
        text: command.response,
        meta: `UI action / ${formatStatus(command.intent)}`,
      },
    ]);
    void reportPresenceTransition({
      state: 'speaking',
      event: 'assistant_response_ready',
      transcript: message,
      assistant_reply: command.response,
      message: 'Assistant response is ready to speak.',
    });
    speakText(command.response);
  }

  function askForLocationReply(message: string, source: 'typed' | 'voice') {
    showAmbientFeedback(message);
    if (source !== 'voice') return;
    const capture = () => {
      window.setTimeout(() => {
        if (
          locationConversation.current?.until &&
          Date.now() < locationConversation.current.until
        ) {
          localInputRef.current?.control('capture');
        }
      }, 500);
    };
    if (!speakText(message, true, capture)) capture();
  }

  async function handleLocationReply(
    command: ReturnType<typeof interpretAmbientCommand>,
    message: string,
    source: 'typed' | 'voice',
  ): Promise<boolean> {
    const pending = locationConversation.current;
    const recent = pending && pending.until > Date.now() ? pending : null;
    if (command.kind !== 'location' && (!recent || command.kind === 'empty'))
      return false;
    const clean = stripAmbientAddress(message)
      .trim()
      .replace(/[.!?]+$/u, '');
    const normalized = clean.toLowerCase();
    if (
      command.kind === 'dismiss' ||
      command.kind === 'silent' ||
      normalized === 'cancel'
    ) {
      locationConversation.current = null;
      if (normalized === 'cancel') {
        showAmbientFeedback('Location unchanged.');
        if (source === 'voice') speakText('Location unchanged.', true);
        return true;
      }
      return false;
    }
    if (locationLookupBusy.current) return true;

    if (
      recent?.candidate &&
      /^(yes(?: please)?|yeah|confirm(?:ed)?(?: location)?|correct|that s right|that's right)$/u.test(
        normalized,
      )
    ) {
      const place = recent.candidate;
      locationConversation.current = null;
      saveBenchLocation(place);
      setWeather({
        ...initiallyUnsetWeather(),
        location: place.label,
        condition: 'Loading weather',
      });
      openFocus('weather');
      const reply = `Weather location set to ${place.label}.`;
      showAmbientFeedback(reply);
      if (source === 'voice') speakText(reply, true);
      void getBenchWeather(place)
        .then((result) => {
          if (readBenchLocation()?.label === place.label) setWeather(result);
        })
        .catch(() => {
          setWeather((current) =>
            current?.location === place.label
              ? { ...current, condition: 'Weather unavailable' }
              : current,
          );
        });
      return true;
    }

    const city =
      command.kind === 'location'
        ? command.city
        : /^(no|nope|another city|try again)$/u.test(normalized)
          ? ''
          : clean.replace(/^(?:use|set it to|make it)\s+/iu, '');
    if (!city) {
      locationConversation.current = { until: Date.now() + 45000 };
      askForLocationReply('Which city should I use for the weather?', source);
      return true;
    }

    locationLookupBusy.current = true;
    try {
      const candidate = await findBenchLocation(city.slice(0, 100));
      locationConversation.current = {
        candidate: candidate ?? undefined,
        until: Date.now() + 45000,
      };
      askForLocationReply(
        candidate
          ? `I found ${candidate.label}. To use it, say confirm location. Or name a different city.`
          : 'I couldn’t find that city. Try saying the city name again.',
        source,
      );
    } catch {
      locationConversation.current = null;
      showAmbientFeedback(
        'Location search is unavailable. Your location hasn’t changed.',
      );
      if (source === 'voice')
        speakText(
          'Location search is unavailable. Your location hasn’t changed.',
          true,
        );
    } finally {
      locationLookupBusy.current = false;
    }
    return true;
  }

  async function changeSightPreference(
    enabled: boolean,
  ): Promise<string | null> {
    if (!sightDeviceId || (enabled && !canManageSight)) {
      return enabled
        ? 'A verified owner must enable the camera.'
        : 'I cannot confirm that the camera is off. Use the physical shutter if needed.';
    }
    const revision = ++sightRevision.current;
    setSightChanging(true);
    setSightConsentOpen(false);
    try {
      const status = await setCoreSight(enabled);
      if (revision !== sightRevision.current) return null;
      setSightStatus(status);
      return status.enabled
        ? 'Camera enabled. The on-screen status will update as it starts.'
        : 'The camera is off.';
    } catch {
      if (revision !== sightRevision.current) return null;
      setSightStatus(null);
      return enabled
        ? 'I could not confirm that the camera was enabled.'
        : 'I could not confirm the camera is off or saved as off. Use the physical shutter if needed.';
    } finally {
      if (revision === sightRevision.current) setSightChanging(false);
    }
  }

  async function sendAssistantRequest(
    message: string,
    source: 'typed' | 'voice',
    voiceReceipt?: string,
  ) {
    const sightMode =
      coreSightEnabled && isMirrorMode
        ? coreSightCommand(stripAmbientAddress(message))
        : null;
    if (sightMode === 'off') {
      const line = await changeSightPreference(false);
      if (line) {
        showAmbientFeedback(line);
        if (source === 'voice') speakText(line, true);
      }
      return;
    }

    if (!message || assistantBusy) {
      return;
    }

    if (isMirrorMode) {
      if (householdEnabled) {
        const utterance = stripAmbientAddress(message);
        if (!coreSightEnabled) {
          const roomCommand = utterance
            .toLowerCase()
            .trim()
            .replace(/[.!?]+$/u, '')
            .replace(/[’']/gu, '');
          if (
            /^(?:open room mode|room mode|camera on|turn on (?:the )?(?:room )?camera)$/u.test(
              roomCommand,
            )
          ) {
            setHouseholdOpen(false);
            setRoomVisionOpen(true);
            setMirrorControlsOpen(false);
            return;
          }
          if (
            /^(?:camera off|stop room mode|turn off (?:the )?(?:room )?camera)$/u.test(
              roomCommand,
            )
          ) {
            roomVision.current?.stop();
            showAmbientFeedback('Room camera is off.');
            return;
          }
          if (
            /^(?:how many people (?:are here|can you see|are in the room)|count (?:the )?people|who is in the room|whos in the room|who can you see)$/u.test(
              roomCommand,
            )
          ) {
            const line =
              roomVision.current?.report(
                !/^(?:how many|count)/u.test(roomCommand),
              ) ?? 'Room mode is off.';
            showAmbientFeedback(line);
            if (source === 'voice') speakText(line, true);
            return;
          }
          if (
            /^(?:what (?:am i holding|is this|is this object|s this|is in my hand)|identify (?:this|this object|the object))$/u.test(
              roomCommand.replace(/^whats /u, 'what is '),
            )
          ) {
            showAmbientFeedback('Looking at the centre of the camera…');
            const line = await roomVision.current?.identify();
            if (line) {
              showAmbientFeedback(line);
              if (source === 'voice') speakText(line, true);
            }
            return;
          }
          if (
            /^(?:whos here|who is here)$/u.test(roomCommand) &&
            roomVision.current?.active()
          ) {
            const line = roomVision.current.report(true);
            showAmbientFeedback(line);
            if (source === 'voice') speakText(line, true);
            return;
          }
        }
        const intro =
          /^(?:introduce myself|introduce yourself|who (?:is|s|'s) here|who do you see|open household)[.!?]*$/iu.test(
            utterance,
          );
        const spokenName = utterance.match(
          /^my name is\s+([\p{L}][\p{L} '\u2019-]{0,46})[.!?]*$/iu,
        );
        // An introduction can open the guest form but can never alter identity or permissions.
        if (coreSightEnabled && /^open household[.!?]*$/iu.test(utterance)) {
          setHouseholdOpen(true);
          setMirrorControlsOpen(false);
          return;
        }
        if (!coreSightEnabled && (intro || (spokenName && !personalMirror))) {
          setGreetingName(spokenName?.[1].trim() ?? '');
          setGreetingRequest({
            action: /^who /iu.test(utterance) ? 'recognize' : 'introduce',
            sequence: ++greetingSequence.current,
          });
          setHouseholdOpen(true);
          setMirrorControlsOpen(false);
          const line = /^who /iu.test(utterance)
            ? 'Shall I see who’s here? The camera is yours to enable.'
            : 'How do you do? Make yourself at home. If you’d like me to greet you next time, you can set that up here.';
          if (source === 'voice') speakText(line, true);
          return;
        }
        const requested = requestedFact(utterance);
        const key = coreSightEnabled ? null : requested;
        if (key === 'name') {
          const verifiedName =
            personalMirror &&
            !mirrorLockedRef.current &&
            householdProfile?.user_id === identityPrincipal?.user_id
              ? householdProfile?.display_name
              : undefined;
          const unknown = 'I don’t know your name without a verified profile.';
          showAmbientFeedback(
            verifiedName ? `Name on your profile: ${verifiedName}` : unknown,
          );
          if (source === 'voice')
            speakText(
              verifiedName ? 'Your profile name is on screen.' : unknown,
              true,
            );
          return;
        }
        if (key) {
          if (!personalMirror || mirrorLockedRef.current) {
            const line =
              'Please unlock your profile before I fetch your memories.';
            showAmbientFeedback(line);
            if (source === 'voice') speakText(line, true);
          } else {
            const facts =
              householdProfile?.facts.filter(
                (fact) =>
                  fact.key !== 'name' && (key === '*' || fact.key === key),
              ) ?? [];
            const line = facts.length
              ? facts
                  .map(
                    (fact) =>
                      `${factLabels[fact.key] ?? fact.key}: ${fact.value}`,
                  )
                  .join('. ')
              : 'I haven’t saved that yet. You can review automatic memory in Household.';
            showAmbientFeedback(line);
            // Do not read stored personal facts out to a room speaker.
            if (source === 'voice')
              speakText(
                facts.length ? 'Your saved notes are on screen.' : line,
              );
            if (key === '*') setHouseholdOpen(true);
          }
          return;
        }
        if (
          !coreSightEnabled &&
          source === 'typed' &&
          personalMirror &&
          !mirrorLockedRef.current &&
          householdProfile?.enabled
        ) {
          const revision = householdActionRevision.current;
          const valid = () =>
            revision === householdActionRevision.current &&
            !mirrorLockedRef.current;
          // Only deliberate messages enter here. No idle mic audio or transcripts are stored.
          void observeHouseholdTurn(utterance.slice(0, 280))
            .then((result) => {
              if (valid()) setHouseholdProfile(result);
            })
            .catch(() => undefined);
        }
      }
      const command = interpretAmbientCommand(message);
      if (command.kind === 'lock') {
        lockMirror();
        return;
      }
      if (command.kind === 'unlock') {
        if (localVoiceEnabled && passkeyRegistered) await handleHelloUnlock();
        else {
          const reason =
            'Set up Windows Hello in Mirror controls to unlock by voice.';
          showAmbientFeedback(reason);
          if (source === 'voice') speakText(reason, true);
        }
        return;
      }
      if (command.kind === 'open' || command.kind === 'dismiss')
        setLocalNews(null);
      if (
        localVoiceEnabled &&
        (await handleLocationReply(command, message, source))
      )
        return;
      if (command.kind === 'open') {
        setDraft('');
        if (
          !privateFocusAllowed &&
          !['weather', 'context'].includes(command.target)
        ) {
          showAmbientFeedback('Unlock with your phone to open that view.');
          if (source === 'voice')
            speakText('Unlock with your phone to open that view.', true);
          return;
        }
        setAmbientFeedback('');
        openFocus(command.target);
        if (source === 'voice') {
          const spoken =
            command.target === 'weather'
              ? weather?.status === 'online' && weather.temperature_c !== null
                ? `In ${weather.location}, it’s ${Math.round(weather.temperature_c)} degrees and ${weather.condition.toLowerCase()}.`
                : localVoiceEnabled && !readBenchLocation()
                  ? 'No weather city is set. Say change my location to choose one.'
                  : 'Here’s the weather panel. I don’t have a current reading.'
              : command.target === 'context'
                ? 'Here’s your daily briefing.'
                : command.target === 'media'
                  ? 'Here’s the media panel.'
                  : command.target === 'smart-home'
                    ? 'Here are the home controls.'
                    : command.target === 'calendar'
                      ? 'Here’s the calendar.'
                      : 'I’m listening.';
          speakText(spoken, ['weather', 'context'].includes(command.target));
        } else settlePresenceAfterSpeech();
        return;
      }
      if (command.kind === 'silent') {
        setDraft('');
        handleTtsMutedChange(command.enabled);
        showAmbientFeedback(
          command.enabled ? 'Silent mode on' : 'Silent mode off',
        );
        if (!command.enabled && source === 'voice')
          speakText('Silent mode is off.', true);
        else settlePresenceAfterSpeech();
        return;
      }
      if (command.kind === 'dismiss') {
        setDraft('');
        stopSpeech();
        closeFocus();
        return;
      }
      if (command.kind === 'unavailable') {
        setDraft('');
        if (command.feature === 'news' && localVoiceEnabled) {
          setAssistantBusy(true);
          try {
            const report = await getLocalNews(readBenchLocation());
            setLocalNews(report.status === 'online' ? report : null);
            const reply =
              report.status === 'online'
                ? `Here are the latest ${report.region} headlines from BBC News. ${report.headlines[0]?.title ?? ''}`
                : report.message;
            if (report.status !== 'online') showAmbientFeedback(reply);
            if (source === 'voice') speakText(reply, true);
          } catch {
            const reply =
              'I couldn’t reach the local news feed. Check your internet connection.';
            showAmbientFeedback(reply);
            if (source === 'voice') speakText(reply, true);
          } finally {
            setAssistantBusy(false);
          }
          return;
        }
        const unavailable =
          command.feature === 'news'
            ? 'Local headlines are not connected on this mirror.'
            : 'Email is not connected on this mirror.';
        showAmbientFeedback(unavailable);
        if (source === 'voice') speakText(unavailable, true);
        else settlePresenceAfterSpeech();
        return;
      }
      if (command.kind === 'empty') {
        setDraft('');
        settlePresenceAfterSpeech();
        return;
      }
      if (coreSightEnabled && command.kind === 'unrecognized') {
        const session = assistantSessionGenerationRef.current;
        const sight = sightRevision.current;
        const current = () => session === assistantSessionGenerationRef.current;
        coreConversationId.current ??= crypto.randomUUID();
        setAssistantBusy(true);
        try {
          const results = await sendCoreTurn(
            command.text,
            coreConversationId.current,
            source,
            voiceReceipt,
          );
          if (!current() || sight !== sightRevision.current) return;
          setDraft('');
          const proposal = results.find((result) => result.proposal)?.proposal;
          if (proposal) setCoreMemoryProposal(proposal);
          showAmbientFeedback(
            results.map((result) => result.display).join(' '),
          );
          if (source === 'voice')
            speakText(results.map((result) => result.spoken).join(' '), true);
        } catch {
          if (!current()) return;
          const line = 'The local assistant is unavailable.';
          showAmbientFeedback(line);
          if (source === 'voice') speakText(line, true);
        } finally {
          if (current()) setAssistantBusy(false);
        }
        return;
      }
      if (!privateFocusAllowed || mirrorLockedRef.current) {
        if (localVoiceEnabled && command.kind === 'unrecognized') {
          setAssistantBusy(true);
          try {
            const { reply } = await askLocalAssistant(command.text);
            showAmbientFeedback(reply);
            if (source === 'voice') speakText(reply, true);
          } catch {
            const reason =
              'The local assistant isn’t available. Mirror commands still work.';
            showAmbientFeedback(reason);
            if (source === 'voice') speakText(reason, true);
          } finally {
            setAssistantBusy(false);
          }
        }
        return;
      }
      if (command.kind !== 'unrecognized') return;
      message = command.text;
      openFocus('assistant');
    } else {
      const command = routeAssistantCommand(message);
      if (command) {
        await handleAssistantCommand(message, source, command);
        return;
      }
    }

    const sessionGeneration = assistantSessionGenerationRef.current;
    setAssistantBusy(true);
    setAssistantError(null);
    setAssistantMessages((messages) => [
      ...messages,
      {
        role: 'user',
        text: message,
        meta: source === 'voice' ? 'Voice transcript' : undefined,
      },
    ]);

    if (isDemoMode) {
      const demoReply =
        'Demo response: Mirrage is ready to route this through the backend assistant runtime when demo mode is off.';

      setAssistantProvider('demo');
      setAssistantMessages((messages) => [
        ...messages,
        {
          role: 'assistant',
          text: demoReply,
          meta: 'Demo provider',
        },
      ]);
      speakText(demoReply);
      setDraft('');
      setAssistantBusy(false);
      return;
    }

    try {
      const result: AssistantReply = await sendAssistantMessage(message);
      if (sessionGeneration !== assistantSessionGenerationRef.current) return;
      setAssistantProvider(result.provider);
      setAssistantMessages((messages) => [
        ...messages,
        {
          role: 'assistant',
          text: result.reply,
          meta: `${result.provider}${result.model ? ` / ${result.model}` : ''}`,
        },
      ]);
      speakText(result.reply);
      setDraft('');
    } catch {
      if (sessionGeneration !== assistantSessionGenerationRef.current) return;
      setAssistantError(
        'Assistant unavailable. Check the backend or provider.',
      );
      setAssistantMessages((messages) => [
        ...messages,
        {
          role: 'assistant',
          text: 'Assistant request failed. The UI is still working, but the route or provider did not answer.',
          meta: 'Fallback state',
        },
      ]);
    } finally {
      if (sessionGeneration === assistantSessionGenerationRef.current)
        setAssistantBusy(false);
    }
  }

  function stopSpeech() {
    speechRequestRef.current += 1;
    window.speechSynthesis?.cancel();
    localSpeechRef.current?.close();
    localSpeechRef.current = null;
    setTtsSpeaking(false);
    settlePresenceAfterSpeech();
  }

  function settlePresenceAfterSpeech() {
    void reportPresenceTransition({
      state: 'returning_to_idle',
      event: 'speech_synthesis_finished',
      message: 'Conversation is ending.',
    });

    window.setTimeout(() => {
      void reportPresenceTransition({
        state: 'idle',
        event: 'conversation_idle',
        message: 'Assistant presence is idle.',
      });
    }, 900);
  }

  function speakText(
    text: string,
    publicReply = false,
    onEnd?: () => void,
  ): boolean {
    if (isDemoMode || (mirrorLockedRef.current && !publicReply)) return false;
    if (!ttsSupportedRef.current || ttsMutedRef.current || !text.trim()) {
      settlePresenceAfterSpeech();
      return false;
    }

    if (localVoiceEnabled) {
      const api = import.meta.env.VITE_API_BASE_URL;
      if (!api) return false;
      const endpoint = new URL(api);
      if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1')
        return false;
      endpoint.protocol = 'ws:';
      endpoint.pathname = '/api/local-speech';
      endpoint.search = '';
      endpoint.hash = '';
      localSpeechRef.current?.close();
      const socket = new WebSocket(endpoint);
      localSpeechRef.current = socket;
      setTtsSpeaking(true);
      localInputRef.current?.preventEcho(120000);
      let finished = false;
      socket.onopen = () => {
        if (localSpeechRef.current === socket)
          socket.send(text.trim().slice(0, 1400));
      };
      socket.onmessage = ({ data }) => {
        finished = JSON.parse(String(data)).event === 'done';
      };
      socket.onclose = () => {
        if (localSpeechRef.current !== socket) return;
        localSpeechRef.current = null;
        setTtsSpeaking(false);
        if (!finished && isMirrorMode)
          showAmbientFeedback(
            'Could not play the Windows voice. Check your sound output.',
          );
        if (finished) onEnd?.();
        settlePresenceAfterSpeech();
      };
      return true;
    }

    const synthesis = window.speechSynthesis;
    const selectedVoice =
      ttsVoicesRef.current.find(
        (voice) => voice.voiceURI === ttsVoiceURIRef.current,
      ) ?? null;
    const requestId = speechRequestRef.current + 1;

    speechRequestRef.current = requestId;
    synthesis.cancel();
    setTtsSpeaking(false);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    utterance.pitch = 1;

    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }

    utterance.onstart = () => {
      if (speechRequestRef.current === requestId) {
        setTtsSpeaking(true);
        void reportPresenceTransition({
          state: 'speaking',
          event: 'speech_synthesis_started',
          assistant_reply: text,
          message: 'Assistant response is being spoken.',
        });
      }
    };

    utterance.onend = () => {
      if (speechRequestRef.current === requestId) {
        setTtsSpeaking(false);
        settlePresenceAfterSpeech();
      }
    };

    utterance.onerror = () => {
      if (speechRequestRef.current === requestId) {
        setTtsSpeaking(false);
        settlePresenceAfterSpeech();
      }
    };

    synthesis.speak(utterance);
    return true;
  }

  function handleTtsMutedChange(nextValue: boolean) {
    ttsMutedRef.current = nextValue;
    setTtsMuted(nextValue);

    if (nextValue) {
      stopSpeech();
    }
  }

  function handleTtsVoiceChange(value: string) {
    ttsVoiceURIRef.current = value;
    setTtsVoiceURI(value);
  }

  function testSpeechOutput() {
    speakText('Mirrage voice output is ready.');
  }

  async function handleAssistantSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    await sendAssistantRequest(draft.trim(), 'typed');
  }

  const receiveLocalVoice = useEffectEvent((result: LocalVoiceEvent) => {
    if (result.event === 'error') {
      setLocalMicStatus('error');
      setLocalMicWantsOn(false);
      setVoiceError(result.reason);
      setVoiceListening(false);
      setVoiceAudioActive(false);
      return;
    }
    if (result.event === 'gesture') {
      setLocalMicStatus('gesture');
      return;
    }
    if (result.event === 'ready') {
      setLocalMicStatus('ready');
      return;
    }
    if (result.event === 'listening') {
      if (assistantBusy || ttsSpeaking) {
        localInputRef.current?.control('cancel');
        return;
      }
      registerMirrorActivity();
      setVoiceError(null);
      setAmbientFeedback('');
      setVoiceListening(true);
      setVoiceAudioActive(true);
      return;
    }
    setVoiceListening(false);
    setVoiceAudioActive(false);
    if (result.event === 'command' && !ttsSpeaking) {
      registerMirrorActivity();
      void sendAssistantRequest(result.text, 'voice', result.voice_receipt);
    } else if (result.event === 'timeout' && isMirrorMode) {
      showAmbientFeedback('No command heard. Say “Mirrage” to try again.');
    }
  });

  useEffect(() => {
    if (!localVoiceEnabled || !localMicWantsOn) return;
    const input = new LocalVoiceInput((event) => receiveLocalVoice(event));
    localInputRef.current = input;
    // Avoid a duplicate consent request during React's development effect replay.
    const start = window.setTimeout(() => void input.open(), 0);
    const pageExit = () => input.close();
    window.addEventListener('pagehide', pageExit);
    return () => {
      window.clearTimeout(start);
      window.removeEventListener('pagehide', pageExit);
      input.close();
      if (localInputRef.current === input) localInputRef.current = null;
    };
    // Effect Events see current state without restarting this microphone session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localMicWantsOn]);

  useEffect(() => {
    localInputRef.current?.preventEcho(ttsSpeaking ? 120000 : 350);
  }, [ttsSpeaking]);

  function stopLocalMic() {
    setLocalMicWantsOn(false);
    setVoiceListening(false);
    setVoiceAudioActive(false);
  }

  function startLocalMic() {
    setVoiceError(null);
    setLocalMicStatus('starting');
    setLocalMicWantsOn(true);
  }

  async function requestMicrophoneAccess() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser microphone access is unavailable.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    setMicrophoneReady(true);
  }

  async function startVoiceCapture() {
    if (isDemoMode) return;
    registerMirrorActivity();

    if (localVoiceEnabled) {
      if (
        !assistantBusy &&
        !voiceListening &&
        !localInputRef.current?.control('capture')
      ) {
        showAmbientFeedback('Start the local microphone first.');
      }
      return;
    }

    if (
      !privateFocusAllowed ||
      mirrorLockedRef.current ||
      assistantBusy ||
      voiceListening ||
      voiceCapturePendingRef.current
    ) {
      return;
    }

    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (!SpeechRecognition) {
      setVoiceError('Speech recognition is not supported in this browser.');
      return;
    }

    voiceCapturePendingRef.current = true;
    const captureGeneration = ++voiceCaptureGenerationRef.current;
    setAmbientFeedback('');
    setVoiceError(null);
    setVoiceTranscript('');
    setVoiceInterimTranscript('');

    try {
      await requestMicrophoneAccess();
      if (
        mirrorLockedRef.current ||
        captureGeneration !== voiceCaptureGenerationRef.current
      )
        return;

      let capturedTranscript = '';
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-GB';

      recognition.onaudiostart = () => {
        if (recognitionRef.current !== recognition || mirrorLockedRef.current)
          return;
        setVoiceAudioActive(true);
        void reportPresenceTransition({
          state: 'listening',
          event: 'speech_recognition_started',
          message: 'Listening for the user request.',
        });
      };
      recognition.onaudioend = () => {
        if (recognitionRef.current === recognition) setVoiceAudioActive(false);
      };

      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition || mirrorLockedRef.current)
          return;
        const finalParts: string[] = [];
        const interimParts: string[] = [];

        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result?.[0]?.transcript.trim();

          if (!result || !transcript) {
            continue;
          }

          if (result.isFinal) {
            finalParts.push(transcript);
          } else {
            interimParts.push(transcript);
          }
        }

        capturedTranscript = [...finalParts, ...interimParts].join(' ').trim();
        setVoiceTranscript(finalParts.join(' ').trim() || capturedTranscript);
        setVoiceInterimTranscript(interimParts.join(' ').trim());
      };

      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition || mirrorLockedRef.current)
          return;
        capturedTranscript = '';
        const message = getVoiceErrorMessage(event.error);
        setVoiceError(message);
        if (isMirrorMode) showAmbientFeedback(message);
        setVoiceListening(false);
        setVoiceAudioActive(false);
        void reportPresenceTransition({
          state: 'returning_to_idle',
          event: 'speech_recognition_error',
          message: getVoiceErrorMessage(event.error),
        });
      };

      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        setVoiceListening(false);
        setVoiceAudioActive(false);
        recognitionRef.current = null;
        setVoiceInterimTranscript('');

        if (mirrorLockedRef.current) return;
        if (capturedTranscript) {
          void reportPresenceTransition({
            state: 'processing',
            event: 'speech_recognition_finished',
            transcript: capturedTranscript,
            message: 'Speech transcript captured.',
          });
          void sendAssistantRequest(capturedTranscript, 'voice');
          return;
        }

        setVoiceError((currentError) => currentError ?? 'No speech was heard.');
        void reportPresenceTransition({
          state: 'returning_to_idle',
          event: 'speech_recognition_empty',
          message: 'No speech was heard.',
        });
      };

      recognitionRef.current = recognition;
      setVoiceListening(true);
      recognition.start();
    } catch (error) {
      if (captureGeneration !== voiceCaptureGenerationRef.current) return;
      setVoiceListening(false);
      setVoiceAudioActive(false);
      recognitionRef.current = null;
      const message =
        error instanceof Error
          ? error.message
          : 'Microphone access could not be started.';
      setVoiceError(message);
      if (isMirrorMode) showAmbientFeedback(message);
      void reportPresenceTransition({
        state: 'returning_to_idle',
        event: 'microphone_start_failed',
        message,
      });
    } finally {
      if (captureGeneration === voiceCaptureGenerationRef.current)
        voiceCapturePendingRef.current = false;
    }
  }

  function stopVoiceCapture() {
    registerMirrorActivity();
    if (localVoiceEnabled) localInputRef.current?.control('finish');
    else recognitionRef.current?.stop();
  }

  function cancelVoiceCapture() {
    localInputRef.current?.control('cancel');
    voiceCaptureGenerationRef.current += 1;
    voiceCapturePendingRef.current = false;
    const recording = recognitionRef.current;
    recognitionRef.current = null;
    recording?.abort();
    setVoiceListening(false);
    setVoiceAudioActive(false);
    setVoiceInterimTranscript('');
  }

  useEffect(() => {
    if (
      !privateFocusAllowed ||
      localVoiceEnabled ||
      pendingWakeSequence === null ||
      handledWakeSequenceRef.current === pendingWakeSequence ||
      !voiceSupported ||
      assistantBusy ||
      voiceListening
    ) {
      return;
    }

    handledWakeSequenceRef.current = pendingWakeSequence;
    if (!isMirrorMode) setActiveView('assistant');
    registerMirrorActivity();
    void startVoiceCapture();
    // startVoiceCapture intentionally stays outside this dependency list so a
    // wake event is handled once per backend sequence, not once per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    assistantBusy,
    pendingWakeSequence,
    voiceListening,
    voiceSupported,
    privateFocusAllowed,
    isMirrorMode,
  ]);

  useEffect(() => {
    if (activeView !== 'home' || !briefingOpener.current) return;
    briefingOpener.current.focus();
    briefingOpener.current = null;
  }, [activeView]);

  useEffect(() => {
    if (!isMirrorMode || activeView === 'home' || activeView === 'context')
      return;
    mirrorFocusSection.current
      ?.querySelector<HTMLElement>('.ambient-close')
      ?.focus({ preventScroll: true });
  }, [activeView, isMirrorMode]);

  async function decideCoreMemory(accept: boolean) {
    const conversation = coreConversationId.current;
    if (!conversation || !coreMemoryProposal || mirrorLockedRef.current) return;
    const revision = assistantSessionGenerationRef.current;
    const proposalId = coreMemoryProposal.id;
    setCoreMemoryProposal(null);
    try {
      const { saved } = await confirmCoreMemory(
        conversation,
        proposalId,
        accept,
      );
      if (revision !== assistantSessionGenerationRef.current) return;
      showAmbientFeedback(saved ? 'Memory saved.' : 'Memory dismissed.');
      if (saved && householdOpen) {
        const profile = await getHouseholdProfile();
        if (revision === assistantSessionGenerationRef.current)
          setHouseholdProfile(profile);
      }
    } catch {
      if (revision === assistantSessionGenerationRef.current)
        showAmbientFeedback('I couldn’t update that memory. Please ask again.');
    }
  }

  function showAmbientFeedback(message: string) {
    if (ambientFeedbackTimeout.current !== null)
      window.clearTimeout(ambientFeedbackTimeout.current);
    setAmbientFeedback(message);
    ambientFeedbackTimeout.current = window.setTimeout(
      () => setAmbientFeedback(''),
      4000,
    );
  }

  function openFocus(view: Exclude<FocusView, 'home'>) {
    if (!privateFocusAllowed && !['weather', 'context'].includes(view)) return;
    if (view === 'context') {
      briefingOpener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    registerMirrorActivity();
    setMirrorControlsOpen(false);
    setActiveView(view);
    if (view === 'context' && !isDemoMode) void refreshContext();
  }

  function closeFocus() {
    registerMirrorActivity();
    setMirrorControlsOpen(false);
    setAmbientFeedback('');
    setActiveView('home');
  }

  async function refreshSpotify() {
    registerMirrorActivity();

    if (isDemoMode) {
      setSpotifyStatus(demoSpotifyStatus);
      setSpotifyPlayback(demoSpotifyPlayback);
      setSpotifyState({
        actionMessage: 'Demo playback refreshed.',
        error: null,
        isLoading: false,
      });
      return;
    }

    setSpotifyState((current) => ({
      ...current,
      error: null,
      isLoading: true,
    }));

    try {
      const [status, playback] = await Promise.all([
        getSpotifyStatus(),
        getSpotifyPlayback(),
      ]);
      setSpotifyStatus(status);
      setSpotifyPlayback(playback);
      setSpotifyState((current) => ({
        ...current,
        error: null,
        isLoading: false,
      }));
    } catch {
      setSpotifyState((current) => ({
        ...current,
        error: 'Spotify API unavailable',
        isLoading: false,
      }));
    }
  }

  async function refreshCalendar() {
    registerMirrorActivity();

    if (isDemoMode) {
      setCalendarStatus(demoCalendarStatus);
      setCalendarToday(demoCalendarToday);
      setCalendarUpcoming(demoCalendarUpcoming);
      setCalendarState({
        error: null,
        isLoading: false,
      });
      return;
    }

    setCalendarState({
      error: null,
      isLoading: true,
    });

    try {
      const [status, today, upcoming] = await Promise.all([
        getCalendarStatus(),
        getCalendarToday(),
        getCalendarUpcoming(),
      ]);
      setCalendarStatus(status);
      setCalendarToday(today);
      setCalendarUpcoming(upcoming);
      setCalendarState({
        error: null,
        isLoading: false,
      });
    } catch {
      setCalendarState({
        error: 'Calendar API unavailable',
        isLoading: false,
      });
    }
  }

  async function refreshContext() {
    registerMirrorActivity();

    if (isDemoMode) {
      setDailyContext(demoDailyContext);
      setContextState({
        error: null,
        isLoading: false,
      });
      return demoDailyContext;
    }

    setContextState({
      error: null,
      isLoading: true,
    });

    try {
      const context = await getDailyContext();
      setDailyContext(context);
      setContextState({
        error: null,
        isLoading: false,
      });
      return context;
    } catch {
      setContextState({
        error: 'Context API unavailable',
        isLoading: false,
      });
      return null;
    }
  }

  async function refreshSmartHome() {
    registerMirrorActivity();

    if (isDemoMode) {
      setSmartHomeStatus(demoSmartHomeStatus);
      setSmartHomeEntities(demoSmartHomeEntities);
      setSmartHomeSensors(demoSmartHomeSensors);
      setSmartHomeState({
        actionMessage: 'Demo smart home state refreshed.',
        error: null,
        isLoading: false,
      });
      return;
    }

    setSmartHomeState((current) => ({
      ...current,
      error: null,
      isLoading: true,
    }));

    try {
      const [status, entities, sensors] = await Promise.all([
        getSmartHomeStatus(),
        getSmartHomeEntities(),
        getSmartHomeSensors(),
      ]);

      setSmartHomeStatus(status);
      setSmartHomeEntities(entities);
      setSmartHomeSensors(sensors);
      setSmartHomeState((current) => ({
        ...current,
        error: null,
        isLoading: false,
      }));
    } catch {
      setSmartHomeState((current) => ({
        ...current,
        error: 'Smart home API unavailable',
        isLoading: false,
      }));
    }
  }

  async function handleSmartHomeEntityAction(
    entity: SmartHomeEntity,
    action: 'turn-on' | 'turn-off',
  ) {
    registerMirrorActivity();

    if (isDemoMode) {
      setSmartHomeState({
        actionMessage: `Demo ${entity.name} ${action === 'turn-on' ? 'turned on' : 'turned off'}.`,
        error: null,
        isLoading: false,
      });
      return;
    }

    setSmartHomeState({
      actionMessage: null,
      error: null,
      isLoading: true,
    });

    try {
      const result = await runSmartHomeEntityAction(entity.entity_id, action);
      await refreshSmartHome();
      setSmartHomeState((current) => ({
        ...current,
        actionMessage: result.message,
        error: null,
        isLoading: false,
      }));
    } catch {
      setSmartHomeState({
        actionMessage: null,
        error: `${entity.name} could not be changed. Check Home Assistant and Mirrage safety rules.`,
        isLoading: false,
      });
    }
  }

  async function handleSmartHomeSceneActivate(entity: SmartHomeEntity) {
    registerMirrorActivity();

    if (isDemoMode) {
      setSmartHomeState({
        actionMessage: `Demo scene ${entity.name} activated.`,
        error: null,
        isLoading: false,
      });
      return;
    }

    setSmartHomeState({
      actionMessage: null,
      error: null,
      isLoading: true,
    });

    try {
      const result = await activateSmartHomeScene(entity.entity_id);
      await refreshSmartHome();
      setSmartHomeState((current) => ({
        ...current,
        actionMessage: result.message,
        error: null,
        isLoading: false,
      }));
    } catch {
      setSmartHomeState({
        actionMessage: null,
        error: `${entity.name} could not be activated. Check Home Assistant and Mirrage safety rules.`,
        isLoading: false,
      });
    }
  }

  async function handleSpotifyAction(
    action: 'play' | 'pause' | 'next' | 'previous',
  ) {
    registerMirrorActivity();

    if (isDemoMode) {
      setSpotifyState({
        actionMessage: `Demo Spotify ${action} action handled.`,
        error: null,
        isLoading: false,
      });
      return;
    }

    setSpotifyState((current) => ({
      ...current,
      actionMessage: null,
      error: null,
      isLoading: true,
    }));

    try {
      const result = await runSpotifyAction(action);
      await refreshSpotify();
      setSpotifyState((current) => ({
        ...current,
        actionMessage: result.message,
        error: null,
        isLoading: false,
      }));
    } catch {
      setSpotifyState({
        actionMessage: null,
        error: 'Spotify control failed. Check account, device, and playback.',
        isLoading: false,
      });
    }
  }

  function handleIdentityTokenSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!identityTokenDraft.trim() || isDemoMode) {
      return;
    }
    setTrustedDeviceToken(identityTokenDraft);
    setIdentityTokenDraft('');
    setIdentitySessionVersion((current) => current + 1);
    setIdentityState({
      error: null,
      isLoading: true,
      message: 'Authenticating this browser session.',
    });
  }

  function handleIdentityDisconnect() {
    setHumanSessionToken(null);
    setTrustedDeviceToken(null);
    setIdentityPrincipal(null);
    setIdentitySessionVersion((current) => current + 1);
  }

  async function handleActivateHumanSession() {
    if (isDemoMode) {
      return;
    }
    setIdentityState({ error: null, isLoading: true, message: null });
    try {
      const enrollment = await createHumanSession();
      setHumanSessionToken(enrollment.token);
      setIdentitySessionVersion((current) => current + 1);
      setIdentityState({
        error: null,
        isLoading: false,
        message: 'Temporary human session activated for this device.',
      });
    } catch {
      setIdentityState({
        error: 'The temporary human session could not be activated.',
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleEndHumanSession() {
    if (isDemoMode) {
      return;
    }
    setIdentityState({ error: null, isLoading: true, message: null });
    try {
      await endHumanSession();
    } catch {
      // Clear the local token even if the backend session already expired.
    }
    setHumanSessionToken(null);
    setIdentitySessionVersion((current) => current + 1);
    setIdentityState({
      error: null,
      isLoading: false,
      message: 'Temporary human session ended.',
    });
  }

  useEffect(() => {
    if (!householdEnabled) return;
    let live = true;
    void claimHouseholdHandoff()
      ?.then(({ token }) => {
        if (!live) return;
        setTrustedDeviceToken(token);
        setOwnerLaunch(
          new URLSearchParams(window.location.search).get('owner-hello') ===
            '1',
        );
        setIdentitySessionVersion((current) => current + 1);
      })
      .catch(() => {
        if (live)
          setMirrorPairingMessage(
            'Automatic mirror connection expired. Relaunch Household, or use Set up enrolled mirror.',
          );
      });
    return () => {
      live = false;
    };
  }, [householdEnabled]);

  useEffect(() => {
    if (!householdEnabled || !personalMirror) {
      setHouseholdProfile(null);
      householdActionRevision.current += 1;
      return;
    }
    let live = true;
    const revision = ++householdActionRevision.current;
    void getHouseholdProfile()
      .then((result) => {
        if (live && revision === householdActionRevision.current)
          setHouseholdProfile(result);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [
    householdEnabled,
    personalMirror,
    identityPrincipal?.user_id,
    identitySessionVersion,
  ]);

  useEffect(() => {
    if (
      !localVoiceEnabled ||
      window.location.hostname !== 'localhost' ||
      !window.PublicKeyCredential
    )
      return;
    let active = true;
    void localPasskeyStatus()
      .then(({ registered }) => {
        if (active) setPasskeyRegistered(registered);
      })
      .catch(() => {
        if (active) setPasskeyRegistered(false);
      });
    return () => {
      active = false;
    };
  }, [identityPrincipal?.device_id, identitySessionVersion]);

  async function handleHelloSetup() {
    if (mirrorPairingBusy) return;
    setMirrorPairingBusy(true);
    setMirrorPairingMessage('');
    try {
      const { registered } = await registerLocalPasskey();
      setPasskeyRegistered(registered);
      setMirrorPairingMessage('Windows Hello is ready for this test run.');
    } catch {
      setMirrorPairingMessage(
        'Windows Hello setup wasn’t completed. Choose This Windows device when prompted.',
      );
    } finally {
      setMirrorPairingBusy(false);
    }
  }

  const requestStartupHello = useEffectEvent(() => {
    if (startupHelloAttempted.current || mirrorPairingBusy || personalMirror)
      return;
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
    void handleHelloUnlock();
  });

  useEffect(() => {
    if (
      !ownerLaunch ||
      !passkeyRegistered ||
      personalMirror ||
      mirrorPairingBusy ||
      startupHelloAttempted.current
    )
      return;
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => requestStartupHello(), 900);
    };
    window.addEventListener('focus', schedule);
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerLaunch, passkeyRegistered, personalMirror, mirrorPairingBusy]);

  async function handleHelloUnlock() {
    if (mirrorPairingBusy || helloUnlockBusy.current) return;
    startupHelloAttempted.current = true;
    helloUnlockBusy.current = true;
    const revision = assistantSessionGenerationRef.current;
    setMirrorPairingBusy(true);
    setMirrorPairingMessage('');
    try {
      const result = await unlockLocalPasskey();
      if (revision !== assistantSessionGenerationRef.current) return;
      const expiresAt = Date.parse(result.session.expires_at);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now())
        throw new Error('Expired session');
      setHumanSessionToken(result.token);
      setMirrorSessionExpiry(expiresAt);
      mirrorLockedRef.current = false;
      setMirrorLocked(false);
      setMirrorCode(null);
      setIdentitySessionVersion((current) => current + 1);
      showAmbientFeedback('Unlocked with Windows Hello.');
    } catch {
      if (revision !== assistantSessionGenerationRef.current) return;
      const reason =
        'Windows Hello didn’t verify. Try Unlock with Windows Hello in Mirror controls.';
      setMirrorPairingMessage(reason);
      showAmbientFeedback(reason);
    } finally {
      helloUnlockBusy.current = false;
      setMirrorPairingBusy(false);
    }
  }

  async function requestMirrorApproval() {
    setMirrorPairingBusy(true);
    setMirrorPairingMessage('');
    try {
      const result = await startMirrorUnlock();
      setMirrorCode({
        code: result.code,
        expiresAt: Date.now() + result.expires_in_seconds * 1000,
      });
    } catch {
      setMirrorPairingMessage(
        'Could not start approval. Check the connection and this mirror’s enrollment.',
      );
    } finally {
      setMirrorPairingBusy(false);
    }
  }

  async function finishMirrorUnlock() {
    if (!mirrorCode || Date.now() >= mirrorCode.expiresAt) return;
    setMirrorPairingBusy(true);
    setMirrorPairingMessage('');
    try {
      const result = await claimMirrorUnlock(mirrorCode.code);
      const expiresAt = Date.parse(result.session.expires_at);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        setMirrorCode(null);
        setMirrorPairingMessage('The approval expired. Request a new code.');
        return;
      }
      setHumanSessionToken(result.token);
      setMirrorSessionExpiry(expiresAt);
      mirrorLockedRef.current = false;
      setMirrorLocked(false);
      setMirrorCode(null);
      setIdentitySessionVersion((current) => current + 1);
    } catch (error) {
      if (error instanceof Error && error.message === 'Request failed: 409') {
        setMirrorPairingMessage(
          'Still waiting. Enter the mirror code on the approval page and select Approve mirror.',
        );
      } else {
        setMirrorCode(null);
        setMirrorPairingMessage(
          'The approval could not be confirmed. Request a new code.',
        );
      }
    } finally {
      setMirrorPairingBusy(false);
    }
  }

  const lockMirror = useCallback(() => {
    startupHelloAttempted.current = true;
    locationConversation.current = null;
    householdActionRevision.current += 1;
    setHouseholdProfile(null);
    setGreetingName('');
    setGreetingRequest(undefined);
    setHouseholdOpen(false);
    setMirrorSessionExpiry(0);
    setMirrorCode(null);
    setMirrorPairingMessage('');
    mirrorLockedRef.current = true;
    setMirrorLocked(true);
    assistantSessionGenerationRef.current += 1;
    coreConversationId.current = null;
    setCoreMemoryProposal(null);
    voiceCaptureGenerationRef.current += 1;
    voiceCapturePendingRef.current = false;
    setMirrorControlsOpen(false);
    setAmbientFeedback('');
    setActiveView('home');
    speechRequestRef.current += 1;
    window.speechSynthesis?.cancel();
    localSpeechRef.current?.close();
    localSpeechRef.current = null;
    localInputRef.current?.control('cancel');
    const recording = recognitionRef.current;
    recognitionRef.current = null;
    recording?.abort();
    wakeRecognitionRef.current?.abort();
    setVoiceListening(false);
    setVoiceAudioActive(false);
    setTtsSpeaking(false);
    setPendingWakeSequence(null);
    setAssistantBusy(false);
    setAssistantError(null);
    setDraft('');
    setVoiceTranscript('');
    setVoiceInterimTranscript('');
    setAssistantMessages([]);
    setDailyContext(null);
    setCalendarToday(null);
    setCalendarUpcoming(null);
    setProactiveSummary(null);
    const revocation = endHumanSession();
    setHumanSessionToken(null);
    setIdentityPrincipal(null);
    setIdentitySessionVersion((current) => current + 1);
    void revocation.catch(() => {
      // The local mirror remains in Guest even when remote revocation fails.
    });
  }, []);

  useEffect(() => {
    if (!mirrorSessionExpiry) return;
    const timer = window.setTimeout(
      lockMirror,
      Math.max(0, mirrorSessionExpiry - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [lockMirror, mirrorSessionExpiry]);

  async function handleProfileUpdate(update: PersonalizationProfileUpdate) {
    if (isDemoMode) {
      setProfile((current) => (current ? { ...current, ...update } : current));
      setRelationshipState({
        error: null,
        isLoading: false,
        message: 'Demo preferences updated locally.',
      });
      return;
    }
    setRelationshipState({ error: null, isLoading: true, message: null });
    try {
      const result = await updateMyProfile(update);
      setProfile(result);
      setRelationshipState({
        error: null,
        isLoading: false,
        message: 'Communication preferences saved.',
      });
    } catch {
      setRelationshipState({
        error: 'Communication preferences could not be saved.',
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleRelationshipCreate(
    targetUserId: string,
    relationshipType: string,
  ) {
    if (isDemoMode) {
      return;
    }
    setRelationshipState({ error: null, isLoading: true, message: null });
    try {
      await createRelationship(targetUserId, relationshipType);
      await refreshPersonalization();
      setRelationshipState({
        error: null,
        isLoading: false,
        message: 'Relationship request sent for confirmation.',
      });
    } catch {
      setRelationshipState({
        error: 'The relationship request could not be created.',
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleRelationshipAction(
    relationship: Relationship,
    action: 'accept' | 'reject' | 'archive',
  ) {
    if (isDemoMode) {
      return;
    }
    setRelationshipState({ error: null, isLoading: true, message: null });
    try {
      await answerRelationship(relationship.public_id, action);
      await refreshPersonalization();
      setRelationshipState({
        error: null,
        isLoading: false,
        message: `Relationship ${action} completed.`,
      });
    } catch {
      setRelationshipState({
        error: `The relationship could not be ${action}ed.`,
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleSharedContextCreate(input: {
    context_type: SharedContextItem['context_type'];
    title: string;
    value: string;
    visibility: SharedContextItem['visibility'];
  }) {
    if (isDemoMode) {
      return;
    }
    setRelationshipState({ error: null, isLoading: true, message: null });
    try {
      await createSharedContext(input);
      await refreshPersonalization();
      setRelationshipState({
        error: null,
        isLoading: false,
        message:
          'Shared context created. It remains private unless you share it.',
      });
    } catch {
      setRelationshipState({
        error: 'Shared context could not be created.',
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleSharedContextAccess(
    item: SharedContextItem,
    action: 'archive' | 'share' | 'revoke',
    userId?: string,
  ) {
    if (isDemoMode) {
      return;
    }
    setRelationshipState({ error: null, isLoading: true, message: null });
    try {
      if (action === 'archive') {
        await archiveSharedContext(item.public_id);
      } else if (action === 'share' && userId) {
        await shareContext(item.public_id, userId);
      } else if (action === 'revoke' && userId) {
        await revokeContextShare(item.public_id, userId);
      }
      await refreshPersonalization();
      setRelationshipState({
        error: null,
        isLoading: false,
        message: `Shared context ${action} completed.`,
      });
    } catch {
      setRelationshipState({
        error: `Shared context ${action} failed.`,
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleDisableIdentityUser(user: IdentityUser) {
    if (isDemoMode || user.role === 'owner') {
      return;
    }
    setIdentityState({ error: null, isLoading: true, message: null });
    try {
      await disableIdentityUser(user.public_id);
      await refreshIdentity();
      setIdentityState({
        error: null,
        isLoading: false,
        message: `${user.display_name} was disabled.`,
      });
    } catch {
      setIdentityState({
        error: 'The user could not be disabled.',
        isLoading: false,
        message: null,
      });
    }
  }

  async function handleRevokeTrustedDevice(device: TrustedDevice) {
    if (isDemoMode || device.public_id === identityPrincipal?.device_id) {
      return;
    }
    setIdentityState({ error: null, isLoading: true, message: null });
    try {
      await revokeTrustedDevice(device.public_id);
      await refreshIdentity();
      setIdentityState({
        error: null,
        isLoading: false,
        message: `${device.display_name} was revoked.`,
      });
    } catch {
      setIdentityState({
        error: 'The trusted device could not be revoked.',
        isLoading: false,
        message: null,
      });
    }
  }

  return (
    <main
      data-mirror-view={isMirrorMode ? activeView : undefined}
      onKeyDown={(event) => {
        if (!isMirrorMode || event.key !== 'Escape' || event.defaultPrevented)
          return;
        if (roomVisionOpen) setRoomVisionOpen(false);
        if (householdOpen) {
          setHouseholdOpen(false);
          setGreetingName('');
          setGreetingRequest(undefined);
        }
        if (voiceListening || voiceCapturePendingRef.current)
          cancelVoiceCapture();
        if (activeView !== 'home') {
          event.preventDefault();
          closeFocus();
        }
      }}
      className={`relative mx-auto flex min-h-screen flex-col overflow-hidden ${
        isMirrorMode
          ? 'mirror-mode w-full max-w-none justify-stretch px-6 py-6 md:px-10 md:py-8'
          : 'w-[min(1180px,100%)] justify-center px-4 py-8 md:px-8'
      }`}
    >
      <div className="ambient-glass-layer" />

      <section
        className={`transition-all duration-500 ${
          activeView === 'home'
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-4 opacity-0 blur-sm'
        }`}
        aria-hidden={activeView !== 'home'}
        inert={activeView !== 'home'}
      >
        {isMirrorMode ? (
          <MirrorHomeState
            showControls={
              mirrorControlsOpen && mirrorInactivityLevel !== 'sleep'
            }
            onShowControlsChange={setMirrorControlsOpen}
            onSilentChange={handleTtsMutedChange}
            silent={ttsMuted}
            onOpen={openFocus}
            onStartVoice={() => void startVoiceCapture()}
            onStopVoice={stopVoiceCapture}
            voiceBusy={voiceListening}
            voiceSupported={voiceSupported}
            voiceAvailableInGuest={localVoiceEnabled}
            systemChecks={mirrorStartupChecks}
            privacy={
              <div className="flex max-w-full flex-col items-start gap-2">
                <PremiumPrivacy
                  mode={
                    isDemoMode ? 'demo' : personalMirror ? 'personal' : 'guest'
                  }
                  onLock={personalMirror ? lockMirror : undefined}
                />
                {canManageSight &&
                  !sightStatus?.enabled &&
                  !sightConsentOpen && (
                    <button
                      type="button"
                      onClick={() => setSightConsentOpen(true)}
                    >
                      Enable camera
                    </button>
                  )}
                {canManageSight && sightConsentOpen && (
                  <div aria-label="Camera consent">
                    <p>
                      The camera can keep looking when this display closes, and
                      after Mirrage restarts. Frames stay in temporary memory on
                      this device, not in recordings. Check your device
                      indicator and use the physical shutter if fitted.
                    </p>
                    <button
                      type="button"
                      disabled={sightChanging}
                      onClick={() => {
                        void changeSightPreference(true).then((line) => {
                          if (line) showAmbientFeedback(line);
                        });
                      }}
                    >
                      I agree, enable camera
                    </button>
                    <button
                      type="button"
                      onClick={() => setSightConsentOpen(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
                {householdEnabled && !coreSightEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setHouseholdOpen(false);
                      setRoomVisionOpen(true);
                      setMirrorControlsOpen(false);
                    }}
                  >
                    Room mode
                  </button>
                )}
                {householdEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setHouseholdOpen(true);
                      setMirrorControlsOpen(false);
                    }}
                  >
                    Household
                  </button>
                )}
                {localVoiceEnabled &&
                  window.location.hostname === 'localhost' &&
                  personalMirror &&
                  !passkeyRegistered && (
                    <button
                      type="button"
                      disabled={mirrorPairingBusy}
                      onClick={() => void handleHelloSetup()}
                    >
                      Set up Windows Hello
                    </button>
                  )}
                {localVoiceEnabled &&
                  personalMirror &&
                  mirrorPairingMessage && (
                    <p role="status">{mirrorPairingMessage}</p>
                  )}
                {localVoiceEnabled && !personalMirror && passkeyRegistered && (
                  <button
                    type="button"
                    disabled={mirrorPairingBusy}
                    onClick={() => void handleHelloUnlock()}
                  >
                    Unlock with Windows Hello
                  </button>
                )}
                {!isDemoMode && !personalMirror && (
                  <div className="mirrage-unlock grid max-w-72 gap-2 text-sm">
                    {identityPrincipal?.device_type === 'mirror' ? (
                      mirrorCode && mirrorCode.expiresAt > now.getTime() ? (
                        <>
                          <p>
                            Open this address on your enrolled phone, then enter
                            the code.
                          </p>
                          <p className="break-all text-xs text-white/70">
                            {window.location.origin +
                              window.location.pathname +
                              '?phone-approval=1'}
                          </p>
                          <code className="text-lg font-semibold tracking-widest">
                            {mirrorCode.code.match(/.{4}/g)?.join(' ')}
                          </code>
                          <button
                            className="mirrage-privacy-lock min-h-11 rounded-full border border-white/25 px-4"
                            type="button"
                            disabled={mirrorPairingBusy}
                            onClick={() => void finishMirrorUnlock()}
                          >
                            Finish unlock
                          </button>
                        </>
                      ) : (
                        <button
                          className="mirrage-privacy-lock min-h-11 rounded-full border border-white/25 px-4"
                          type="button"
                          disabled={mirrorPairingBusy}
                          onClick={() => void requestMirrorApproval()}
                        >
                          {mirrorCode ? 'Get a new code' : 'Unlock with phone'}
                        </button>
                      )
                    ) : (
                      <>
                        <button
                          className="min-h-11 text-left underline"
                          type="button"
                          aria-expanded={mirrorDeviceSetup}
                          onClick={() =>
                            setMirrorDeviceSetup(!mirrorDeviceSetup)
                          }
                        >
                          Set up enrolled mirror
                        </button>
                        {mirrorDeviceSetup && (
                          <form
                            className="grid gap-2"
                            onSubmit={handleIdentityTokenSubmit}
                          >
                            <input
                              className="min-h-11 rounded border border-white/25 px-2"
                              type="password"
                              aria-label="Enrolled mirror device token"
                              autoComplete="off"
                              spellCheck={false}
                              value={identityTokenDraft}
                              onChange={(event) =>
                                setIdentityTokenDraft(event.target.value)
                              }
                            />
                            <button
                              className="min-h-11 rounded border border-white/25 px-2"
                              type="submit"
                              disabled={
                                identityState.isLoading ||
                                !identityTokenDraft.trim()
                              }
                            >
                              Connect enrolled mirror
                            </button>
                            {identityState.error && (
                              <p role="status">{identityState.error}</p>
                            )}
                          </form>
                        )}
                      </>
                    )}
                    {mirrorPairingMessage && (
                      <p role="status">{mirrorPairingMessage}</p>
                    )}
                  </div>
                )}
              </div>
            }
            privateFocusAllowed={privateFocusAllowed}
          />
        ) : (
          <HomeState
            backendLabel={backendLabel}
            calendarSummary={calendarSummary}
            contextSummary={contextSummary}
            currentDate={currentDate}
            currentTime={currentTime}
            identityName={identityPrincipal?.display_name ?? null}
            assistantOrbState={assistantOrbState}
            onOpen={openFocus}
            presenceDetail={presenceDetail}
            smartHomeSummary={smartHomeSummary}
            systemLabel={systemLabel}
            voiceLabel={voiceLabel}
            weather={weather}
            weatherSummary={weatherSummary}
          />
        )}
      </section>

      <section
        ref={mirrorFocusSection}
        data-mirror-request
        className={`absolute inset-x-4 top-8 transition-all duration-500 md:inset-x-8 md:top-10 ${
          activeView === 'home'
            ? 'pointer-events-none translate-y-8 opacity-0 blur-sm'
            : 'translate-y-0 opacity-100'
        }`}
        aria-hidden={activeView === 'home'}
        inert={activeView === 'home'}
      >
        {activeView === 'weather' && (
          <WeatherFocus
            backendState={backendState}
            onClose={closeFocus}
            weather={weather}
          />
        )}

        {activeView === 'assistant' && privateFocusAllowed && (
          <AssistantFocus
            assistantOrbState={assistantOrbState}
            assistantBusy={assistantBusy}
            assistantError={assistantError}
            assistantMessages={assistantMessages}
            assistantProvider={assistantProvider}
            draft={draft}
            isMirrorMode={isMirrorMode}
            microphoneReady={microphoneReady}
            onClose={closeFocus}
            onDraftChange={setDraft}
            onStartVoice={startVoiceCapture}
            onStopVoice={stopVoiceCapture}
            onSubmit={handleAssistantSubmit}
            onStopSpeech={stopSpeech}
            onTestSpeech={testSpeechOutput}
            onTtsMutedChange={handleTtsMutedChange}
            onTtsVoiceChange={handleTtsVoiceChange}
            ttsMuted={ttsMuted}
            ttsSpeaking={ttsSpeaking}
            ttsSupported={ttsSupported}
            ttsVoiceURI={ttsVoiceURI}
            ttsVoices={ttsVoices}
            presenceDetail={presenceDetail}
            presenceError={presenceError}
            presenceSettings={presenceSettings}
            wakeEngineStatus={wakeEngineStatus}
            voiceError={voiceError}
            voiceInterimTranscript={voiceInterimTranscript}
            voiceListening={voiceListening}
            voiceSupported={voiceSupported}
            voiceTranscript={voiceTranscript}
          />
        )}

        {activeView === 'media' && privateFocusAllowed && (
          <MediaFocus
            loginUrl={getSpotifyLoginUrl()}
            onClose={closeFocus}
            onRefresh={() => void refreshSpotify()}
            onSpotifyAction={(action) => void handleSpotifyAction(action)}
            spotifyPlayback={spotifyPlayback}
            spotifyState={spotifyState}
            spotifyStatus={spotifyStatus}
          />
        )}

        {activeView === 'calendar' && privateFocusAllowed && (
          <CalendarFocus
            calendarState={calendarState}
            calendarStatus={calendarStatus}
            loginUrl={getCalendarLoginUrl()}
            onClose={closeFocus}
            onRefresh={() => void refreshCalendar()}
            today={calendarToday}
            upcoming={calendarUpcoming}
          />
        )}

        {activeView === 'context' && (
          <ContextFocus
            context={dailyContext}
            contextState={contextState}
            onClose={closeFocus}
            onRefresh={() => void refreshContext()}
            sample={isDemoMode}
            privateSourcesAllowed={privateFocusAllowed}
          />
        )}

        {activeView === 'smart-home' && privateFocusAllowed && (
          <SmartHomeFocus
            demo={isDemoMode}
            entities={smartHomeEntities}
            onBrightnessObserved={(updated) =>
              setSmartHomeEntities((current) =>
                current
                  ? {
                      ...current,
                      items: current.items.map((item) =>
                        item.entity_id === updated.entity_id ? updated : item,
                      ),
                    }
                  : current,
              )
            }
            onClose={closeFocus}
            onEntityAction={(entity, action) =>
              void handleSmartHomeEntityAction(entity, action)
            }
            onRefresh={() => void refreshSmartHome()}
            onSceneActivate={(entity) =>
              void handleSmartHomeSceneActivate(entity)
            }
            sensors={smartHomeSensors}
            smartHomeState={smartHomeState}
            status={smartHomeStatus}
          />
        )}

        {activeView === 'identity' && !isMirrorMode && (
          <IdentityFocus
            auditEvents={auditEvents}
            devices={trustedDevices}
            identityState={identityState}
            enableLocalCameraLab={!isDemoMode}
            onClose={closeFocus}
            onActivateHumanSession={() => void handleActivateHumanSession()}
            onDisableUser={(user) => void handleDisableIdentityUser(user)}
            onDisconnect={handleIdentityDisconnect}
            onEndHumanSession={() => void handleEndHumanSession()}
            onRefresh={() => void refreshIdentity()}
            onRevokeDevice={(device) => void handleRevokeTrustedDevice(device)}
            onTokenChange={setIdentityTokenDraft}
            onTokenSubmit={handleIdentityTokenSubmit}
            pendingApprovals={pendingApprovals}
            principal={identityPrincipal}
            tokenDraft={identityTokenDraft}
            users={identityUsers}
          />
        )}

        {activeView === 'profile' && !isMirrorMode && (
          <RelationshipFocus
            directory={profileDirectory}
            onClose={closeFocus}
            onCreateRelationship={(target, type) =>
              void handleRelationshipCreate(target, type)
            }
            onCreateSharedContext={(input) =>
              void handleSharedContextCreate(input)
            }
            onProfileUpdate={(update) => void handleProfileUpdate(update)}
            onRefresh={() => void refreshPersonalization()}
            onRelationshipAction={(relationship, action) =>
              void handleRelationshipAction(relationship, action)
            }
            onSharedContextAction={(item, action, userId) =>
              void handleSharedContextAccess(item, action, userId)
            }
            principal={identityPrincipal}
            profile={profile}
            relationships={relationships}
            sharedContext={sharedContext}
            state={relationshipState}
            users={identityUsers}
          />
        )}

        {activeView === 'agents' && !isMirrorMode && (
          <AgentWorkspace onClose={closeFocus} />
        )}
      </section>
      {coreSightEnabled && sightDeviceId && (
        <aside className="core-sight-status" aria-label="Camera status">
          <span role="status" data-ready={sightStatus?.state === 'ready'}>
            {sightStatus?.state === 'ready'
              ? 'Camera on'
              : sightStatus?.state === 'starting'
                ? 'Camera starting'
                : sightStatus?.state === 'unavailable'
                  ? 'Camera unavailable'
                  : sightStatus
                    ? 'Camera off'
                    : 'Camera status unknown'}
          </span>
          {(!sightStatus || sightStatus.enabled || sightChanging) && (
            <button
              type="button"
              onClick={() => {
                void changeSightPreference(false).then((line) => {
                  if (line) showAmbientFeedback(line);
                });
              }}
            >
              Turn camera off
            </button>
          )}
        </aside>
      )}
      {householdEnabled && !coreSightEnabled && (
        <RoomVision
          ref={roomVision}
          open={roomVisionOpen}
          onClose={() => setRoomVisionOpen(false)}
        />
      )}
      {householdOpen && householdEnabled && (
        <aside className="mirror-household-panel" aria-label="Household">
          <header>
            <h2>Household</h2>
            <button
              type="button"
              onClick={() => {
                setHouseholdOpen(false);
                setGreetingName('');
                setGreetingRequest(undefined);
              }}
            >
              Close household
            </button>
          </header>
          <button
            type="button"
            onClick={() =>
              speakText(
                'Good evening. I’m Mirrage. At your service, without the fuss.',
                true,
              )
            }
          >
            Hear Mirrage’s voice
          </button>
          {!coreSightEnabled && (
            <HouseholdGreeting
              requested={greetingRequest}
              suggestedName={greetingName}
              manage={personalMirror && identityPrincipal?.role === 'owner'}
              onGreeting={(line) => {
                showAmbientFeedback(line);
                speakText(line, true);
              }}
            />
          )}
          {personalMirror && householdProfile && (
            <HouseholdMemory
              profile={householdProfile}
              owner={identityPrincipal?.role === 'owner'}
              onChange={(result) => {
                householdActionRevision.current += 1;
                setHouseholdProfile(result);
              }}
            />
          )}
          {!personalMirror && (
            <p>
              Family greetings don’t unlock private memories. Use your verified
              profile to see them.
            </p>
          )}
        </aside>
      )}
      {isMirrorMode && localNews && (
        <aside className="mirror-local-news" aria-label="Local headlines">
          <header>
            <h2>{localNews.region} headlines</h2>
            <button type="button" onClick={() => setLocalNews(null)}>
              Close
            </button>
          </header>
          <a href="https://www.bbc.co.uk/news" target="_blank" rel="noreferrer">
            {localNews.source}
          </a>
          <ul>
            {localNews.headlines.map(({ title, url }) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      )}
      {isMirrorMode && ambientFeedback && (
        <p className="mirror-ambient-feedback" role="status">
          {ambientFeedback}
        </p>
      )}
      {isMirrorMode && personalMirror && coreMemoryProposal && (
        <aside
          className="mirror-household-panel"
          aria-label="Review proposed memory"
        >
          <p>{coreMemoryProposal.reason}</p>
          {coreMemoryProposal.previous_value && (
            <p>Currently saved: {coreMemoryProposal.previous_value}</p>
          )}
          <p>
            {coreMemoryProposal.label}: {coreMemoryProposal.value}
          </p>
          <button type="button" onClick={() => void decideCoreMemory(true)}>
            Save memory
          </button>
          <button type="button" onClick={() => void decideCoreMemory(false)}>
            Dismiss
          </button>
        </aside>
      )}
      {localVoiceEnabled && (
        <div className="mirror-local-mic">
          <span role="status">
            {!localMicWantsOn && localMicStatus !== 'error'
              ? 'Mic off'
              : localMicStatus === 'error'
                ? voiceError
                : localMicStatus === 'gesture'
                  ? 'Browser paused the microphone'
                  : localMicStatus === 'ready'
                    ? voiceAudioActive
                      ? 'Listening for your command'
                      : 'Mic on · Say “Mirrage”'
                    : 'Allow microphone access for the local voice test'}
          </span>
          {localMicStatus === 'gesture' && localMicWantsOn ? (
            <button
              type="button"
              onClick={() => localInputRef.current?.resume()}
            >
              Resume mic
            </button>
          ) : localMicWantsOn ? (
            <button type="button" onClick={stopLocalMic}>
              Mic off
            </button>
          ) : (
            <button type="button" onClick={startLocalMic}>
              Start mic
            </button>
          )}
        </div>
      )}
      {isMirrorMode &&
        voiceAudioActive &&
        (privateFocusAllowed || localVoiceEnabled) && (
          <div className="mirror-listening-edge" role="status">
            <span className="sr-only">Listening</span>
          </div>
        )}
    </main>
  );
}

interface HomeStateProps {
  assistantOrbState: AssistantOrbState;
  backendLabel: string;
  calendarSummary: string;
  contextSummary: string;
  currentDate: string;
  currentTime: string;
  identityName: string | null;
  onOpen: (view: Exclude<FocusView, 'home'>) => void;
  presenceDetail: string;
  smartHomeSummary: string;
  systemLabel: string;
  voiceLabel: string;
  weather: WeatherInfo | null;
  weatherSummary: string;
}

function HomeState({
  assistantOrbState,
  backendLabel,
  calendarSummary,
  contextSummary,
  currentDate,
  currentTime,
  identityName,
  onOpen,
  presenceDetail,
  smartHomeSummary,
  systemLabel,
  voiceLabel,
  weather,
  weatherSummary,
}: HomeStateProps) {
  return (
    <div className="ambient-home min-h-[82vh]">
      <header className="ambient-home-clock">
        <div>
          <p className={labelClass}>Mirrage</p>
          <h1 className="mt-4 text-[4.5rem] font-semibold leading-none tracking-normal text-text sm:text-[7rem] md:text-[11rem]">
            {currentTime}
          </h1>
          <p className="mt-4 text-lg text-muted">{currentDate}</p>
        </div>
      </header>

      <section className="ambient-home-weather" aria-label="Weather">
        <button
          type="button"
          className="text-left"
          onClick={() => onOpen('weather')}
        >
          <span className={labelClass}>Weather</span>
          <strong>{formatTemperature(weather)}</strong>
          <span>{weatherSummary}</span>
        </button>
      </section>

      <section className="ambient-presence" aria-label="Assistant status">
        <button
          type="button"
          onClick={() => onOpen('assistant')}
          className={`ambient-presence-button ambient-presence-${assistantOrbState}`}
        >
          <span>Mirrage</span>
          <strong>{voiceLabel}</strong>
        </button>
        <div className="presence-wave" aria-hidden="true" />
      </section>

      <nav className="ambient-word-nav" aria-label="Ambient focus controls">
        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('weather')}
        >
          Weather
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('assistant')}
        >
          Assistant
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('media')}
        >
          Media
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('calendar')}
        >
          Calendar
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('context')}
        >
          Context
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('smart-home')}
        >
          Home
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('identity')}
        >
          Identity
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('profile')}
        >
          Profile
        </button>

        <button
          type="button"
          className={focusButtonBase}
          onClick={() => onOpen('agents')}
        >
          Agents
        </button>
      </nav>

      <footer className="ambient-home-status">
        <p>
          {identityName ? `Signed in as ${identityName}` : 'Anonymous session'}
        </p>
        <p>{backendLabel}</p>
        <p>{voiceLabel}</p>
        <p>{presenceDetail}</p>
        <p>{calendarSummary}</p>
        <p>{contextSummary}</p>
        <p>{smartHomeSummary}</p>
        <p>{systemLabel}</p>
      </footer>
    </div>
  );
}

interface MirrorHomeStateProps {
  showControls: boolean;
  onShowControlsChange: (value: boolean) => void;
  onSilentChange: (value: boolean) => void;
  silent: boolean;
  onOpen: (view: Exclude<FocusView, 'home'>) => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
  privacy: ReactNode;
  privateFocusAllowed: boolean;
  systemChecks: MirrorStartupCheck[];
  voiceBusy: boolean;
  voiceSupported: boolean;
  voiceAvailableInGuest: boolean;
}

function MirrorHomeState({
  showControls,
  onShowControlsChange,
  onSilentChange,
  silent,
  onOpen,
  onStartVoice,
  onStopVoice,
  privacy,
  privateFocusAllowed,
  systemChecks,
  voiceBusy,
  voiceSupported,
  voiceAvailableInGuest,
}: MirrorHomeStateProps) {
  const activator = useRef<HTMLButtonElement>(null);
  const controlsHeading = useRef<HTMLHeadingElement>(null);
  const visible = showControls;

  useEffect(() => {
    if (visible) controlsHeading.current?.focus();
  }, [visible]);

  function closeControls() {
    onShowControlsChange(false);
    window.requestAnimationFrame(() => activator.current?.focus());
  }

  function open(view: Exclude<FocusView, 'home'>) {
    onShowControlsChange(false);
    onOpen(view);
  }

  return (
    <div
      className="mirror-ambient"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && visible) {
          event.preventDefault();
          closeControls();
        }
      }}
    >
      {!visible ? (
        <button
          className="mirror-ambient-activator"
          type="button"
          ref={activator}
          onClick={() => onShowControlsChange(true)}
          aria-label="Open mirror controls"
        >
          <span>Open mirror controls</span>
        </button>
      ) : (
        <div
          className="mirror-ambient-controls"
          aria-labelledby="mirror-controls-title"
        >
          <header>
            <h1 id="mirror-controls-title" ref={controlsHeading} tabIndex={-1}>
              Mirror controls
            </h1>
            <button type="button" onClick={closeControls}>
              Return to mirror
            </button>
          </header>
          {privacy}
          {voiceSupported && (privateFocusAllowed || voiceAvailableInGuest) && (
            <button
              type="button"
              onClick={
                voiceBusy
                  ? onStopVoice
                  : () => {
                      onShowControlsChange(false);
                      onStartVoice();
                    }
              }
            >
              {voiceBusy ? 'Stop listening' : 'Push to talk'}
            </button>
          )}
          <nav aria-label="Show a view">
            <button type="button" onClick={() => open('context')}>
              Daily briefing
            </button>
            <button type="button" onClick={() => open('weather')}>
              Weather
            </button>
            <button
              type="button"
              disabled={!privateFocusAllowed}
              onClick={() => open('calendar')}
            >
              Calendar
            </button>
            <button
              type="button"
              disabled={!privateFocusAllowed}
              onClick={() => open('media')}
            >
              Music
            </button>
            <button
              type="button"
              disabled={!privateFocusAllowed}
              onClick={() => open('smart-home')}
            >
              Lights and home
            </button>
            <button
              type="button"
              disabled={!privateFocusAllowed}
              onClick={() => open('assistant')}
            >
              Assistant
            </button>
          </nav>
          <details>
            <summary>Voice and setup</summary>
            <label className="mirror-silent-switch">
              <input
                type="checkbox"
                checked={silent}
                onChange={(event) => onSilentChange(event.target.checked)}
              />
              Silent mode
            </label>
            <AmbientGreetingPreview />
          </details>
          <details>
            <summary>Connection status</summary>
            <dl>
              {systemChecks.map((check) => (
                <div key={check.label}>
                  <dt>{check.label}</dt>
                  <dd>{check.status}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </div>
  );
}

interface WeatherFocusProps {
  backendState: BackendState;
  onClose: () => void;
  weather: WeatherInfo | null;
}

function WeatherFocus({ backendState, onClose, weather }: WeatherFocusProps) {
  const weatherOnline = !backendState.error && weather?.status === 'online';

  return (
    <div className={focusPanelClass}>
      <FocusHeader
        eyebrow="Weather"
        onClose={onClose}
        title={weatherOnline ? weather.location : 'Weather unavailable'}
      />

      <div className="ambient-weather-scene">
        <p className="ambient-temperature">{formatTemperature(weather)}</p>
        <p className="ambient-condition">
          {weatherOnline
            ? weather.condition
            : 'Weather data is not available right now.'}
        </p>
        <div className="ambient-detail-line">
          <span>Open-Meteo via backend</span>
          <span>{formatUpdated(weather?.updated)}</span>
          <span>
            {weatherOnline ? 'Forecast source online' : 'Fallback state active'}
          </span>
        </div>
      </div>
    </div>
  );
}

type BriefingSource =
  | 'live'
  | 'sample'
  | 'private'
  | 'missing'
  | 'local'
  | 'reported';

const briefingSourceLabels: Record<BriefingSource, string> = {
  live: 'Live',
  sample: 'Sample',
  private: 'Hidden',
  missing: 'Unavailable',
  local: 'On device',
  reported: 'Last report',
};

function BriefingSourceBadge({ source }: { source: BriefingSource }) {
  return (
    <span className="briefing-source" data-state={source}>
      {briefingSourceLabels[source]}
    </span>
  );
}

interface ContextFocusProps {
  context: DailyContext | null;
  contextState: ContextUiState;
  onClose: () => void;
  onRefresh: () => void;
  sample: boolean;
  privateSourcesAllowed: boolean;
}

function ContextFocus({
  context,
  contextState,
  onClose,
  onRefresh,
  sample,
  privateSourcesAllowed,
}: ContextFocusProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  // A failed refresh must never present old data as a current briefing.
  const current = contextState.error || contextState.isLoading ? null : context;
  const weather = current?.weather;
  const calendar = current?.calendar;
  const memory = current?.memory;
  const calendarHidden =
    !privateSourcesAllowed || calendar?.status === 'not_authorized';
  const memoryHidden =
    !privateSourcesAllowed || memory?.status === 'not_authorized';
  const weatherReady =
    (weather?.status === 'online' || (sample && weather?.status === 'ready')) &&
    weather.temperature_c !== null;
  const calendarReady =
    !calendarHidden && calendar?.status === 'ready' && calendar.authenticated;
  const todayEvents = calendarReady ? calendar.today_events : [];
  const memoryReady =
    !memoryHidden && (memory?.status === 'ready' || memory?.status === 'empty');
  const suggestion = current?.suggested_focus.find(
    (item) =>
      (item.source === 'calendar' && todayEvents.length > 0) ||
      (item.source === 'memory' && memoryReady),
  );
  const date = current?.date ? new Date(current.date + 'T12:00:00') : null;
  const briefingDate =
    date && Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(date)
      : null;

  return (
    <div className={focusPanelClass}>
      <header className="ambient-focus-header">
        <div>
          <p className={labelClass}>Daily briefing</p>
          <h1 ref={heading} tabIndex={-1} className="briefing-heading">
            Good Morning
          </h1>
        </div>
        <button type="button" onClick={onClose} className="ambient-close">
          Back to mirror
        </button>
      </header>

      <section className="ambient-briefing" aria-label="Daily briefing">
        <div className="ambient-briefing-lead">
          <span className="briefing-kicker">
            {briefingDate ?? 'At a glance'}
          </span>
          <p role="status">
            {sample
              ? 'You’re viewing a fictional briefing. No personal data is connected.'
              : contextState.error
                ? 'The briefing is unavailable right now. Try refreshing.'
                : contextState.isLoading
                  ? 'Checking your briefing…'
                  : 'The day ahead, in one glance.'}
          </p>
        </div>

        <dl className="ambient-briefing-list">
          <div>
            <dt>
              Weather{' '}
              <BriefingSourceBadge
                source={
                  weatherReady ? (sample ? 'sample' : 'reported') : 'missing'
                }
              />
            </dt>
            <dd>
              {weatherReady
                ? weather.summary
                : 'No weather report is available.'}
            </dd>
          </div>
          <div>
            <dt>
              Schedule{' '}
              <BriefingSourceBadge
                source={
                  calendarHidden
                    ? 'private'
                    : calendarReady
                      ? sample
                        ? 'sample'
                        : 'live'
                      : 'missing'
                }
              />
            </dt>
            <dd>
              {calendarHidden
                ? 'Calendar details are hidden.'
                : calendarReady
                  ? todayEvents.length > 0
                    ? calendar.message
                    : 'No events were returned for today.'
                  : calendar?.status === 'not_configured' ||
                      calendar?.status === 'not_authenticated'
                    ? 'Calendar is not connected.'
                    : 'Today’s schedule could not be checked.'}
            </dd>
          </div>
          <div>
            <dt>
              Suggested focus{' '}
              <BriefingSourceBadge
                source={
                  suggestion
                    ? sample
                      ? 'sample'
                      : suggestion.source === 'memory'
                        ? 'local'
                        : 'live'
                    : memoryHidden && calendarHidden
                      ? 'private'
                      : 'missing'
                }
              />
            </dt>
            <dd>
              {suggestion ? (
                <>
                  <strong>{suggestion.title}</strong>
                  <br />
                  {suggestion.reason}
                </>
              ) : (
                'No personal focus suggestion to show.'
              )}
            </dd>
          </div>
        </dl>

        {todayEvents.length > 0 && (
          <div className="ambient-briefing-events">
            <p className={labelClass}>
              Today{todayEvents.length > 4 ? ' · first four events' : ''}
            </p>
            <CalendarEventList events={todayEvents.slice(0, 4)} mode="today" />
          </div>
        )}
      </section>

      <div className="ambient-quiet-actions">
        <button
          type="button"
          onClick={onRefresh}
          disabled={contextState.isLoading}
          className="ambient-text-button"
        >
          {contextState.isLoading ? 'Checking…' : 'Refresh briefing'}
        </button>
      </div>
    </div>
  );
}

interface CalendarFocusProps {
  calendarState: CalendarUiState;
  calendarStatus: CalendarStatus | null;
  loginUrl: string;
  onClose: () => void;
  onRefresh: () => void;
  today: CalendarSchedule | null;
  upcoming: CalendarSchedule | null;
}

function CalendarFocus({
  calendarState,
  calendarStatus,
  loginUrl,
  onClose,
  onRefresh,
  today,
  upcoming,
}: CalendarFocusProps) {
  const isConfigured = calendarStatus?.configured ?? false;
  const isAuthenticated = calendarStatus?.authenticated ?? false;
  const todayEvents = today?.events ?? [];
  const upcomingEvents = upcoming?.events ?? [];
  const title = isAuthenticated
    ? 'Today'
    : isConfigured
      ? 'Connect Calendar'
      : 'Calendar setup';

  return (
    <div className={focusPanelClass}>
      <FocusHeader eyebrow="Calendar" onClose={onClose} title={title} />

      <div className="ambient-quiet-actions">
        <button
          type="button"
          onClick={onRefresh}
          disabled={calendarState.isLoading}
          className="ambient-text-button"
        >
          {calendarState.isLoading ? 'Refreshing' : 'Refresh'}
        </button>
        <p>{calendarStatus?.message ?? 'Checking Google Calendar.'}</p>
      </div>

      {calendarState.error && (
        <p className="ambient-warning">{calendarState.error}</p>
      )}

      {!isAuthenticated ? (
        <section className="ambient-onboarding">
          <p className={labelClass}>Calendar</p>
          <h2>
            {isConfigured
              ? 'Bring today into the glass.'
              : 'Add Calendar credentials to begin.'}
          </h2>
          <p>
            {isConfigured
              ? 'Connect Google Calendar and Mirrage will show your day as a quiet timeline, not a settings panel.'
              : 'The backend is ready for a read-only Google Calendar connection when credentials are available.'}
          </p>
          {isConfigured && (
            <a href={loginUrl} className="ambient-text-button">
              Connect Google Calendar
            </a>
          )}
        </section>
      ) : (
        <section className="ambient-calendar-scene">
          <div className="ambient-calendar-summary">
            <span>{today?.date ?? 'Schedule not loaded'}</span>
            <p>
              {todayEvents.length > 0
                ? `${todayEvents.length} event${todayEvents.length === 1 ? '' : 's'} today`
                : 'No events today'}
            </p>
          </div>

          {todayEvents.length > 0 ? (
            <CalendarEventList events={todayEvents} mode="today" />
          ) : (
            <p className="ambient-empty-line">Your daily schedule is clear.</p>
          )}

          <div className="ambient-upcoming">
            <p className={labelClass}>Upcoming</p>
            <p>{upcoming?.message ?? 'Next events appear after connection.'}</p>
            {upcomingEvents.length > 0 && (
              <CalendarEventList
                events={upcomingEvents.slice(0, 5)}
                mode="upcoming"
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function CalendarEventList({
  events,
  mode,
}: {
  events: CalendarEvent[];
  mode: 'today' | 'upcoming';
}) {
  return (
    <div className="ambient-timeline">
      {events.map((event) => (
        <article className="ambient-event" key={`${event.id}-${event.start}`}>
          <time>
            {mode === 'today'
              ? formatCalendarEventTime(event)
              : formatCalendarEventDateTime(event)}
          </time>
          <div>
            <h2>{event.title}</h2>
            {event.location && <p>{event.location}</p>}
          </div>

          {event.html_link && (
            <a href={event.html_link} target="_blank" rel="noreferrer">
              Open
            </a>
          )}
        </article>
      ))}
    </div>
  );
}

interface AssistantFocusProps {
  assistantOrbState: AssistantOrbState;
  assistantBusy: boolean;
  assistantError: string | null;
  assistantMessages: AssistantMessage[];
  assistantProvider: string | null;
  draft: string;
  isMirrorMode: boolean;
  microphoneReady: boolean;
  onClose: () => void;
  onDraftChange: (value: string) => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onStopSpeech: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTestSpeech: () => void;
  onTtsMutedChange: (value: boolean) => void;
  onTtsVoiceChange: (value: string) => void;
  presenceDetail: string;
  presenceError: string | null;
  presenceSettings: PresenceSettings | null;
  wakeEngineStatus: WakeEngineStatus | null;
  ttsMuted: boolean;
  ttsSpeaking: boolean;
  ttsSupported: boolean;
  ttsVoiceURI: string;
  ttsVoices: SpeechSynthesisVoice[];
  voiceError: string | null;
  voiceInterimTranscript: string;
  voiceListening: boolean;
  voiceSupported: boolean;
  voiceTranscript: string;
}

function AssistantFocus({
  assistantOrbState,
  assistantBusy,
  assistantError,
  assistantMessages,
  assistantProvider,
  draft,
  isMirrorMode,
  microphoneReady,
  onClose,
  onDraftChange,
  onStartVoice,
  onStopVoice,
  onStopSpeech,
  onSubmit,
  onTestSpeech,
  onTtsMutedChange,
  onTtsVoiceChange,
  presenceDetail,
  presenceError,
  presenceSettings,
  wakeEngineStatus,
  ttsMuted,
  ttsSpeaking,
  ttsSupported,
  ttsVoiceURI,
  ttsVoices,
  voiceError,
  voiceInterimTranscript,
  voiceListening,
  voiceSupported,
  voiceTranscript,
}: AssistantFocusProps) {
  const voiceButtonLabel = voiceListening ? 'Stop listening' : 'Push to talk';
  const speechStatus = !ttsSupported
    ? 'Speech output is not supported in this browser.'
    : ttsMuted
      ? 'Speech output is muted.'
      : ttsSpeaking
        ? 'Speaking assistant response.'
        : 'Assistant replies will be spoken aloud.';
  const latestUserMessage = [...assistantMessages]
    .reverse()
    .find((message) => message.role === 'user');
  const latestAssistantMessage = [...assistantMessages]
    .reverse()
    .find((message) => message.role === 'assistant');
  const stateCopy: Record<AssistantOrbState, string> = {
    error: 'Something needs attention.',
    idle: 'Ready when you are.',
    listening: 'Listening for your request.',
    returning: 'Settling back into the mirror.',
    sleeping: 'Mirror is resting.',
    speaking: 'Speaking the response.',
    thinking: 'Composing a response.',
    wake: 'Wake phrase detected.',
  };
  const transcriptText =
    voiceTranscript ||
    voiceInterimTranscript ||
    latestUserMessage?.text ||
    'Say something when you are ready.';
  const replyText = latestAssistantMessage?.text ?? 'Standing by.';
  const transcriptLabel = voiceListening
    ? 'Listening'
    : assistantBusy
      ? 'Processing'
      : ttsSpeaking
        ? 'Speaking'
        : 'Transcript';

  return (
    <div
      className={`${focusPanelClass} ambient-assistant-focus ${
        isMirrorMode ? 'ambient-assistant-mirror' : ''
      }`}
    >
      <FocusHeader eyebrow="Assistant" onClose={onClose} title="Conversation" />

      <section className="ambient-conversation">
        <button
          type="button"
          className={`ambient-presence-button ambient-presence-${assistantOrbState}`}
          onClick={voiceListening ? onStopVoice : onStartVoice}
          disabled={!voiceSupported || assistantBusy}
          aria-label={voiceButtonLabel}
        >
          <span>Mirrage</span>
          <strong>{formatStatus(assistantOrbState)}</strong>
        </button>
        <div
          className={`assistant-presence-field assistant-presence-${assistantOrbState}`}
          aria-hidden="true"
        >
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <p className="assistant-state-copy">{stateCopy[assistantOrbState]}</p>

        <div className="ambient-transcript">
          <p className={labelClass}>{transcriptLabel}</p>
          <p>{transcriptText}</p>
        </div>

        <div className="ambient-reply">
          <p className={labelClass}>Mirrage</p>
          <p>{replyText}</p>
          {latestAssistantMessage?.meta && (
            <span>{latestAssistantMessage.meta}</span>
          )}
        </div>
      </section>

      <form onSubmit={onSubmit} className="ambient-assistant-input">
        <input
          type="text"
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          placeholder="Type quietly to Mirrage"
          aria-label="Message the assistant"
        />
        <button type="submit" disabled={assistantBusy}>
          {assistantBusy ? 'Sending' : 'Send'}
        </button>
      </form>

      <div className="ambient-assistant-tools">
        <button
          type="button"
          onClick={voiceListening ? onStopVoice : onStartVoice}
          disabled={!voiceSupported || assistantBusy}
        >
          {voiceButtonLabel}
        </button>
        <button
          type="button"
          onClick={() => onTtsMutedChange(!ttsMuted)}
          disabled={!ttsSupported}
        >
          {ttsMuted ? 'Unmute' : 'Mute'}
        </button>
        <button
          type="button"
          onClick={onStopSpeech}
          disabled={!ttsSupported || !ttsSpeaking}
        >
          Stop speech
        </button>
        <button
          type="button"
          onClick={onTestSpeech}
          disabled={!ttsSupported || ttsMuted}
        >
          Test voice
        </button>
      </div>

      <label className="ambient-voice-select">
        Voice
        <select
          value={ttsVoiceURI}
          onChange={(event) => onTtsVoiceChange(event.target.value)}
          disabled={!ttsSupported || ttsVoices.length === 0}
        >
          <option value="">System default</option>
          {ttsVoices.map((voice) => (
            <option value={voice.voiceURI} key={voice.voiceURI}>
              {voice.name} ({voice.lang})
            </option>
          ))}
        </select>
      </label>

      {!isMirrorMode && (
        <section
          className="ambient-presence-settings"
          aria-label="Presence settings"
        >
          <p className={labelClass}>Presence</p>
          <p>{presenceDetail}</p>
          <p>
            Wake phrase:{' '}
            <strong>{presenceSettings?.wake_phrase ?? 'Hey Mirrage'}</strong>
          </p>
          <p>
            Engine:{' '}
            <strong>{presenceSettings?.wake_word_engine ?? 'adapter'}</strong>
            {wakeWordConfig.browserListenerEnabled
              ? ' with experimental browser listener enabled'
              : ' with local adapter expected'}
          </p>
          <p>
            Local wake engine:{' '}
            <strong>
              {wakeEngineStatus
                ? `${formatStatus(wakeEngineStatus.status)} / ${wakeEngineStatus.provider}`
                : 'Checking'}
            </strong>
          </p>
          <p>
            Wake model:{' '}
            <strong>
              {wakeEngineStatus?.model_configured
                ? 'Configured'
                : 'Not configured'}
            </strong>
          </p>
        </section>
      )}

      <p className="ambient-assistant-status">
        {presenceError ??
          voiceError ??
          assistantError ??
          (voiceSupported
            ? microphoneReady
              ? `${speechStatus} Provider: ${assistantProvider ?? 'waiting'}.`
              : 'Microphone permission is requested on first use.'
            : 'Speech recognition is not supported in this browser.')}
      </p>
    </div>
  );
}

interface MediaFocusProps {
  loginUrl: string;
  onClose: () => void;
  onRefresh: () => void;
  onSpotifyAction: (action: 'play' | 'pause' | 'next' | 'previous') => void;
  spotifyPlayback: SpotifyPlayback | null;
  spotifyState: SpotifyUiState;
  spotifyStatus: SpotifyStatus | null;
}

function MediaFocus({
  loginUrl,
  onClose,
  onRefresh,
  onSpotifyAction,
  spotifyPlayback,
  spotifyState,
  spotifyStatus,
}: MediaFocusProps) {
  const isConfigured = spotifyStatus?.configured ?? false;
  const isAuthenticated = spotifyStatus?.authenticated ?? false;
  const hasPlayback =
    isAuthenticated &&
    spotifyPlayback !== null &&
    spotifyPlayback.title !== null &&
    spotifyPlayback.status !== 'no_active_playback';
  const progressPercent =
    spotifyPlayback?.progress_ms != null &&
    spotifyPlayback.duration_ms != null &&
    spotifyPlayback.duration_ms > 0
      ? Math.min(
          100,
          Math.round(
            (spotifyPlayback.progress_ms / spotifyPlayback.duration_ms) * 100,
          ),
        )
      : 0;
  const playPauseAction = spotifyPlayback?.is_playing ? 'pause' : 'play';
  const playPauseLabel = spotifyPlayback?.is_playing ? 'Pause' : 'Play';
  const controlsDisabled = spotifyState.isLoading || !isAuthenticated;

  return (
    <div className={focusPanelClass}>
      <FocusHeader eyebrow="Media" onClose={onClose} title="Now playing" />

      <div
        className={`ambient-media-scene ${spotifyPlayback?.artwork_url ? '' : 'ambient-media-scene-empty'}`}
      >
        {spotifyPlayback?.artwork_url && (
          <div className="ambient-artwork">
            <img
              src={spotifyPlayback.artwork_url}
              alt={spotifyPlayback.album ?? 'Spotify album artwork'}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className="ambient-media-copy">
          <p className={labelClass}>
            {isAuthenticated ? 'Spotify connected' : 'Spotify integration'}
          </p>
          <h2>
            {hasPlayback
              ? spotifyPlayback.title
              : isConfigured
                ? 'Connect Spotify'
                : 'Setup needed'}
          </h2>
          <p>
            {hasPlayback
              ? spotifyPlayback.artist
              : isConfigured
                ? 'Authorize your account to control playback.'
                : 'Add Spotify credentials to the backend environment.'}
          </p>

          {hasPlayback && (
            <div className="ambient-playback">
              <p>{spotifyPlayback.album}</p>
              <p>
                {spotifyPlayback.device_name
                  ? `${spotifyPlayback.device_name} (${spotifyPlayback.device_type ?? 'device'})`
                  : 'No active device reported'}
              </p>
              <div>
                <div className="ambient-progress">
                  <span style={{ width: `${progressPercent}%` }} />
                </div>
                <div className="ambient-progress-time">
                  <span>{formatDuration(spotifyPlayback.progress_ms)}</span>
                  <span>{formatDuration(spotifyPlayback.duration_ms)}</span>
                </div>
              </div>
            </div>
          )}

          {!hasPlayback && (
            <p className="ambient-empty-line">
              {isAuthenticated
                ? (spotifyPlayback?.message ??
                  'Start Spotify on one of your devices, then refresh this view.')
                : 'Spotify OAuth runs through the backend so client secrets stay out of the browser.'}
            </p>
          )}

          <div className="ambient-media-controls">
            <button
              type="button"
              onClick={() => onSpotifyAction('previous')}
              disabled={controlsDisabled}
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => onSpotifyAction(playPauseAction)}
              disabled={controlsDisabled}
            >
              {spotifyState.isLoading ? 'Working...' : playPauseLabel}
            </button>
            <button
              type="button"
              onClick={() => onSpotifyAction('next')}
              disabled={controlsDisabled}
            >
              Next
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={spotifyState.isLoading}
            >
              Refresh
            </button>
          </div>

          <div className="ambient-quiet-actions">
            <p>{spotifyStatus?.message ?? 'Checking Spotify connection.'}</p>
            {isConfigured && !isAuthenticated && (
              <a href={loginUrl} className="ambient-text-button">
                Connect Spotify
              </a>
            )}
            {spotifyPlayback?.spotify_url && (
              <a
                href={spotifyPlayback.spotify_url}
                target="_blank"
                rel="noreferrer"
                className="ambient-text-button"
              >
                Open in Spotify
              </a>
            )}
            {spotifyState.actionMessage && (
              <p className="ambient-success">{spotifyState.actionMessage}</p>
            )}
            {spotifyState.error && (
              <p className="ambient-warning">{spotifyState.error}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface SmartHomeFocusProps {
  demo: boolean;
  onBrightnessObserved: (entity: SmartHomeEntity) => void;
  entities: SmartHomeEntitiesResponse | null;
  onClose: () => void;
  onEntityAction: (
    entity: SmartHomeEntity,
    action: 'turn-on' | 'turn-off',
  ) => void;
  onRefresh: () => void;
  onSceneActivate: (entity: SmartHomeEntity) => void;
  sensors: SmartHomeEntitiesResponse | null;
  smartHomeState: SmartHomeUiState;
  status: SmartHomeStatus | null;
}

function SmartHomeFocus({
  demo,
  entities,
  onBrightnessObserved,
  onClose,
  onEntityAction,
  onRefresh,
  onSceneActivate,
  sensors,
  smartHomeState,
  status,
}: SmartHomeFocusProps) {
  const items = entities?.items ?? [];
  const controlItems = items.filter((entity) =>
    ['light', 'switch'].includes(entity.device_type),
  );
  const scenes = items.filter((entity) => entity.device_type === 'scene');
  const sensorItems = sensors?.items ?? [];
  const isReady = status?.enabled && status.configured;
  const title =
    status?.connection_status === 'connected' ? 'Connected Home' : 'Smart Home';

  return (
    <div className={focusPanelClass}>
      <FocusHeader eyebrow="Home" onClose={onClose} title={title} />

      <div className="ambient-quiet-actions">
        <button
          type="button"
          onClick={onRefresh}
          disabled={smartHomeState.isLoading}
          className="ambient-text-button"
        >
          {smartHomeState.isLoading ? 'Refreshing' : 'Refresh'}
        </button>
        <p>
          {status?.message ??
            'Mirrage controls Home Assistant only through backend safety rules.'}
        </p>
      </div>

      {smartHomeState.error && (
        <p className="ambient-warning">{smartHomeState.error}</p>
      )}
      {smartHomeState.actionMessage && (
        <p className="ambient-success">{smartHomeState.actionMessage}</p>
      )}

      {!isReady ? (
        <section className="ambient-onboarding">
          <p className={labelClass}>Home Assistant</p>
          <h2>
            {status?.enabled
              ? 'Add a local Home Assistant connection.'
              : 'Smart home control is off.'}
          </h2>
          <p>
            Set the smart-home environment variables on the backend. Mirrage
            will discover lights, switches, scenes, and sensors after Home
            Assistant is enabled.
          </p>
        </section>
      ) : (
        <section className="ambient-smart-home">
          <div className="ambient-smart-home-lead">
            <span>{formatStatus(status.connection_status)}</span>
            <p>
              {status.entity_count > 0
                ? `${status.entity_count} safe home item${
                    status.entity_count === 1 ? '' : 's'
                  } available.`
                : 'No supported home items were discovered yet.'}
            </p>
          </div>

          <SmartHomeEntitySection
            demo={demo}
            onBrightnessObserved={onBrightnessObserved}
            emptyText="No lights or switches discovered."
            entities={controlItems}
            isBusy={smartHomeState.isLoading}
            onEntityAction={onEntityAction}
            title="Lights and Switches"
          />

          <SmartHomeSceneSection
            emptyText="No scenes discovered."
            isBusy={smartHomeState.isLoading}
            onSceneActivate={onSceneActivate}
            scenes={scenes}
          />

          <SmartHomeSensorSection
            emptyText="No sensors discovered."
            sensors={sensorItems}
          />
        </section>
      )}
    </div>
  );
}

function SmartHomeEntitySection({
  demo,
  onBrightnessObserved,
  emptyText,
  entities,
  isBusy,
  onEntityAction,
  title,
}: {
  demo: boolean;
  onBrightnessObserved: (entity: SmartHomeEntity) => void;
  emptyText: string;
  entities: SmartHomeEntity[];
  isBusy: boolean;
  onEntityAction: (
    entity: SmartHomeEntity,
    action: 'turn-on' | 'turn-off',
  ) => void;
  title: string;
}) {
  return (
    <section className="ambient-smart-home-section">
      <p className={labelClass}>{title}</p>
      {entities.length === 0 ? (
        <p className="ambient-empty-line">{emptyText}</p>
      ) : (
        <div className="ambient-home-control-list">
          {entities.map((entity) => (
            <article className="ambient-home-control" key={entity.entity_id}>
              <div>
                <h2>{entity.name}</h2>
                <p>
                  {entity.room ?? formatStatus(entity.device_type)} /{' '}
                  {formatStatus(entity.state)}
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => onEntityAction(entity, 'turn-on')}
                  disabled={isBusy || !entity.available}
                >
                  On
                </button>
                <button
                  type="button"
                  onClick={() => onEntityAction(entity, 'turn-off')}
                  disabled={isBusy || !entity.available}
                >
                  Off
                </button>
              </div>
              <LightBrightnessControl
                demo={demo}
                disabled={isBusy}
                entity={entity}
                onObserved={onBrightnessObserved}
              />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function SmartHomeSceneSection({
  emptyText,
  isBusy,
  onSceneActivate,
  scenes,
}: {
  emptyText: string;
  isBusy: boolean;
  onSceneActivate: (entity: SmartHomeEntity) => void;
  scenes: SmartHomeEntity[];
}) {
  return (
    <section className="ambient-smart-home-section">
      <p className={labelClass}>Scenes</p>
      {scenes.length === 0 ? (
        <p className="ambient-empty-line">{emptyText}</p>
      ) : (
        <div className="ambient-home-scene-list">
          {scenes.map((scene) => (
            <button
              type="button"
              key={scene.entity_id}
              onClick={() => onSceneActivate(scene)}
              disabled={isBusy || !scene.available}
            >
              <span>{scene.name}</span>
              <small>Activate</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function SmartHomeSensorSection({
  emptyText,
  sensors,
}: {
  emptyText: string;
  sensors: SmartHomeEntity[];
}) {
  return (
    <section className="ambient-smart-home-section">
      <p className={labelClass}>Sensors</p>
      {sensors.length === 0 ? (
        <p className="ambient-empty-line">{emptyText}</p>
      ) : (
        <div className="ambient-home-sensors">
          {sensors.map((sensor) => (
            <article key={sensor.entity_id}>
              <span>{sensor.name}</span>
              <strong>{formatStatus(sensor.state)}</strong>
              <small>{formatUpdated(sensor.last_updated)}</small>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

interface RelationshipFocusProps {
  directory: VisibleProfile[];
  onClose: () => void;
  onCreateRelationship: (targetUserId: string, type: string) => void;
  onCreateSharedContext: (input: {
    context_type: SharedContextItem['context_type'];
    title: string;
    value: string;
    visibility: SharedContextItem['visibility'];
  }) => void;
  onProfileUpdate: (update: PersonalizationProfileUpdate) => void;
  onRefresh: () => void;
  onRelationshipAction: (
    relationship: Relationship,
    action: 'accept' | 'reject' | 'archive',
  ) => void;
  onSharedContextAction: (
    item: SharedContextItem,
    action: 'archive' | 'share' | 'revoke',
    userId?: string,
  ) => void;
  principal: IdentityPrincipal | null;
  profile: PersonalizationProfile | null;
  relationships: Relationship[];
  sharedContext: SharedContextItem[];
  state: RelationshipUiState;
  users: IdentityUser[];
}

function RelationshipFocus({
  directory,
  onClose,
  onCreateRelationship,
  onCreateSharedContext,
  onProfileUpdate,
  onRefresh,
  onRelationshipAction,
  onSharedContextAction,
  principal,
  profile,
  relationships,
  sharedContext,
  state,
  users,
}: RelationshipFocusProps) {
  const [profileDraft, setProfileDraft] =
    useState<PersonalizationProfile | null>(profile);
  const [relationshipTarget, setRelationshipTarget] = useState('');
  const [relationshipType, setRelationshipType] = useState('friend');
  const [contextTitle, setContextTitle] = useState('');
  const [contextValue, setContextValue] = useState('');
  const [contextType, setContextType] =
    useState<SharedContextItem['context_type']>('plan');
  const [contextVisibility, setContextVisibility] =
    useState<SharedContextItem['visibility']>('private');
  const [shareTarget, setShareTarget] = useState('');

  useEffect(() => setProfileDraft(profile), [profile]);

  const availablePeople = directory.filter(
    (item) => item.user_id !== principal?.user_id,
  );
  const pendingIncoming = relationships.filter(
    (item) =>
      item.status === 'pending' &&
      item.proposed_to_user_id === principal?.user_id,
  );
  const pendingOutgoing = relationships.filter(
    (item) =>
      item.status === 'pending' &&
      item.proposed_by_user_id === principal?.user_id,
  );
  const activeRelationships = relationships.filter(
    (item) => item.status === 'active',
  );

  function personName(userId: string): string {
    const user = users.find((item) => item.public_id === userId);
    if (user) {
      return user.display_name;
    }
    const visible = directory.find((item) => item.user_id === userId);
    const name = visible?.fields.preferred_display_name;
    return typeof name === 'string' ? name : `User ${userId.slice(0, 8)}`;
  }

  function otherUser(relationship: Relationship): string {
    return relationship.user_a_id === principal?.user_id
      ? relationship.user_b_id
      : relationship.user_a_id;
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileDraft) {
      return;
    }
    onProfileUpdate({
      preferred_display_name: profileDraft.preferred_display_name,
      preferred_language: profileDraft.preferred_language,
      response_tone: profileDraft.response_tone,
      response_length: profileDraft.response_length,
      greeting_style: profileDraft.greeting_style,
      humour: profileDraft.humour,
      proactivity: profileDraft.proactivity,
      quiet_hours_start: profileDraft.quiet_hours_start,
      quiet_hours_end: profileDraft.quiet_hours_end,
      time_zone: profileDraft.time_zone,
      spoken_announcements: profileDraft.spoken_announcements,
      personalized_greeting: profileDraft.personalized_greeting,
      cloud_personalization_opt_in: profileDraft.cloud_personalization_opt_in,
      visibility: profileDraft.visibility,
    });
  }

  function submitRelationship(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (relationshipTarget) {
      onCreateRelationship(relationshipTarget, relationshipType);
    }
  }

  function submitContext(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!contextTitle.trim() || !contextValue.trim()) {
      return;
    }
    onCreateSharedContext({
      context_type: contextType,
      title: contextTitle.trim(),
      value: contextValue.trim(),
      visibility: contextVisibility,
    });
    setContextTitle('');
    setContextValue('');
  }

  if (!principal) {
    return (
      <div className={focusPanelClass}>
        <FocusHeader eyebrow="Personal" onClose={onClose} title="Profile" />
        <p className="ambient-empty-line">
          Authenticate a trusted device from Identity before opening private
          preferences.
        </p>
      </div>
    );
  }

  return (
    <div className={`${focusPanelClass} ambient-relationships`}>
      <FocusHeader
        eyebrow="Personal"
        onClose={onClose}
        title="Profile & Relationships"
      />

      {!profileDraft ? (
        <section className="ambient-profile-intro">
          <p className={labelClass}>Private by default</p>
          <h2>Activate your human session to continue.</h2>
          <p>
            A trusted mirror token identifies the device, not the person in
            front of it. Open Identity to make a temporary user selection.
          </p>
        </section>
      ) : (
        <>
          <form className="ambient-profile-form" onSubmit={submitProfile}>
            <section>
              <p className={labelClass}>My Profile</p>
              <div className="ambient-profile-fields">
                <label>
                  Preferred name
                  <input
                    value={profileDraft.preferred_display_name}
                    onChange={(event) =>
                      setProfileDraft({
                        ...profileDraft,
                        preferred_display_name: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Language
                  <input
                    value={profileDraft.preferred_language}
                    onChange={(event) =>
                      setProfileDraft({
                        ...profileDraft,
                        preferred_language: event.target.value,
                      })
                    }
                  />
                </label>
                <ProfileSelect
                  label="Tone"
                  value={profileDraft.response_tone}
                  values={['neutral', 'direct', 'warm', 'formal']}
                  onChange={(value) =>
                    setProfileDraft({
                      ...profileDraft,
                      response_tone:
                        value as PersonalizationProfile['response_tone'],
                    })
                  }
                />
                <ProfileSelect
                  label="Response length"
                  value={profileDraft.response_length}
                  values={['concise', 'balanced', 'detailed']}
                  onChange={(value) =>
                    setProfileDraft({
                      ...profileDraft,
                      response_length:
                        value as PersonalizationProfile['response_length'],
                    })
                  }
                />
                <ProfileSelect
                  label="Greeting"
                  value={profileDraft.greeting_style}
                  values={['none', 'minimal', 'standard', 'warm']}
                  onChange={(value) =>
                    setProfileDraft({
                      ...profileDraft,
                      greeting_style:
                        value as PersonalizationProfile['greeting_style'],
                    })
                  }
                />
                <ProfileSelect
                  label="Proactivity"
                  value={profileDraft.proactivity}
                  values={['silent', 'low', 'standard', 'high']}
                  onChange={(value) =>
                    setProfileDraft({
                      ...profileDraft,
                      proactivity:
                        value as PersonalizationProfile['proactivity'],
                    })
                  }
                />
                <label>
                  Quiet from
                  <input
                    type="time"
                    value={profileDraft.quiet_hours_start ?? ''}
                    onChange={(event) =>
                      setProfileDraft({
                        ...profileDraft,
                        quiet_hours_start: event.target.value || null,
                      })
                    }
                  />
                </label>
                <label>
                  Quiet until
                  <input
                    type="time"
                    value={profileDraft.quiet_hours_end ?? ''}
                    onChange={(event) =>
                      setProfileDraft({
                        ...profileDraft,
                        quiet_hours_end: event.target.value || null,
                      })
                    }
                  />
                </label>
              </div>
              <div className="ambient-profile-toggles">
                <ProfileToggle
                  checked={profileDraft.personalized_greeting}
                  label="Personalized greeting"
                  onChange={(checked) =>
                    setProfileDraft({
                      ...profileDraft,
                      personalized_greeting: checked,
                    })
                  }
                />
                <ProfileToggle
                  checked={profileDraft.spoken_announcements}
                  label="Spoken announcements"
                  onChange={(checked) =>
                    setProfileDraft({
                      ...profileDraft,
                      spoken_announcements: checked,
                    })
                  }
                />
                <ProfileToggle
                  checked={profileDraft.cloud_personalization_opt_in}
                  label="Cloud-safe personalization"
                  onChange={(checked) =>
                    setProfileDraft({
                      ...profileDraft,
                      cloud_personalization_opt_in: checked,
                    })
                  }
                />
              </div>
            </section>

            <section className="ambient-profile-privacy">
              <p className={labelClass}>Privacy Visibility</p>
              <p>
                Private is the default. Relationship labels never grant system
                permissions.
              </p>
              {[
                'preferred_display_name',
                'preferred_language',
                'response_tone',
                'response_length',
              ].map((field) => (
                <ProfileSelect
                  key={field}
                  label={formatStatus(field)}
                  value={profileDraft.visibility[field] ?? 'private'}
                  values={['private', 'relationship', 'household', 'public']}
                  onChange={(value) =>
                    setProfileDraft({
                      ...profileDraft,
                      visibility: {
                        ...profileDraft.visibility,
                        [field]: value as SharedContextItem['visibility'],
                      },
                    })
                  }
                />
              ))}
            </section>
            <button type="submit" disabled={state.isLoading}>
              Save preferences
            </button>
          </form>

          <section className="ambient-relationship-section">
            <p className={labelClass}>Relationships</p>
            <form className="ambient-inline-form" onSubmit={submitRelationship}>
              <select
                value={relationshipTarget}
                onChange={(event) => setRelationshipTarget(event.target.value)}
                aria-label="Relationship user"
              >
                <option value="">Choose a user</option>
                {availablePeople.map((person) => (
                  <option key={person.user_id} value={person.user_id}>
                    {personName(person.user_id)}
                  </option>
                ))}
              </select>
              <select
                value={relationshipType}
                onChange={(event) => setRelationshipType(event.target.value)}
                aria-label="Relationship type"
              >
                {[
                  'partner',
                  'parent',
                  'child',
                  'sibling',
                  'relative',
                  'friend',
                  'close_friend',
                  'colleague',
                  'housemate',
                  'caregiver',
                  'household_member',
                ].map((type) => (
                  <option key={type} value={type}>
                    {formatStatus(type)}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={!relationshipTarget}>
                Request confirmation
              </button>
            </form>

            <RelationshipList
              empty="No active relationships."
              items={activeRelationships}
              personName={personName}
              otherUser={otherUser}
              onAction={onRelationshipAction}
            />
            {pendingIncoming.length > 0 && (
              <RelationshipList
                empty=""
                items={pendingIncoming}
                personName={personName}
                otherUser={otherUser}
                onAction={onRelationshipAction}
                pendingIncoming
              />
            )}
            {pendingOutgoing.length > 0 && (
              <p className="ambient-empty-line">
                {pendingOutgoing.length} request
                {pendingOutgoing.length === 1 ? '' : 's'} waiting for consent.
              </p>
            )}
          </section>

          <section className="ambient-relationship-section">
            <p className={labelClass}>Shared Context</p>
            <p>
              Use this only for non-sensitive plans, reminders, household facts,
              projects, or preferences. Every item has an owner.
            </p>
            <form className="ambient-context-form" onSubmit={submitContext}>
              <input
                value={contextTitle}
                onChange={(event) => setContextTitle(event.target.value)}
                placeholder="Title"
                maxLength={160}
              />
              <textarea
                value={contextValue}
                onChange={(event) => setContextValue(event.target.value)}
                placeholder="Context"
                maxLength={2000}
              />
              <div>
                <select
                  value={contextType}
                  onChange={(event) =>
                    setContextType(
                      event.target.value as SharedContextItem['context_type'],
                    )
                  }
                >
                  {['plan', 'reminder', 'fact', 'project', 'preference'].map(
                    (type) => (
                      <option key={type}>{type}</option>
                    ),
                  )}
                </select>
                <select
                  value={contextVisibility}
                  onChange={(event) =>
                    setContextVisibility(
                      event.target.value as SharedContextItem['visibility'],
                    )
                  }
                >
                  {['private', 'relationship', 'household', 'public'].map(
                    (visibility) => (
                      <option key={visibility}>{visibility}</option>
                    ),
                  )}
                </select>
                <button type="submit">Create private-first context</button>
              </div>
            </form>

            <div className="ambient-shared-list">
              {sharedContext.length === 0 ? (
                <p className="ambient-empty-line">No shared context exists.</p>
              ) : (
                sharedContext.map((item) => (
                  <article key={item.public_id}>
                    <div>
                      <small>
                        {formatStatus(item.context_type)} /{' '}
                        {formatStatus(item.visibility)}
                      </small>
                      <h3>{item.title}</h3>
                      <p>{item.value}</p>
                    </div>
                    {item.owner_user_id === principal.user_id && (
                      <div className="ambient-quiet-actions">
                        <select
                          value={shareTarget}
                          onChange={(event) =>
                            setShareTarget(event.target.value)
                          }
                          aria-label="Share with user"
                        >
                          <option value="">Choose user</option>
                          {availablePeople.map((person) => (
                            <option key={person.user_id} value={person.user_id}>
                              {personName(person.user_id)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!shareTarget}
                          onClick={() =>
                            onSharedContextAction(item, 'share', shareTarget)
                          }
                        >
                          Share
                        </button>
                        {item.shared_with_user_ids.map((userId) => (
                          <button
                            key={userId}
                            type="button"
                            onClick={() =>
                              onSharedContextAction(item, 'revoke', userId)
                            }
                          >
                            Revoke {personName(userId)}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => onSharedContextAction(item, 'archive')}
                        >
                          Archive
                        </button>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>

          <section className="ambient-relationship-section">
            <p className={labelClass}>Household Directory</p>
            <p>
              Only fields each person made visible are shown. Account ownership
              does not reveal private profile fields.
            </p>
            <div className="ambient-directory">
              {directory.map((person) => (
                <p key={person.user_id}>
                  <strong>{personName(person.user_id)}</strong>{' '}
                  <span>
                    {person.visible_fields.map(formatStatus).join(', ')}
                  </span>
                </p>
              ))}
            </div>
          </section>
        </>
      )}

      <div className="ambient-quiet-actions">
        <button type="button" onClick={onRefresh}>
          Refresh
        </button>
      </div>
      {state.message && <p className="ambient-success">{state.message}</p>}
      {state.error && <p className="ambient-warning">{state.error}</p>}
    </div>
  );
}

function ProfileSelect({
  label,
  onChange,
  value,
  values,
}: {
  label: string;
  onChange: (value: string) => void;
  value: string;
  values: string[];
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {values.map((item) => (
          <option key={item} value={item}>
            {formatStatus(item)}
          </option>
        ))}
      </select>
    </label>
  );
}

function ProfileToggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function RelationshipList({
  empty,
  items,
  onAction,
  otherUser,
  pendingIncoming = false,
  personName,
}: {
  empty: string;
  items: Relationship[];
  onAction: (
    relationship: Relationship,
    action: 'accept' | 'reject' | 'archive',
  ) => void;
  otherUser: (relationship: Relationship) => string;
  pendingIncoming?: boolean;
  personName: (userId: string) => string;
}) {
  if (items.length === 0) {
    return empty ? <p className="ambient-empty-line">{empty}</p> : null;
  }
  return (
    <div className="ambient-relationship-list">
      {items.map((relationship) => (
        <article key={relationship.public_id}>
          <div>
            <h3>{personName(otherUser(relationship))}</h3>
            <p>{formatStatus(relationship.relationship_type)}</p>
          </div>
          <div className="ambient-quiet-actions">
            {pendingIncoming ? (
              <>
                <button
                  type="button"
                  onClick={() => onAction(relationship, 'accept')}
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => onAction(relationship, 'reject')}
                >
                  Reject
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onAction(relationship, 'archive')}
              >
                Archive
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

interface IdentityFocusProps {
  auditEvents: AuditEvent[];
  enableLocalCameraLab: boolean;
  devices: TrustedDevice[];
  identityState: IdentityUiState;
  onActivateHumanSession: () => void;
  onClose: () => void;
  onDisableUser: (user: IdentityUser) => void;
  onDisconnect: () => void;
  onEndHumanSession: () => void;
  onRefresh: () => void;
  onRevokeDevice: (device: TrustedDevice) => void;
  onTokenChange: (value: string) => void;
  onTokenSubmit: (event: FormEvent<HTMLFormElement>) => void;
  pendingApprovals: Approval[];
  principal: IdentityPrincipal | null;
  tokenDraft: string;
  users: IdentityUser[];
}

function IdentityFocus({
  auditEvents,
  enableLocalCameraLab,
  devices,
  identityState,
  onActivateHumanSession,
  onClose,
  onDisableUser,
  onDisconnect,
  onEndHumanSession,
  onRefresh,
  onRevokeDevice,
  onTokenChange,
  onTokenSubmit,
  pendingApprovals,
  principal,
  tokenDraft,
  users,
}: IdentityFocusProps) {
  const isOwner = principal?.role === 'owner';

  return (
    <div className={focusPanelClass}>
      <FocusHeader
        eyebrow="Safety"
        onClose={onClose}
        title="Household Identity"
      />

      {enableLocalCameraLab && (
        <section className="ambient-onboarding">
          <FaceRecognitionLab />
        </section>
      )}

      {!principal ? (
        <section className="ambient-identity-login">
          <p className={labelClass}>Trusted Device</p>
          <h2>Authenticate this browser session.</h2>
          <p>
            Use a device token issued by the backend. It stays in memory and is
            cleared when this page closes.
          </p>
          <form onSubmit={onTokenSubmit}>
            <input
              type="password"
              value={tokenDraft}
              onChange={(event) => onTokenChange(event.target.value)}
              placeholder="mrg_..."
              autoComplete="off"
              spellCheck={false}
              aria-label="Trusted-device token"
            />
            <button type="submit" disabled={!tokenDraft.trim()}>
              Authenticate
            </button>
          </form>
        </section>
      ) : (
        <div className="ambient-identity">
          {principal.device_type === 'phone' &&
            principal.authentication_method === 'trusted_device' && (
              <PhoneApproval />
            )}
          <section className="ambient-identity-current">
            <p className={labelClass}>Active Identity</p>
            <h2>{principal.display_name}</h2>
            <p>
              {formatStatus(principal.role)} /{' '}
              {formatStatus(principal.authentication_method)} /{' '}
              {formatStatus(principal.assurance_level)} assurance /{' '}
              {principal.human_session_active
                ? 'human session active'
                : 'device identity only'}
            </p>
            {!principal.human_session_active &&
              principal.device_type !== 'mirror' &&
              principal.authentication_method === 'trusted_device' && (
                <p>
                  Activating a user is an explicit temporary selection. It does
                  not claim biometric or voice identity proof.
                </p>
              )}
            <div className="ambient-quiet-actions">
              <button type="button" onClick={onRefresh}>
                Refresh
              </button>
              {!principal.human_session_active &&
                principal.device_type !== 'mirror' &&
                principal.authentication_method === 'trusted_device' && (
                  <button type="button" onClick={onActivateHumanSession}>
                    Activate selected user
                  </button>
                )}
              {principal.human_session_active &&
                principal.device_type !== 'mirror' &&
                principal.authentication_method === 'trusted_device' && (
                  <button type="button" onClick={onEndHumanSession}>
                    End human session
                  </button>
                )}
              <button type="button" onClick={onDisconnect}>
                Forget device token
              </button>
            </div>
          </section>

          {isOwner ? (
            <>
              <IdentityListSection title="Household Users">
                {users.map((user) => (
                  <article key={user.public_id}>
                    <div>
                      <h3>{user.display_name}</h3>
                      <p>
                        {formatStatus(user.role)} / {formatStatus(user.status)}
                      </p>
                    </div>
                    {user.status === 'active' && user.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => onDisableUser(user)}
                        disabled={identityState.isLoading}
                      >
                        Disable
                      </button>
                    )}
                  </article>
                ))}
              </IdentityListSection>

              <IdentityListSection title="Trusted Devices">
                {devices.map((device) => (
                  <article key={device.public_id}>
                    <div>
                      <h3>{device.display_name}</h3>
                      <p>
                        {formatStatus(device.device_type)} /{' '}
                        {formatStatus(device.trust_level)} /{' '}
                        {formatStatus(device.status)}
                      </p>
                    </div>
                    {device.status === 'active' &&
                      device.public_id !== principal.device_id && (
                        <button
                          type="button"
                          onClick={() => onRevokeDevice(device)}
                          disabled={identityState.isLoading}
                        >
                          Revoke
                        </button>
                      )}
                  </article>
                ))}
              </IdentityListSection>

              <IdentityListSection title="Pending Approvals">
                {pendingApprovals.length === 0 ? (
                  <p>No requests are waiting for review.</p>
                ) : (
                  pendingApprovals.map((approval) => (
                    <article key={approval.public_id}>
                      <div>
                        <h3>{formatStatus(approval.action)}</h3>
                        <p>
                          {formatStatus(approval.risk_level)} / expires{' '}
                          {formatUpdated(approval.expires_at)}
                        </p>
                      </div>
                    </article>
                  ))
                )}
              </IdentityListSection>

              <IdentityListSection title="Recent Audit Events">
                {auditEvents.map((event) => (
                  <article key={event.public_id}>
                    <div>
                      <h3>{formatStatus(event.event_type)}</h3>
                      <p>
                        {formatUpdated(event.timestamp)} /{' '}
                        {formatStatus(
                          event.result ?? event.authorization_decision ?? '',
                        )}
                      </p>
                    </div>
                  </article>
                ))}
              </IdentityListSection>
            </>
          ) : (
            <p className="ambient-empty-line">
              Household administration is available to owners only.
            </p>
          )}
        </div>
      )}

      {identityState.message && (
        <p className="ambient-success">{identityState.message}</p>
      )}
      {identityState.error && (
        <p className="ambient-warning">{identityState.error}</p>
      )}
    </div>
  );
}

function IdentityListSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="ambient-identity-section">
      <p className={labelClass}>{title}</p>
      <div className="ambient-identity-list">{children}</div>
    </section>
  );
}

interface FocusHeaderProps {
  eyebrow: string;
  onClose: () => void;
  title: string;
}

function FocusHeader({ eyebrow, onClose, title }: FocusHeaderProps) {
  return (
    <header className="ambient-focus-header">
      <div>
        <p className={labelClass}>{eyebrow}</p>
        <h1>{title}</h1>
      </div>
      <button type="button" onClick={onClose} className="ambient-close">
        Close
      </button>
    </header>
  );
}
