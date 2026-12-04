import type {
  AgentApproval,
  AgentApprovalDecision,
  AgentEvent,
  AgentRun,
  AgentRunDetail,
  AgentStatus,
  AgentType,
  AgentTypeInfo,
  AssistantReply,
  ApprovalList,
  AuditEventList,
  CalendarSchedule,
  CalendarStatus,
  DailyContext,
  HealthStatus,
  IdentityPrincipal,
  IdentityUser,
  HumanSession,
  HumanSessionEnrollment,
  PersonalizationProfile,
  PersonalizationProfileUpdate,
  PresenceSettings,
  PresenceSnapshot,
  PresenceTransition,
  ProactiveSummary,
  Relationship,
  RelationshipList,
  SmartHomeActionResult,
  SmartHomeEntitiesResponse,
  SmartHomeEntity,
  SmartHomeStatus,
  SpotifyActionResult,
  SpotifyPlayback,
  SpotifyStatus,
  SharedContextItem,
  SharedContextList,
  SystemStatus,
  TrustedDevice,
  VoiceStatus,
  WakeEngineStatus,
  WeatherInfo,
} from './types';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000';

let trustedDeviceToken: string | null = null;
let humanSessionToken: string | null = null;

export function setTrustedDeviceToken(token: string | null): void {
  trustedDeviceToken = token?.trim() || null;
}

export function setHumanSessionToken(token: string | null): void {
  humanSessionToken = token?.trim() || null;
}

function requestHeaders(
  includeJson = false,
  includeHumanSession = true,
): HeadersInit {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (trustedDeviceToken) {
    headers.Authorization = `Bearer ${trustedDeviceToken}`;
  }
  if (includeHumanSession && humanSessionToken) {
    headers['X-Mirrage-Human-Session'] = humanSessionToken;
  }
  return headers;
}

async function fetchJson<T>(
  path: string,
  includeHumanSession = true,
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: requestHeaders(false, includeHumanSession),
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

async function postJson<T>(
  path: string,
  body: unknown,
  includeHumanSession = true,
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: requestHeaders(true, includeHumanSession),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

export type CoreSightStatus = {
  enabled: boolean;
  state: 'off' | 'starting' | 'ready' | 'unavailable';
  visible_faces: number | null;
  lighting: 'low' | 'usable' | null;
};

export function fetchCoreSight() {
  return fetchJson<CoreSightStatus>('/api/local-core/sight', false);
}

export type CoreMemoryProposal = {
  id: string;
  label: string;
  value: string;
  reason: string;
  previous_value?: string | null;
};

export function sendCoreTurn(
  message: string,
  conversationId: string,
  source: 'typed' | 'voice',
  voiceReceipt?: string,
) {
  return postJson<
    { display: string; spoken: string; proposal?: CoreMemoryProposal | null }[]
  >('/api/local-core/turn', {
    message,
    conversation_id: conversationId,
    source,
    voice_receipt: voiceReceipt,
  });
}

export function confirmCoreMemory(
  conversationId: string,
  proposalId: string,
  accept: boolean,
) {
  return postJson<{ saved: boolean }>('/api/local-core/memory/confirm', {
    conversation_id: conversationId,
    proposal_id: proposalId,
    accept,
  });
}

export function setCoreSight(enabled: boolean) {
  return postJson<CoreSightStatus>(
    '/api/local-core/sight/preference',
    { enabled },
    enabled,
  );
}

export function identifyCoreObject() {
  return postJson<{ label: string }>('/api/local-core/sight/look', {}, false);
}

export function recallCoreObject() {
  return fetchJson<{ label: string | null }>(
    '/api/local-core/sight/recent',
    false,
  );
}

export function localPasskeyStatus() {
  return postJson<{ registered: boolean }>(
    '/api/local-passkey/status',
    {},
    false,
  );
}

export async function registerLocalPasskey() {
  const { challenge_id, public_key } = await postJson<{
    challenge_id: string;
    public_key: PublicKeyCredentialCreationOptionsJSON;
  }>('/api/local-passkey/register/start', {});
  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(public_key),
  });
  if (!(credential instanceof PublicKeyCredential))
    throw new Error('No passkey returned.');
  return postJson<{ registered: boolean }>(
    '/api/local-passkey/register/finish',
    {
      challenge_id,
      credential: credential.toJSON(),
    },
  );
}

export async function unlockLocalPasskey() {
  const { challenge_id, public_key } = await postJson<{
    challenge_id: string;
    public_key: PublicKeyCredentialRequestOptionsJSON;
  }>('/api/local-passkey/unlock/start', {}, false);
  const credential = await navigator.credentials.get({
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(public_key),
  });
  if (!(credential instanceof PublicKeyCredential))
    throw new Error('Passkey not verified.');
  return postJson<HumanSessionEnrollment>(
    '/api/local-passkey/unlock/finish',
    {
      challenge_id,
      credential: credential.toJSON(),
    },
    false,
  );
}

export interface HouseholdProfile {
  user_id: string;
  display_name: string;
  role: string;
  enabled: boolean;
  facts: { key: string; value: string; updated_at: string }[];
}

export interface HouseholdOverview {
  profiles: HouseholdProfile[];
  activity: {
    actor_user_id: string;
    subject_user_id: string;
    action: string;
    key: string | null;
    created_at: string;
  }[];
}

let householdHandoff: Promise<{ token: string }> | undefined;
export function claimHouseholdHandoff():
  | Promise<{ token: string }>
  | undefined {
  if (householdHandoff) return householdHandoff;
  const match = window.location.hash.match(
    /^#household-start=([a-f0-9]{64})$/u,
  );
  if (!match) return;
  window.history.replaceState(
    null,
    '',
    window.location.pathname + window.location.search,
  );
  householdHandoff = postJson<{ token: string }>(
    '/api/local-household-bootstrap',
    { nonce: match[1] },
    false,
  );
  return householdHandoff;
}

export const getHouseholdProfile = () =>
  postJson<HouseholdProfile>('/api/local-household/profile', {});
export const setHouseholdMemoryConsent = (enabled: boolean) =>
  postJson<HouseholdProfile>('/api/local-household/consent', { enabled });
export const observeHouseholdTurn = (text: string) =>
  postJson<HouseholdProfile>('/api/local-household/observe', { text });
export const forgetHouseholdFact = (key: string) =>
  postJson<HouseholdProfile>('/api/local-household/forget', { key });
export const getHouseholdOverview = () =>
  postJson<HouseholdOverview>('/api/local-household/overview', {});

async function patchJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'PATCH',
    headers: requestHeaders(true),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

export function getSystemStatus(): Promise<SystemStatus> {
  return fetchJson<SystemStatus>('/api/system/status');
}

export function getAgentStatus(): Promise<AgentStatus> {
  return fetchJson<AgentStatus>('/api/agents/status');
}

export async function getAgentTypes(): Promise<AgentTypeInfo[]> {
  const response = await fetchJson<{ items: AgentTypeInfo[] }>(
    '/api/agents/types',
  );
  return response.items;
}

export async function getAgentRuns(): Promise<AgentRun[]> {
  const response = await fetchJson<{ items: AgentRun[]; count: number }>(
    '/api/agents/runs',
  );
  return response.items;
}

export function getAgentRun(runId: string): Promise<AgentRunDetail> {
  return fetchJson<AgentRunDetail>(
    `/api/agents/runs/${encodeURIComponent(runId)}`,
  );
}

export function createAgentRun(input: {
  agent_type: AgentType;
  goal: string;
}): Promise<AgentRunDetail> {
  return postJson<AgentRunDetail>('/api/agents/runs', input);
}

export function planAgentRun(runId: string): Promise<AgentRunDetail> {
  return postJson<AgentRunDetail>(
    `/api/agents/runs/${encodeURIComponent(runId)}/plan`,
    {},
  );
}

export function startAgentRun(runId: string): Promise<AgentRunDetail> {
  return postJson<AgentRunDetail>(
    `/api/agents/runs/${encodeURIComponent(runId)}/start`,
    {},
  );
}

export function pauseAgentRun(runId: string): Promise<AgentRunDetail> {
  return postJson<AgentRunDetail>(
    `/api/agents/runs/${encodeURIComponent(runId)}/pause`,
    {},
  );
}

export function resumeAgentRun(runId: string): Promise<AgentRunDetail> {
  return postJson<AgentRunDetail>(
    `/api/agents/runs/${encodeURIComponent(runId)}/resume`,
    {},
  );
}

export function cancelAgentRun(runId: string): Promise<AgentRunDetail> {
  return postJson<AgentRunDetail>(
    `/api/agents/runs/${encodeURIComponent(runId)}/cancel`,
    {},
  );
}

export async function getAgentEvents(runId: string): Promise<AgentEvent[]> {
  const response = await fetchJson<{ items: AgentEvent[]; count: number }>(
    `/api/agents/runs/${encodeURIComponent(runId)}/events`,
  );
  return response.items;
}

export async function getAgentApprovals(): Promise<AgentApproval[]> {
  const response = await fetchJson<{ items: AgentApproval[]; count: number }>(
    '/api/agents/approvals',
  );
  return response.items;
}

export function decideAgentApproval(
  approvalId: string,
  decision: 'approve' | 'deny',
  reason: string,
): Promise<AgentApprovalDecision> {
  return postJson<AgentApprovalDecision>(
    `/api/agents/approvals/${encodeURIComponent(approvalId)}/${decision}`,
    { reason },
  );
}

export function getVoiceStatus(): Promise<VoiceStatus> {
  return fetchJson<VoiceStatus>('/api/voice/status');
}

export function getPresenceStatus(): Promise<PresenceSnapshot> {
  return fetchJson<PresenceSnapshot>('/api/presence/status');
}

export function getPresenceSettings(): Promise<PresenceSettings> {
  return fetchJson<PresenceSettings>('/api/presence/settings');
}

export function getWakeEngineStatus(): Promise<WakeEngineStatus> {
  return fetchJson<WakeEngineStatus>('/api/wake-word/status');
}

export function getPresenceEventsUrl(): string {
  return `${API_BASE_URL}/api/presence/events`;
}

export function sendPresenceTransition(
  transition: PresenceTransition,
): Promise<PresenceSnapshot> {
  return postJson<PresenceSnapshot>('/api/presence/transition', transition);
}

export function sendWakeWordDetection(
  phrase: string,
  source = 'frontend_wake_listener',
): Promise<PresenceSnapshot> {
  return postJson<PresenceSnapshot>('/api/wake-word/detect', {
    phrase,
    source,
  });
}

export function getHealthStatus(): Promise<HealthStatus> {
  return fetchJson<HealthStatus>('/health');
}

export function getWeather(): Promise<WeatherInfo> {
  return fetchJson<WeatherInfo>('/api/info/weather');
}

export function getDailyContext(): Promise<DailyContext> {
  return fetchJson<DailyContext>('/api/context/daily');
}

export function getProactiveSummary(): Promise<ProactiveSummary> {
  return fetchJson<ProactiveSummary>('/api/proactive/summary');
}

export function getSmartHomeStatus(): Promise<SmartHomeStatus> {
  return fetchJson<SmartHomeStatus>('/api/smart-home/status');
}

export function getSmartHomeEntities(): Promise<SmartHomeEntitiesResponse> {
  return fetchJson<SmartHomeEntitiesResponse>('/api/smart-home/entities');
}

export function getSmartHomeSensors(): Promise<SmartHomeEntitiesResponse> {
  return fetchJson<SmartHomeEntitiesResponse>('/api/smart-home/sensors');
}

export function getSmartHomeEntity(entityId: string): Promise<SmartHomeEntity> {
  return fetchJson<SmartHomeEntity>(
    `/api/smart-home/entities/${encodeURIComponent(entityId)}`,
  );
}

export function runSmartHomeEntityAction(
  entityId: string,
  action: 'turn-on' | 'turn-off',
): Promise<SmartHomeActionResult> {
  return postJson<SmartHomeActionResult>(
    `/api/smart-home/entities/${encodeURIComponent(entityId)}/${action}`,
    {},
  );
}

export function setSmartHomeLightBrightness(
  entityId: string,
  brightnessPct: number,
): Promise<SmartHomeActionResult> {
  return postJson<SmartHomeActionResult>(
    `/api/smart-home/entities/${encodeURIComponent(entityId)}/brightness`,
    { brightness_pct: brightnessPct },
  );
}

export function activateSmartHomeScene(
  entityId: string,
): Promise<SmartHomeActionResult> {
  return postJson<SmartHomeActionResult>(
    `/api/smart-home/scenes/${encodeURIComponent(entityId)}/activate`,
    {},
  );
}

export function sendAssistantMessage(message: string): Promise<AssistantReply> {
  return postJson<AssistantReply>('/api/assistant/message', { message });
}

export function getCalendarStatus(): Promise<CalendarStatus> {
  return fetchJson<CalendarStatus>('/api/integrations/calendar/status');
}

export function getCalendarToday(): Promise<CalendarSchedule> {
  return fetchJson<CalendarSchedule>('/api/integrations/calendar/events/today');
}

export function getCalendarUpcoming(days = 7): Promise<CalendarSchedule> {
  return fetchJson<CalendarSchedule>(
    `/api/integrations/calendar/events/upcoming?days=${days}`,
  );
}

export function getCalendarLoginUrl(): string {
  return `${API_BASE_URL}/api/integrations/calendar/login`;
}

export function getSpotifyStatus(): Promise<SpotifyStatus> {
  return fetchJson<SpotifyStatus>('/api/integrations/spotify/status');
}

export function getSpotifyPlayback(): Promise<SpotifyPlayback> {
  return fetchJson<SpotifyPlayback>(
    '/api/integrations/spotify/player/currently-playing',
  );
}

export function getSpotifyLoginUrl(): string {
  return `${API_BASE_URL}/api/integrations/spotify/login`;
}

export function runSpotifyAction(
  action: 'play' | 'pause' | 'next' | 'previous',
): Promise<SpotifyActionResult> {
  return postJson<SpotifyActionResult>(
    `/api/integrations/spotify/player/${action}`,
    {},
  );
}

export function getIdentityMe(): Promise<IdentityPrincipal> {
  return fetchJson<IdentityPrincipal>('/api/identity/me');
}

export function getIdentityUsers(): Promise<IdentityUser[]> {
  return fetchJson<IdentityUser[]>('/api/identity/users');
}

export function getIdentityDevices(): Promise<TrustedDevice[]> {
  return fetchJson<TrustedDevice[]>('/api/identity/devices');
}

export function getApprovals(): Promise<ApprovalList> {
  return fetchJson<ApprovalList>('/api/approvals?status=pending');
}

export function getAuditEvents(): Promise<AuditEventList> {
  return fetchJson<AuditEventList>('/api/audit/events?limit=8');
}

export function disableIdentityUser(userId: string): Promise<IdentityUser> {
  return postJson<IdentityUser>(
    `/api/identity/users/${encodeURIComponent(userId)}/disable`,
    {},
  );
}

export function revokeTrustedDevice(deviceId: string): Promise<TrustedDevice> {
  return postJson<TrustedDevice>(
    `/api/identity/devices/${encodeURIComponent(deviceId)}/revoke`,
    {},
  );
}

export function createHumanSession(): Promise<HumanSessionEnrollment> {
  return postJson<HumanSessionEnrollment>('/api/sessions', {});
}

export function startMirrorUnlock(): Promise<{
  code: string;
  expires_in_seconds: number;
}> {
  return postJson('/api/sessions/mirror/start', {});
}

export function approveMirrorUnlock(
  code: string,
): Promise<{ approved: boolean }> {
  return postJson('/api/sessions/mirror/approve', { code });
}

export function claimMirrorUnlock(
  code: string,
): Promise<HumanSessionEnrollment> {
  return postJson('/api/sessions/mirror/claim', { code });
}

export function endHumanSession(): Promise<HumanSession> {
  return postJson<HumanSession>('/api/sessions/current/end', {});
}

export function getMyProfile(): Promise<PersonalizationProfile> {
  return fetchJson<PersonalizationProfile>('/api/profile/me');
}

export function updateMyProfile(
  update: PersonalizationProfileUpdate,
): Promise<PersonalizationProfile> {
  return patchJson<PersonalizationProfile>('/api/profile/me', update);
}

export function getProfileDirectory(): Promise<
  import('./types').VisibleProfile[]
> {
  return fetchJson<import('./types').VisibleProfile[]>(
    '/api/profiles/directory',
  );
}

export function getRelationships(): Promise<RelationshipList> {
  return fetchJson<RelationshipList>('/api/relationships');
}

export function createRelationship(
  targetUserId: string,
  relationshipType: string,
): Promise<Relationship> {
  return postJson<Relationship>('/api/relationships', {
    target_user_id: targetUserId,
    relationship_type: relationshipType,
  });
}

export function answerRelationship(
  relationshipId: string,
  action: 'accept' | 'reject' | 'archive',
): Promise<Relationship> {
  return postJson<Relationship>(
    `/api/relationships/${encodeURIComponent(relationshipId)}/${action}`,
    {},
  );
}

export function getSharedContext(): Promise<SharedContextList> {
  return fetchJson<SharedContextList>('/api/shared-context');
}

export function createSharedContext(input: {
  context_type: SharedContextItem['context_type'];
  title: string;
  value: string;
  visibility: SharedContextItem['visibility'];
}): Promise<SharedContextItem> {
  return postJson<SharedContextItem>('/api/shared-context', input);
}

export function shareContext(
  contextId: string,
  userId: string,
): Promise<SharedContextItem> {
  return postJson<SharedContextItem>(
    `/api/shared-context/${encodeURIComponent(contextId)}/share`,
    { user_id: userId },
  );
}

export function revokeContextShare(
  contextId: string,
  userId: string,
): Promise<SharedContextItem> {
  return postJson<SharedContextItem>(
    `/api/shared-context/${encodeURIComponent(contextId)}/revoke`,
    { user_id: userId },
  );
}

export function archiveSharedContext(
  contextId: string,
): Promise<SharedContextItem> {
  return postJson<SharedContextItem>(
    `/api/shared-context/${encodeURIComponent(contextId)}/archive`,
    {},
  );
}
