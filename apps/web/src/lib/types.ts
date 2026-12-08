export type UUID = string;

export interface Company { id: UUID; name: string; slug: string; branding: Record<string, string>; website: string | null; phone: string | null; address: string | null }
export interface User { id: UUID; email: string; full_name: string }
export interface Session { user: User; company: Company; role: Role; companies: Company[] }
export type Role = "owner" | "admin" | "designer" | "viewer";

export interface Client { id: UUID; name: string; email: string | null; phone: string | null; address: string | null; notes: string | null; created_at: string }

export interface ProjectCard {
  id: UUID; name: string; client_name: string | null; category: string; status: string; location: string | null;
  thumbnail_file_id: UUID | null; current_revision: string | null; area_count: number; updated_at: string; created_at: string;
}
export interface Area { id: UUID; name: string; description: string | null; sort_order: number; created_at: string }
export interface ProjectDetail {
  id: UUID; name: string; client: Client | null; location: string | null; description: string | null; category: string;
  status: string; notes: string | null; created_at: string; updated_at: string; areas: Area[];
  members: { user_id: UUID; full_name: string; email: string; role: string }[]; counts: Record<string, number>;
}
export interface FileMeta { id: UUID; original_filename: string; content_type: string; size_bytes: number; kind: string; created_at: string }
export interface LinkedModel { model_id: UUID; model_revision_id: UUID; model_name: string; version_number: number; source: string }
export interface BlueprintRevision {
  id: UUID; blueprint_id: UUID; version_number: number; description: string | null; status: string; origin: string;
  parent_revision_id: UUID | null; author_id: UUID | null; author_name: string | null; page_count: number | null;
  preview_width: number | null; preview_height: number | null; processing: Record<string, string>; created_at: string;
  file: FileMeta; preview_file: FileMeta | null; linked_models: LinkedModel[];
}
export interface Blueprint {
  id: UUID; area_id: UUID; project_id: UUID; area_name: string; name: string; description: string | null; drawing_type: string; created_at: string; updated_at: string;
  revisions: BlueprintRevision[];
}
export interface ModelRevision {
  id: UUID; model_id: UUID; version_number: number; blueprint_revision_id: UUID | null; parent_revision_id: UUID | null;
  source: "sample" | "upload" | "floorplan_editor" | "reconstruction"; status: string; description: string | null;
  author_name: string | null; floorplan: FloorPlan | null; scene: SceneState; stats: { triangles?: number; bounds?: number[][]; bytes?: number; meshes?: number };
  created_at: string; file: FileMeta | null; blueprint_label: string | null;
}
export interface Model3D { id: UUID; area_id: UUID; name: string; description: string | null; created_at: string; revisions: ModelRevision[] }
export interface Material { id: UUID; key: string; name: string; category: string; params: MaterialParams; builtin: boolean }
export interface MaterialParams { base_color: string; roughness: number; metalness: number; pattern?: string; opacity?: number; transmission?: number; tile_size?: number; emissive?: string; emissive_strength?: number }

export interface CameraPreset { name: string; position: [number, number, number]; target: [number, number, number]; fov?: number }
/** A placed catalog item. position is plan metres (x, y); rotation is degrees about the vertical axis. */
export interface FurnitureItem { id: string; key: string; position: [number, number]; rotation: number; materials?: Record<string, string> }
export interface FurnitureCatalogItem { key: string; name: string; category: string; slots: Record<string, string>; dimensions: { w: number; d: number; h: number } }
export interface Render {
  id: UUID; model_revision_id: UUID; engine: "browser" | "blender"; status: "queued" | "running" | "done" | "failed" | "cancelled"; label: string | null;
  camera: { position?: number[]; target?: number[]; fov?: number }; width: number; height: number; settings: { samples?: number; quality?: string; resolution?: string };
  error: string | null; created_at: string; started_at: string | null; finished_at: string | null; file: FileMeta | null;
  author_name: string | null; model_name: string | null; version_number: number | null; area_name: string | null;
}
export interface SceneState {
  materials?: Record<string, string>; // element key ("floor--r_living", "wall--w_n", or "node:<mesh name>" for imported GLBs) -> material key
  lighting?: { preset?: string; sun_elevation?: number; sun_azimuth?: number; exposure?: number };
  cameras?: CameraPreset[];
  furniture?: FurnitureItem[];
}

export type Provenance = "sample" | "detected" | "inferred" | "manual";
export interface FloorPlan {
  version: 1; units: "m"; default_wall_height: number; default_wall_height_provenance: Provenance;
  walls: { id: string; start: [number, number]; end: [number, number]; thickness: number; height: number | null; provenance: Provenance; verified: boolean; confidence?: number | null }[];
  openings: { id: string; wall_id: string; type: "door" | "window" | "opening"; offset: number; width: number; height: number; sill_height: number; provenance: Provenance; verified: boolean; confidence?: number | null }[];
  rooms: { id: string; name: string; polygon: [number, number][]; ceiling_height: number | null; provenance: Provenance; verified: boolean }[];
  calibration?: { px_per_m: number; provenance: Provenance; method: string; image_width: number | null; image_height: number | null; blueprint_revision_id: string | null; preview_file_id: string | null } | null;
}

export interface Activity { id: UUID; project_id: UUID | null; action: string; entity_type: string; entity_id: UUID | null; summary: string; created_at: string; actor_name: string | null }
export interface DashboardData {
  stats: { total_projects: number; active_projects: number; pending_approvals: number; model_revisions: number };
  recent_projects: ProjectCard[];
  recent_models: { model_revision_id: UUID; version_number: number; source: string; created_at: string; model_id: UUID; model_name: string; area_name: string; project_id: UUID; project_name: string }[];
  pending_approvals: { type: string; project_id: UUID; project_name: string; label: string; revision_id?: UUID }[];
  recent_activity: Activity[];
}
export interface ProjectDocument { id: UUID; title: string; description: string | null; doc_type: string; area_id: UUID | null; created_at: string; file: FileMeta }

export interface PresentationComment { id: UUID; author_name: string; from_client: boolean; body: string; entity_type: string; entity_id: UUID | null; anchor: { position?: number[]; target?: number[] } | null; created_at: string }
export interface ClientDecision { decision: "approved" | "changes_requested"; name: string; note: string; at: string }
export interface PresentationContent { message?: string | null; model_revision_ids: UUID[]; render_ids: UUID[]; comparisons: { photo_document_id: UUID; render_id: UUID; title?: string | null }[] }
export interface Presentation {
  id: UUID; project_id: UUID; title: string; is_active: boolean; expired: boolean; permissions: { walkthrough?: boolean; comments?: boolean; decision?: boolean };
  content: PresentationContent; expires_at: string | null; created_at: string; view_count: number; last_viewed_at: string | null;
  comment_count: number; decision: ClientDecision | null; share_token: string | null;
}
export interface PublicRender { id: UUID; label: string | null; engine: string; width: number; height: number; url: string; model_name: string; version_number: number; area_name: string }
export interface PublicPresentation {
  title: string; message: string | null; permissions: { walkthrough: boolean; comments: boolean; decision: boolean };
  company: { name: string; website: string | null; phone: string | null; primary_color: string | null; accent_color: string | null; tagline: string | null; logo_url: string | null };
  project: { name: string; location: string | null };
  renders: PublicRender[];
  comparisons: { title: string | null; before: { title: string; url: string }; after: PublicRender }[];
  models: { id: UUID; name: string; area_name: string; version_number: number; source: string; file_url: string; floorplan: FloorPlan | null; scene: SceneState }[];
  materials: Material[]; furniture: FurnitureCatalogItem[]; comments: PresentationComment[]; decision: ClientDecision | null;
}
