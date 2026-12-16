# Auto-rig v3.0 (foundation)

`@animatic/autorig` currently provides three deterministic building blocks:

- `autoRigSvg(svg)`: converts named SVG `<g>` bone layers into a
  `CharacterDef`. Each layer uses `id`, `data-role`, `data-parent`,
  `data-length`, and `transform="translate(x y)"`. Translation values are
  document-space SVG pixels; generated bone offsets use Animatic's y-up
  coordinates. Each semantic role must occur once, and hierarchy references
  must resolve.
- `doctorRig(character)`: checks unique bone names, finite transforms,
  parent references, cycles, one root, and required humanoid role coverage.
  Issues include stable codes and a concrete fix.
- Character DNA helpers: validate, stably serialize, parse, and fingerprint a
  character plus personality, voice profile, and metadata. The FNV-1a value is
  a cache fingerprint, not a cryptographic signature.

## Current intake boundary

The importer does not yet segment arbitrary layered art, infer pivots from
contours, create character sheets, or accept flat raster characters. It uses
explicit role and parent metadata so the generated skeleton is explainable and
repeatable. Those capabilities remain v3.0 A2 work. Neural segmentation is
not required by the core and will remain an optional adapter if added.

## Example

```xml
<svg xmlns="http://www.w3.org/2000/svg">
  <g id="root" data-role="root" data-length="0" transform="translate(100 200)"/>
  <g id="torso" data-role="torso" data-parent="root" data-length="40" transform="translate(100 120)"/>
  <g id="head" data-role="head" data-parent="torso" data-length="24" transform="translate(100 80)"/>
</svg>
```

Use `doctorRig(result.character)` before animation. An incomplete character can
be inspected directly with the doctor; malformed SVG relationships are
rejected by `autoRigSvg` with `what`, `why`, and `fix` fields on
`AutoRigInputError`.
