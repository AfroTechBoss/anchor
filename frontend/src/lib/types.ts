export type Role = "super_admin" | "investigator" | "analyst" | "auditor";
export type Capability = "geolocation" | "microphone" | "camera" | "network_diagnostics";

export interface User { id: string; email: string; full_name: string | null; is_active: boolean; roles: Role[]; created_at: string }
export interface Investigation {
  id: string; reference: string; title: string; description: string | null; authorization_basis: string | null;
  operator_name: string | null; status: string; created_by: string; assigned_investigator_id: string | null;
  retention_deadline: string | null; created_at: string; activated_at: string | null; closed_at: string | null;
}
export interface Consent { capability: Capability; granted: boolean; consent_version: string; recorded_at: string; withdrawn_at: string | null }
export interface Session {
  id: string; investigation_id: string; participant_reference: string; status: string; location_interval_seconds: number;
  camera_interval_seconds: number | null; created_at: string; expires_at: string; started_at: string | null;
  last_activity_at: string | null; terminated_at: string | null; termination_reason: string | null;
  authorized_capabilities: Capability[]; consents: Consent[];
}
export interface SessionCreated extends Session { access_token: string; portal_path: string }
export interface LocationObs { id: string; session_id: string; latitude: number; longitude: number; accuracy: number; altitude: number | null; captured_at: string; received_at: string }
export interface Evidence {
  id: string; investigation_id: string; session_id: string | null; evidence_type: "audio" | "image" | "video" | "document";
  status: string; original_filename: string; mime_type: string; file_size: number; sha256_hash: string;
  duration_seconds: number | null; camera_facing: string | null; acquired_at: string; registered_at: string;
  acquired_by: string | null; last_verified_at: string | null; last_verification_ok: boolean | null;
}
export interface CustodyEvent { id: string; evidence_id: string; actor_id: string | null; actor_label: string; action: string; details: Record<string, unknown>; previous_event_id: string | null; occurred_at: string }
export interface VerifyResult { evidence_id: string; algorithm: string; reference_hash: string; computed_hash: string | null; integrity_verified: boolean; verified_at: string }
export interface Diagnostic { id: string; session_id: string; kind: string; endpoint: string; method: string | null; status_code: number | null; duration_ms: number | null; outcome: string; recorded_at: string }
export interface AuditEvent {
  id: string; actor_id: string | null; actor_type: string; actor_label: string | null; investigation_id: string | null;
  session_id: string | null; event_type: string; event_data: Record<string, unknown>; ip_address: string | null;
  request_id: string | null; created_at: string;
}
export interface Overview { total_investigations: number; active_investigations: number; active_sessions: number; evidence_records: number; integrity_failures: number; recent_activity: AuditEvent[] }
export interface PortalInfo {
  session_id: string; status: string; investigation_reference: string; investigation_title: string;
  investigation_purpose: string | null; operator_name: string | null; authorization_basis: string | null;
  requested_capabilities: Capability[]; location_interval_seconds: number; camera_interval_seconds: number | null;
  expires_at: string; consent_version: string; authorized_capabilities: Capability[]; max_audio_seconds: number; max_upload_mb: number;
}
export interface SessionStatus {
  session_id: string; status: string; authorized_capabilities: Capability[]; started_at: string | null;
  last_activity_at: string | null; expires_at: string; terminated: boolean; terminated_at: string | null;
  termination_reason: string | null; investigation_active: boolean;
}
export interface Assignment { user_id: string; email: string; full_name: string | null; assigned_at: string }
