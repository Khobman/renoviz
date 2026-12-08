# Status (Dec 8, 2026)

Legend: **Done** = implemented and tested (API tests and/or the browser smoke test).
**Partial** = works but with stated limits. **Not started** = no code yet.

## Phase 1: foundation & MVP — Done
| Feature | Status | Notes |
|---|---|---|
| Company signup, login, logout, session | Done | Argon2 + JWT cookie |
| Multi-company data isolation | Done | tested: other company gets 404 on projects, files, revisions |
| Roles (owner/admin/designer/viewer) | Done | viewer write attempts → 403 (tested) |
| Dashboard: totals, active, pending approvals, recent projects (cards w/ thumbnail, client, category, revision, date, status), recent models, activity, quick create/upload | Done | |
| Projects: CRUD, client, location, description, category, status, notes, team, search/filter | Done | delete keeps stored files (orphan cleanup not built) |
| Renovation areas per project | Done | |
| Documents & existing-condition photos | Done | upload/list/download |
| Blueprint upload: PDF, PNG, JPG | Done | preview generated (PDF: page 1) |
| Blueprint upload: SVG | Done | shown natively, served sandboxed |
| Blueprint upload: DXF | Partial | stored, no preview yet |
| Blueprint upload: DWG | Not supported | rejected with a clear message (no reliable OSS reader) |
| Revisions: auto numbering, description, timestamp, author, status, parent | Done | |
| Restore / duplicate (never overwrite) | Done | tested |
| Compare revisions: side by side, overlay, swipe, difference highlight | Done | pixel-level, best with same page size |
| Settings: company profile, branding colours, team & roles, storage usage | Done | no logo upload, no email invites, no password change |

## Phase 2: 3D engine — mostly Done
| Feature | Status | Notes |
|---|---|---|
| 3D viewport (R3F) with orbit, fit, top view | Done | |
| GLB upload + validation, stored per model revision | Done | |
| Link model revision ↔ blueprint revision (both directions shown) | Done | sample models are refused (tested) |
| Labelled sample model (generated from a hand-written floor plan) | Done | always badged "Sample geometry (not from a blueprint)" |
| Scene hierarchy (walls/floors/ceilings/doors/windows/objects), select, hide | Done | |
| Basic editing: wall length/thickness/height, opening size/position, ceiling height → rebuilds GLB as new revision | Done | moving wall endpoints does not drag connected walls yet |
| Provenance + verified flags shown per element; uncertain dimensions shown dashed with “?” | Done | |
| Architectural mode (clay + edges + dimension labels) / Presentation mode (PBR) | Done | same geometry |
| Material library (25 materials, 11 categories) + per-element or per-type assignment | Done | procedural patterns, not photo textures |
| Lighting presets (daylight, golden hour, evening w/ interior lights), sun, exposure, shadows | Done | |
| Saved camera views | Done | stored in the revision's scene |
| First-person walkthrough: pointer lock, WASD, run, wall collision | Done | doors are passable; no stairs / multi-storey |
| Save as new revision (never overwrites), revision switcher | Done | |
| Viewport snapshot (PNG download) | Done | explicitly *not* a render |

## Not started
* Phase 3: blueprint → 3D reconstruction (OpenCV pipeline, correction UI on the 2D plan)
* Phase 4: furniture library, photo textures, Blender render worker, render history, before/after slider
* Phase 5: Claude assistant with tool calling
* Phase 6: client presentation links, comments, feedback
* Design alternatives UI (table exists), S3/Supabase storage backend, background job queue
