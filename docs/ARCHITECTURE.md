# Architecture

## Principle: the model revision is the source of truth

```
Company ─┬─ Users (memberships with roles: owner / admin / designer / viewer)
         ├─ Clients
         └─ Projects ── Renovation areas ─┬─ Blueprints ── Blueprint revisions (immutable, v1, v2, …)
                                          │                        ▲ blueprint_revision_id
                                          └─ 3D models ─── Model revisions (immutable) ── Renders (planned)
                                                                   ▲ base_model_revision_id
                                                         Design alternatives (planned UI)
```

* **Blueprint revision**: original file (never modified) + derived WebP preview + metadata
  (status, author, description, parent revision, origin = upload | restore | duplicate).
  Restore and duplicate create a *new* revision pointing at the same stored object.
* **Model revision**: three layers
  1. `floorplan` (JSONB): structured architecture: walls, openings, rooms, in metres. Every element
     carries `provenance` (`sample | detected | inferred | manual`) and `verified`. This is what the
     Phase 3 vision pipeline will output and what the correction UI edits.
  2. GLB file (object storage): geometry derived from the floor plan (or uploaded). Used by Three.js
     now and Blender later.
  3. `scene` (JSONB): presentation state: material assignments per element, lighting, saved cameras.
  Saving in the studio always creates a child revision; the parent is never touched. Scene-only edits
  reuse the parent's GLB; geometry edits rebuild it from the floor plan.

## Services

| Path | What | Stack |
|---|---|---|
| `apps/web` | Contractor workspace + 3D Studio | Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, SWR, three.js + React Three Fiber + Drei |
| `services/api` | REST API, auth, tenancy, file ingest, geometry | FastAPI, SQLAlchemy 2, Alembic, PostgreSQL, Pillow, pypdfium2, trimesh, shapely |
| `services/api/app/services/geometry` | Floor plan schema, floor plan → GLB builder, sample plan | trimesh + earcut |
| `services/api/app/services/blueprints` | File sniffing, PDF/image preview | pypdfium2, Pillow |
| `services/api/app/services/vision` | Blueprint → floor plan reconstruction (`reconstruct.py`), plan → drawing renderer for test fixtures (`render_plan.py`) | OpenCV |
| `services/render-worker` | Photoreal renders: polls `/api/internal/render-jobs/claim` (X-Worker-Token), rebuilds the scene from GLB + scene JSON + material library, renders with Cycles, uploads PNG | Blender 5.3 as Python module (`bpy`), standard library only |

The Next.js server proxies `/api/*` to FastAPI (see `next.config.ts`), so the browser talks to a
single origin and the session cookie can be `httpOnly` + `SameSite=Lax` without CORS.

## Security & tenancy

* Passwords hashed with Argon2; sessions are signed JWTs in an httpOnly cookie (Bearer also accepted).
* Every tenant row has `company_id`. All lookups go through `get_owned()`, which returns 404 for rows
  in another company. Covered by `tests/test_phase1.py::test_tenant_isolation`.
* Roles gate writes (`require("designer")`, `require("admin")`).
* Uploaded files are type-sniffed by content, stored under `<company>/<kind>/<uuid>/name`, and served
  with `Content-Security-Policy: sandbox` + `nosniff` so an uploaded SVG cannot run script.
* Not yet: Postgres row-level security (defence in depth if Supabase client access is ever added),
  rate limiting, email verification, password reset.

## Materials

`app/services/materials.py` defines a built-in PBR library (glTF metallic-roughness parameters) used by
both the browser and, later, Blender. Patterns are generated procedurally in the browser on a canvas
from the material's `pattern` hint; generated GLBs carry metric UVs (1 UV = 1 m) so patterns keep
real-world scale. Photographic texture sets are a Phase 4 task.

## Performance notes

* Three.js is only loaded on `/studio/*` (dynamic import, no SSR).
* Generated GLBs are tiny (the sample apartment is 64 KB, 516 triangles).
* File responses are immutable and cacheable (`Cache-Control: immutable`), since objects never change.
* Planned: Draco/meshopt compression for uploaded GLBs, KTX2 textures, background job queue
  for previews/reconstruction/renders.

## Reconstruction pipeline (Phase 3)

`reconstruct.py` is classical computer vision, deliberately not a generative model:
binarise → opening sweep to find the wall stroke width → keep thick strokes → split into horizontal and
vertical runs → merge collinear runs, turning gaps into openings (window = glazing lines in the gap,
door = swing arc beside it) → snap ends into corners/T-junctions → flood-fill enclosed space for rooms →
infer scale. Output is the same FloorPlan JSON the editor and GLB builder use, with every element
`provenance: detected, verified: false` and `calibration.provenance: inferred`.
It runs synchronously (~0.2 s on a 2400 px preview); move it to the job queue when inputs get bigger.
The 2D editor (`apps/web/src/components/plan`) overlays the plan on the blueprint preview using
`calibration.px_per_m`.

## Client presentations (Phase 6)
`Presentation` rows hold the chosen content (`content` JSON: render ids, before/after pairs, model revision ids,
message), permissions (walkthrough, comments, decision), expiry and view stats. The share token is never stored:
only `sha256(token)`. Public routes live under `/api/public/p/{token}`; the file route serves a file only if
it belongs to one of the presentation's renders, photos, model revisions or the company logo. Client comments and
decisions are `Comment` rows with `author_user_id = NULL` and also write an `ActivityEvent` (no actor).
The client page is `apps/web/src/app/(public)/p/[token]`, outside the session gate.
