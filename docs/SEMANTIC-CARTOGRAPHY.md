# Semantic Cartography & Text Analysis (Provisional Exploration)

`[Status: Living design exploration reflecting Qing's 2027-01-02 direction in docs/OWNER-LOG.md. Preserves diversity via "yes, and" architecture: one append-only mathematical substrate feeding multiple independent, navigable, code-painted lenses.]`

## 1. Design Stance: Hold Diversity, Never Collapse to Consensus

Standard NLP clustering (k-means, rigid taxonomies, centroid summaries) averages human stories into a handful of generic buckets and discards outliers as noise. That works directly against [INTENT.md](../INTENT.md): defending each person's right to their own frame while showing both **resonance and difference** across the world.

Every analysis pipeline and visual lens built under this document obeys five principles:

1. **"Yes, and" over premature collapse.** Keep raw mathematical representations separate from visual lenses so multiple projections, facets, and navigable artworks coexist over the same sacred contributor data.
2. **Continuous geometry over hard boxes.** Treat meaning as a continuous landscape with soft multi-belonging, gradients, and neighborhoods rather than mutually exclusive categories.
3. **Outliers are first-class citizens.** High local-distance / low-density entries (measured via k-NN distance and Local Outlier Factor) are never dropped as noise. They are singular, un-averaged frames, rendered as solitary islets, lighthouses, or open-water landmarks.
4. **Separate meaning from language.** Multilingual embeddings exhibit subtle anisotropy and language clustering. Measure language leakage explicitly and normalize when language dominates proximity.
5. **Code paints the cartography; Nano Banana paints the charms.** Procedural terrain, coastlines, pigment diffusion, brushwork textures, and smooth transitions live in code (zero spatial drift, infinite zoom, zero per-update image spend, live mathematical honesty). Contributors' endorsed gouache sprites sit natively inside that code-painted world.

---

## 2. Two-Layer Architecture: Substrate vs. Lenses

```mermaid
flowchart LR
  subgraph Raw["Sacred Source Data"]
    Pub["public_entries (verbatim text, translations, photo, sprite, CardPalette, place, time)"]
  end

  subgraph Substrate["Layer 1: Append-Only Semantic Substrate (Python Worker -> interpretations + R2)"]
    Embed["Multimodal & Faceted Embeddings (gemini-embedding-2, MRL)"]
    GeoMath["Cosine Geometry, Language-Bias Check, Mutual k-NN, LOF Outliers"]
    Cross["Cross-Plane Vectors (memory <-> wish_2027 <-> ideal) & Optimal Transport"]
    Proj["Multiple Projections (PaCMAP, PHATE, densMAP) + KDE Elevation + c-TF-IDF"]
  end

  subgraph Lenses["Layer 2: Independent Navigable Lenses (Code-Painted Canvas / WebGL)"]
    L1["Illustrated Semantic Archipelago ('Map of the Community')"]
    L2["Three-Plane Drift & Geography <-> Meaning Morph"]
    L3["Your Perspective Lens (Ego-Centric Polar Atlas)"]
    L4["Faceted Re-Sorting (Subject / Sensory Atmosphere / Scale & Frame)"]
  end

  Pub --> Embed --> GeoMath --> Proj
  Embed --> Cross --> Proj
  Proj -->|"Static atlas/v1/embeddings.json on Cloudflare R2 ($0 DB reads)"| Lenses
```

Everything computes asynchronously in `scripts/worker/` (Python) over approved `public_entries`, writes versioned artifacts to `interpretations`, and publishes static JSON (`atlas/v1/embeddings.json` plus optional editioned snapshots) to Cloudflare R2. Browsing incurs zero Firestore reads and zero live LLM calls.

---

## 3. Scientific & Mathematical Pipeline

### 3.1 Representation Layer (What We Embed)

1. **Unified Multimodal Baseline (`gemini-embedding-2`):**
   - Embed each entry's `originalText` (plus approved photo when present) onto the unit hypersphere $S^{d-1}$ using cosine distance.
   - Use **Matryoshka Representation Learning (MRL)**: retain full high-dimensional vectors (e.g. 3072D) in the worker archive and ship compact 256D/512D slices to the browser for instant client-side ego-centric distance math.
2. **Language-Confound Audit & Debiasing:**
   - Measure **Adjusted Mutual Information (AMI)** and Silhouette score between neighborhood clusters and `originalLanguage`.
   - If language drives proximity more than meaning, compare native-language embeddings against canonical-English embeddings and apply **per-language mean-centering / whitening (All-but-the-Top)** on $S^{d-1}$ before re-normalizing.
3. **Multi-View Faceted Embeddings (Additive):**
   - One flat vector conflates *topic*, *sensory texture*, *sociality*, and *scale*.
   - Compute parallel instruction-conditioned (or structured facet) embeddings over the same entries for independent lenses:
     - **Subject & Motif** (what is present)
     - **Sensory Atmosphere** (light, weather, sound, smell, pace)
     - **Frame & Scale** (everyday mundane ritual vs. sweeping vision; solitary vs. relational; grounded vs. aspirational)

### 3.2 Geometry, Discovery & Naming (Staged by Corpus Size $N$)

| Corpus Scale | Valid Methods | What It Unlocks |
| --- | --- | --- |
| **Seed ($N = 10$ to $50$)** | Exact cosine similarity, **Mutual k-NN** resonance graph, **Local Outlier Factor (LOF)**, ego-centric polar projection, per-person `ideal - memory` distance | Works honestly without fake clusters; surfaces deep long-distance resonance and solitary frames immediately |
| **Growing ($N = 50$ to $500$)** | **PaCMAP**, **PHATE**, and **densMAP** 2D projections; **Procrustes alignment** across runs; **HDBSCAN** soft membership (`all_points_membership_vectors`); **c-TF-IDF** verbatim-word region whispers; **Mantel test** (semantic vs. geographic/temporal distance) | Full navigable semantic archipelago, honest density contours, verbatim cartographic landmarks, statistical tests of meaning vs. geography |
| **Large ($N = 500+$)** | **Parametric UMAP** / Nyström out-of-sample placement; **k-Sparse Autoencoders (k-SAE)** or **NMF** interpretable sparse motifs; **Optimal Transport (Wasserstein)** & **CKA** across planes, countries, and decades | Compositional search without hard boxes, live continent-stable placement for incoming entries, empirical cross-plane comparisons |

Key mathematical guardrails:
- **Hubness suppression:** High-dimensional spaces create "hub" entries (generic text close to everything). Requiring **Mutual k-NN** ($A \in N_k(B)$ and $B \in N_k(A)$) keeps resonance edges genuine.
- **No synthetic theme-box naming:** Prefer `c-TF-IDF` verbatim contributor vocabulary (validated by contrastive separation against the rest of the corpus) over generic LLM category labels.
- **Cross-plane vector field:** Because each contributor links `memory`, `wish_2027`, and `ideal` via `publicGroupId`, we compute per-person displacement vectors $\vec{v}_i = e_{\text{ideal}, i} - e_{\text{memory}, i}$ and cross-plane alignment across all three planes in one shared space. Short vectors trace *anchored / returning* meaning; long vectors trace *reaching / becoming*.

---

## 4. Navigable Code-Painted Cartography

Inspired by allegorical and community cartography (*Carte de Tendre*, *Map of Reddit*, *Every Noise at Once*, mid-century pictorial atlases by Miroslav Šašek and Charley Harper, and zoomable *Wimmelbilder*), the semantic space is painted directly in code in Qing's 1970s modernist opaque matte gouache aesthetic (cool neutral-white paper `#F4F6F7` or night-atlas `#060D19`, zero sepia).

### 4.1 Terrain-from-Embedding Pipeline (In Code)

1. **2D Kernel Density Estimation (KDE) Elevation Field:**
   - Evaluate a continuous density surface $z(x, y)$ over the chosen 2D projection (`PaCMAP`, `PHATE`, or `densMAP`).
   - Guarantee a minimum elevation floor around isolated high-LOF entries so singular frames form crisp **solitary islets** rather than sinking below sea level.
2. **Organic Coastlines & Elevation Bands:**
   - Extract nested iso-contours via Marching Squares (`d3-contour`).
   - Apply subtle, deterministically seeded multi-octave **Simplex / Perlin domain warping** along coastlines so contours feel hand-carved while preserving exact entry inclusion and topology.
3. **OKLab Pigment Diffusion:**
   - Interpolate nearby contributors' deterministic `CardPalette` pigments in **OKLab** (avoiding muddy sRGB midpoints) across each land region so territories naturally inherit the real colors of the stories living there.
4. **Painterly Matte Gouache Rendering (Canvas 2D / WebGL):**
   - Subtle procedural cotton paper-tooth grain over cool neutral-white ground.
   - Multi-pass offset translucent contour washes (flat-bristle layered pigment planes) with gentle pigment pooling along shorelines and dry-brush alpha edges.
   - Cartographic linework: bathymetry ripples around islands, delicate Mutual k-NN resonance currents, optional cross-plane drift arcs, and quiet serif verbatim region whispers.
5. **Semantic Zoom (*Wimmelbild* Reveal):**
   - **Far zoom:** Continents, OKLab pigment territories, outlier islets, and quiet verbatim place names.
   - **Mid zoom:** Individual contributor gouache sprites emerge across the hills and shores, with optional resonance threads or drift arrows.
   - **Close zoom:** Crisp sprite inspection; tapping any sprite opens its keepsake reading sheet or pivots straight into **Your Perspective Lens** centered on that entry.

### 4.2 Editioned Cartography (Stability as the Community Grows)

Re-running non-linear manifold projections from scratch moves continents whenever new entries arrive. To keep the world recognizable:
- **Between surveys:** Project newly approved entries smoothly into the active coordinate system via **out-of-sample placement** (weighted k-NN barycentric coordinates, Nyström approximation, or Parametric UMAP).
- **Survey Editions:** At corpus milestones (e.g. *First Survey: 50 Voices*, *Second Survey: 250 Voices*, *Hackathon Survey*), run a full re-projection aligned to the previous edition via **Procrustes alignment** (preserving north/orientation) and archive each Edition as a browsable snapshot of how the collective map evolved.

---

## 5. Planned Static Artifact Contract (`atlas/v1/embeddings.json`)

Additive, versioned JSON published to Cloudflare R2 alongside `atlas/v1/snapshot.json` (zero changes required to existing public pins):

```ts
interface SemanticAtlasArtifact {
  schemaVersion: "v1";
  editionId: string;                     // e.g. "survey-2027-01-05"
  generatedAt: string;                   // ISO timestamp
  embeddingModel: string;                // e.g. "gemini-embedding-2"
  languageBiasCheck: {
    amiByLanguage: number;
    debiasingApplied: "none" | "per_language_centering";
  };

  // Multiple projections kept side by side ("yes, and")
  projections: Record<
    "pacmap_joint" | "phate_joint" | "densmap_joint" | "sensory_facet" | "scale_facet",
    {
      points: Record<string, [number, number]>; // publicEntryId -> normalized [x, y]
      contours: Array<{ level: number; polygons: number[][][] }>;
      landmarks: Array<{
        id: string;
        x: number;
        y: number;
        verbatimTerms: string[];         // c-TF-IDF contributor words
        isSingularIslet: boolean;
      }>;
    }
  >;

  // Per-entry mathematical metadata (keyed by publicEntryId)
  entries: Record<
    string,
    {
      vecCompact: number[];              // MRL-truncated normalized vector (e.g. 64D or 128D quantized) for instant client-side Ego-Centric Lens
      outlierScore: number;              // LOF / normalized k-NN isolation (0..1)
      softMemberships: Array<{ regionId: string; weight: number }>;
      mutualResonanceIds: string[];      // Top Mutual k-NN peers
      nearNeighborContrastIds: string[]; // Geographically close, semantically distant peers
    }
  >;

  // Cross-plane personal arcs (keyed by publicGroupId, never exposing ownerUid)
  personArcs: Array<{
    publicGroupId: string;
    memoryIds: string[];
    wish2027Id: string | null;
    idealId: string | null;
    memoryToIdealCosine: number | null;
  }>;
}
```

---

## 6. Open Exploration Questions (Intentionally Kept Open)

- **Plane-specific visual worlds:** Should all three planes share one archipelago aesthetic, or adopt distinct code-painted metaphors (e.g. coastal terrain for Memories, sunlit valleys for Ideal Life, illustrated star chart for 2027 Intentions) while sharing exact coordinates?
- **Zoom density & mobile ergonomics:** How many sprites should appear simultaneously on phone screens before gentle density thinning / rotation kicks in (paralleling the geographic globe's calm rotation rule)?
- **Multimodal weighting:** When a memory includes both story and photograph, what blend of text vs. image embedding best preserves the contributor's subjective frame rather than surface photo similarity?
