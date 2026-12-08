# Status (Dec 8, 2026, after Phase 6 first version)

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
| Material library (36 materials incl. fabrics, leather, ceramics, mirror, light emitters) + per-element or per-type assignment | Done | procedural patterns, not photo textures |
| Lighting presets (daylight, golden hour, evening w/ interior lights), sun, exposure, shadows | Done | |
| Saved camera views | Done | stored in the revision's scene |
| First-person walkthrough: pointer lock, WASD, run, wall collision | Done | doors are passable; no stairs / multi-storey |
| Save as new revision (never overwrites), revision switcher | Done | |
| Viewport snapshot (PNG download) | Done | explicitly *not* a render |

## Phase 3: blueprint reconstruction — first version Done
| Feature | Status | Notes |
|---|---|---|
| Wall detection (thickness-based, axis-aligned) | Done | tested on synthetic plans at 35–150 px/m incl. JPEG noise |
| Door / window / plain-opening detection | Partial | windows reliable on conventional symbols; a plain opening next to a door swing can be mislabelled as a door |
| Room detection from enclosed space | Done | room areas within 8% of truth before calibration |
| Scale inference (door width 0.85 m, else wall thickness 0.15 m) | Done | always flagged *estimated* until calibrated |
| Calibrate scale by clicking a known length | Done | rescales the whole plan |
| 2D correction editor over the blueprint: move walls (joined walls follow), drag wall ends with snapping, draw walls, add/move/resize doors & windows, edit rooms, re-detect rooms, verify, undo | Done | |
| Detected / inferred / manual / verified shown per element (colour, dashes, “?”) in 2D and 3D | Done | |
| Saved as model revision linked to the blueprint revision; corrections are child revisions | Done | |
| Diagonal or curved walls, multi-page sets, OCR of room names and printed dimensions | Not started | |
| SVG / DXF reconstruction | Not started | raster previews only (PDF, PNG, JPG) |
| Real-world scanned/CAD plans | Untested | only synthetic and simple drawn plans so far; expect manual correction on busy drawings |

## Phase 4: visualization — first version Done
| Feature | Status | Notes |
|---|---|---|
| Furniture & fixtures catalogue: 24 items in 10 categories (sofas, tables, chairs, beds, storage, kitchen, appliances, lighting, bathroom, decor) | Done | simple parametric shapes at real dimensions, not branded products or scanned models |
| Place, move (drag gizmo or exact X/Y), rotate, duplicate, delete furniture; per-part finishes from the material library | Done | saved in the revision's scene; walk mode collides with furniture |
| Ceilings shown automatically at eye level, cut away from above | Done | |
| Room camera views (eye level, one per room) + saved views with field of view | Done | |
| Quick preview: real-time capture at an exact resolution (720p to 4K, square, portrait), saved as a render of the revision | Done | |
| Photoreal render: Blender Cycles worker using the same GLB, materials, lighting preset and furniture | Done | CPU + OpenImageDenoise by default (draft 32, standard 96, final 256 samples); 1280×720 draft in 12–95 s on a 4-core CPU; the worker can run on any office or home PC |
| Render queue: queued/running/done/failed/cancelled, worker auth by token, stale-job requeue, cancel | Done | |
| Render history per revision (studio) and per project (gallery), each traceable to its model revision | Done | |
| Before/after slider: existing-condition photo vs render | Done | images are not auto-aligned |
| Photographic texture sets (scanned wood, stone, etc.) | Not started | procedural patterns in both engines; good enough for drafts, not for final client imagery |
| Materials in Blender match the browser closely but not exactly | Partial | same colours/roughness/pattern type; pattern detail differs |
| Lighting for imported (uploaded) GLBs without a floor plan | Partial | sun + sky only, no room lights |

## Phase 6: client presentations — first version Done
| Feature | Status | Notes |
|---|---|---|
| Share link per presentation (random 32-character token, only its SHA-256 stored) | Done | link shown once; kept in the creating browser for re-copying; "New link" replaces it |
| Choose content: renders, before/after pairs, 3D model revisions, message | Done | API rejects items from other projects or companies (tested) |
| Public client page (no account): company branding, renders gallery + lightbox, before/after slider, interactive 3D with room views and first-person walk | Done | `noindex`, `no-referrer`; sample models are labelled as samples to the client |
| Public files limited to what the presentation references | Done | any other file id → 404 (tested) |
| Client comments and designer replies | Done | client name only, no client accounts |
| Client approve / request changes, shown to the designer and in project activity | Done | |
| Turn link off / on, expiry date, view count and last viewed | Done | |
| Email notifications to the designer on client feedback | Not started | needs an email provider (small recurring cost) |
| Abuse protection on public comment endpoints | Done (basic) | length limits, 1,000 comments per presentation, rate limit 10 posts / 10 min per visitor and 60 / hour per presentation (in-process, per API instance) |
| Comments pinned to a 3D point or camera | Partial | API stores an anchor; UI doesn't create pinned comments yet |

## Not started
* Phase 5: Claude assistant with tool calling
* Design alternatives UI (table exists), S3/Supabase storage backend, background job queue
