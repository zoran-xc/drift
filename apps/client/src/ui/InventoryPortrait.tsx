import type { AvatarDNA } from '@drift/shared';

/** Compact portrait from the same character palette, without a second 3D scene. */
export function InventoryPortrait({ dna }: { dna: AvatarDNA }) {
  const { skinTone: skin, eyeColor } = dna.face;
  const { topColor, topAccent, bottomColor, shoeColor } = dna.outfit;
  return (
    <svg viewBox="0 0 94 158" className="inventory-portrait" aria-hidden="true">
      <ellipse cx="47" cy="148" rx="30" ry="6" fill="#0a1115" opacity=".51" />
      {dna.hair.style !== 'short_layered' && <path fill={dna.hair.color} d="M30 19Q49 2 64 21L68 56 54 65 28 60Z" />}
      <path fill={bottomColor} d="M30 93H64L62 134H51L47 112 43 134H30Z" />
      <path fill={shoeColor} d="M30 130h13v14H26v-6zm21 0h12l5 8v6H51z" />
      <path fill={skin} d="m21 74 9 5-3 28-8 2-4-6zm51 0-8 5 3 28 8 2 4-6z" />
      <path fill={topColor} d="M35 58H59L72 64 77 81 65 85 63 96H31L29 85 17 81 22 64Z" />
      <path fill="#0c1b20" opacity=".19" d="M31 87h32v9H31z" />
      <path fill={topAccent} d="M37 58h20l-5 10-5 7-5-7z" />
      <path fill={skin} d="M40 51h14v12H40zM32 22h30l3 15-4 16-14 5-12-5-5-15z" />
      <path fill={dna.hair.color} d="M29 37l1-17 9-9h17l11 9v20l-5-9-8-5-8 2-7-1-6 9z" />
      <path fill={eyeColor} d="M35 36h7v4h-7zm17 0h7v4h-7z" />
      <path fill="#85584c" d="M44 48h7l-3 2z" />
      {dna.hair.hat === 'straw_hat' && <path fill="#d5b17b" d="M33 11H60L65 22 77 24 74 28 20 28 17 24 28 22Z" />}
      {dna.hair.hat === 'captain_cap' && <path fill="#f1e7d6" d="M29 16l10-7h19l8 7-2 12H30z" />}
    </svg>
  );
}
