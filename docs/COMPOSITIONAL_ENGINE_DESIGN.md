# DuskFM: Long-Range Compositional Engine — Design Proposal

## Purpose

DuskFM should generate complete musical ideas, not merely plausible collections of loops. The target is a composer that can establish a memorable identity, develop that identity with intention, create contrast without losing coherence, and make the listener feel that the music is going somewhere.

This document describes the intended compositional system. It is a design and implementation roadmap, **not a claim that these capabilities are already implemented**. The current PR contains an initial motif-development, harmony, and voicing experiment; the broader architecture below remains future work.

## Musical goals

A successful generated piece should:

1. Establish one or more recognizable motifs early.
2. Reuse those motifs in ways that are perceptibly related but not mechanically repeated.
3. Make melody, bass, harmony, rhythm, and accompaniment behave as parts of one arrangement.
4. Create tension, momentum, contrast, climax, and release over meaningful spans of time.
5. Respect the chosen style, energy, mood, and other DuskFM controls without reducing every style to the same musical grammar.
6. Produce variety between seeds while remaining deterministic for a fixed seed and settings.
7. Remain musically convincing over repeated listening, not just pass local note-level heuristics.

The existing sound palette, instruments, synthesis, event format, playback pipeline, and user-facing controls should be preserved unless a change is demonstrably necessary. The main investment should be in compositional intelligence.

## Proposed architecture

Use a layered system with explicit musical responsibilities. Keep the layers separable enough to test and evolve independently.

### 1. Piece-level form and dramatic plan

Before generating detailed notes, create a compact plan for the whole piece:

- Choose a form appropriate to the style and intended duration: for example, intro → A → A' → B → A'' → outro, or a loop-oriented form with evolving layers.
- Assign each section a role: establish, repeat, answer, contrast, intensify, peak, release, or close.
- Define a tension and energy trajectory across sections rather than choosing each section independently.
- Decide where new material may appear and where existing material must return.
- Track harmonic destinations and important arrivals, including the final cadence or deliberately open ending.

Represent this as structured section metadata, not as ad hoc conditionals scattered through note generation. The plan should be inspectable and deterministic.

### 2. Motif and thematic identity

Generate a small amount of strong source material and treat it as the identity of the piece.

A motif should contain more than pitches: capture its interval contour, rhythm, phrase length, accent pattern, register, articulation, and harmonic context. Support multiple related motifs where useful, such as a primary theme and a short response.

Develop motifs through controlled operations:

- Transposition and diatonic sequencing.
- Inversion and retrograde, used selectively rather than mechanically.
- Rhythmic augmentation, diminution, displacement, and syncopation.
- Fragmentation: reuse a distinctive two- or three-note cell.
- Extension, truncation, and phrase recombination.
- Register transfer and orchestration changes.
- Harmonic reharmonization while preserving recognizable melodic identity.
- Call-and-response between instruments or registers.

Every transformation should have a musical purpose and constraints. Preserve enough identity for recognition, but vary enough dimensions to avoid copy-paste sections. Detect exact or near-duplicate sections and choose a different transformation or a contrasting phrase when needed.

### 3. Phrase grammar and melodic generation

Build phrases from a vocabulary of gestures rather than isolated random note choices. Useful gesture types include opening statements, rising sequences, falling answers, suspensions, pickups, turnarounds, held arrivals, and cadential figures.

Melodic decisions should account for:

- Chord tones, scale tones, and style-appropriate color tones.
- Strong-beat stability and intentional dissonance or passing motion on weaker subdivisions.
- Phrase-level contour and destination.
- Voice range, tessitura, breath-like spacing, and instrument idiom.
- Leap size, recovery after leaps, repetition, and avoidance of accidental stuck notes.
- Rhythmic continuity and variation across related phrases.

A phrase should have a beginning, development, and arrival. Avoid optimizing each note in isolation: candidate notes should be evaluated in the context of the whole phrase and its destination.

### 4. Harmony and harmonic rhythm

Harmony should support the dramatic plan and respond to the melody, not simply select a progression and decorate it.

Develop a harmonic planner that can reason about:

- Key, mode, tonic, predominant, dominant, and relative or borrowed areas.
- Chord function, inversions, extensions, suspensions, and voice-leading tendencies.
- Harmonic rhythm: when chords change, when they sustain, and how that pacing affects energy.
- Secondary dominants, modal mixture, pivots, and modulations where appropriate to the style.
- Tension and release, including cadences, deceptive arrivals, turnarounds, and intentionally unresolved endings.
- Melody/harmony compatibility, including deliberate non-chord tones and their resolutions.

Not every piece needs functional tonal harmony. The style model should allow modal, static, loop-based, ambiguous, or coloristic harmony when that is the right musical language.

### 5. Counterpoint and independent musical lines

Move beyond one melody over block chords. Add a counterpoint layer capable of creating a second line with its own shape and rhythmic identity.

The counterpoint planner should consider:

- Consonance and dissonance by metric position.
- Preparation and resolution of suspensions and other accented dissonances.
- Contrary, oblique, and parallel motion.
- Avoidance of unintended parallel perfect fifths and octaves in styles where that matters.
- Independent melodic contour and rhythmic complementarity.
- Register separation and instrument-specific playability.
- Interaction with bass and chord tones, not just the lead melody.

Counterpoint rules should be style-aware and weighted, not universal prohibitions. Some genres intentionally use parallel motion, drones, dense clusters, or unison doubling.

### 6. Bass, accompaniment, and orchestration

Treat each part as a role in the arrangement:

- Bass establishes pulse, roots, approach tones, and directional motion.
- Chords establish harmonic color and rhythmic support.
- Lead carries the primary theme or a deliberate variation.
- Secondary lines answer, reinforce, or create counter-motion.
- Percussion and rhythmic accompaniment articulate the section's groove and energy.

Parts should coordinate without all playing the same rhythm. Create orchestration changes across sections—register, density, articulation, octave, instrument entry/exit, and rhythmic activity—to make development audible while retaining the existing DuskFM sound palette.

### 7. Voice leading and arrangement-level continuity

Optimize voice leading across successive chords and across instrumental parts, not only within an individual chord voicing.

A cost function can combine semitone motion, common-tone retention, range, spacing, voice crossing, parallel motion, chord-function priorities, and instrument constraints. The weights should vary by style and role.

Track continuity across bar and section boundaries. Avoid abrupt register jumps, accidental doubling, crowded registers, and transitions that sound like unrelated clips stitched together.

### 8. Tension, energy, climax, and release

Give the piece a long-range arc. Tension can be shaped through several coordinated dimensions:

- Harmonic instability and delayed resolution.
- Melodic register, density, and phrase length.
- Rhythmic subdivision, syncopation, and activity.
- Bass movement and harmonic rhythm.
- Instrument entrances, exits, layering, and dynamics.
- Motif fragmentation and increasing/decreasing repetition.

Build toward one or more intentional peaks, then provide space and release. A climax should be perceptible in the arrangement, not just a louder random bar. The ending should feel earned: resolved, suspended, fading, or loop-ready according to the chosen form.

### 9. Style-aware musical grammar

Style should influence the actual compositional rules, not only tempo or sound selection. Define profiles that influence phrase grammar, harmonic vocabulary, rhythmic behavior, counterpoint tolerance, density, articulation, and section form.

Profiles should be parameterized and composable so neighboring styles can blend. Avoid a single tonal-pop solution being applied to every genre. Mood, energy, and twist should influence the plan and the transformations in coherent, explainable ways.

### 10. Determinism and controlled variation

All musical choices must flow from the seeded random source. A fixed seed and identical settings should produce identical plans and events.

Prefer explicit, purpose-specific random decisions or stable substreams so that adding one optional musical decision does not unexpectedly reshuffle unrelated choices such as tempo, kit, or form. This protects reproducibility and makes regression tests meaningful.

## Generation pipeline

A proposed high-level pipeline:

1. Read settings and initialize deterministic random streams.
2. Select a style grammar and create a piece-level form.
3. Define the tension/energy curve and section roles.
4. Establish key or harmonic centers and a harmonic destination plan.
5. Generate primary motif material and optional response material.
6. Develop section themes from those motifs using role-appropriate transformations.
7. Generate phrase-level melody with harmonic and contour constraints.
8. Generate bass, accompaniment, and counterpoint in response to the plan and lead.
9. Optimize voice leading, register, and orchestration across parts and boundaries.
10. Shape density, dynamics, and entrances/exits to realize the dramatic arc.
11. Validate musical and technical invariants, then emit the existing event representation.

The pipeline need not run as one monolithic pass. Iterative refinement is encouraged: for example, a harmonic plan may be adjusted to accommodate a strong motif, or a counterline may be regenerated when it conflicts with the lead.

## Evaluation and acceptance criteria

Musical quality cannot be established by a single unit test. Use several complementary forms of evaluation.

### Deterministic regression tests

- Same seed and settings produce identical section plans and event output.
- Different seeds produce meaningful variation.
- Existing event schema, timing, range, and playback assumptions remain valid.
- Existing tests continue to pass.

### Musical diagnostics

Collect measurable surveys across many seeds and representative style/energy settings:

- Repeated-note runs and excessive melodic repetition.
- Leap distribution and recovery after large leaps.
- Phrase contour and cadence/arrival behavior.
- Motif recurrence and transformation diversity.
- Exact and near-duplicate section rates.
- Chord-tone and non-chord-tone behavior by metric strength.
- Voice-leading motion, crossing, spacing, and register.
- Counterpoint consonance/resolution behavior where applicable.
- Section energy, density, and tension trajectories.

Metrics are diagnostic guardrails, not a substitute for listening. Thresholds should be calibrated against the existing engine and the intended style rather than chosen arbitrarily.

### Listening evaluation

Keep a reproducible seed/settings corpus and render representative examples. Compare changes against the current main-branch engine and listen for:

- A recognizable theme that returns in transformed form.
- Distinct sections with a coherent relationship.
- Melodic lines that move naturally rather than getting stuck or leaping randomly.
- Harmony that supports phrase direction and creates convincing arrivals.
- Bass, lead, accompaniment, and percussion that sound arranged together.
- A discernible large-scale arc and satisfying ending.
- Style identity that survives the added compositional sophistication.

A change should not be considered complete solely because unit tests pass.

## Implementation roadmap

The work should be delivered incrementally inside one coherent compositional-engine effort, with each stage validated before building on it.

1. **Stabilize the current motif experiment.** Address the reported regressions before extending it: preserve established phrase-continuity expectations, eliminate stuck-note behavior, avoid duplicate sections, preserve style variation, and keep low-energy kits appropriately quiet. The review on the current PR reports failures in these areas on commit `96240bd`; treat them as unresolved until rerun and verified.
2. **Separate planning from rendering.** Introduce explicit form/section plans and stable random substreams while preserving the current public interfaces and event output.
3. **Build motif representation and development.** Add phrase metadata and controlled transformations with duplicate detection and fallback material.
4. **Add phrase-level melodic scoring.** Use style-aware candidate pools, contour, metric strength, leap recovery, and phrase destinations.
5. **Strengthen harmony and cadential planning.** Add functional and non-functional options, harmonic rhythm, and melody-aware reharmonization.
6. **Add independent counterpoint.** Start with a constrained second line and expand to style-aware rules.
7. **Coordinate bass and accompaniment.** Make parts respond to motifs, harmony, and section roles.
8. **Add long-range tension and orchestration.** Realize section arcs through harmonic, rhythmic, density, register, and instrumentation decisions.
9. **Build corpus-based evaluation.** Automate seed surveys and preserve listening examples for regression comparison.

## Compatibility and scope boundaries

- Preserve existing instruments, synthesis, effects, playback, and user controls by default.
- Preserve seeded reproducibility and the established event contract.
- Keep new planning structures internal unless a user-facing feature genuinely needs them.
- Avoid expensive runtime optimization that does not materially improve audible results.
- Prefer explainable musical constraints and measurable evaluation over opaque complexity.
- Do not call the design complete until the failing regression reports are resolved and representative generated music has been listened to.

## Definition of success

DuskFM succeeds when a listener can recognize a musical idea returning in changed form, hear why the sections belong to the same piece, feel a deliberate build and release, and enjoy the result as music rather than as a demonstration of procedural note generation. The system should be capable of surprising the listener while still making its choices feel intentional.
