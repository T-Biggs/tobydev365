import sharp from 'sharp';
import { SITE } from '@/site.config';

export interface OgCardData {
  kicker: string;
  title: string;
  subtitle: string;
  footerLeft: string;
  accent?: 'cobalt' | 'vermilion' | 'teal';
}

const ACCENTS = {
  cobalt: '#1b4fd8',
  vermilion: '#d9481c',
  teal: '#0f766e',
} as const;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  let truncated = false;

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else if (lines.length < maxLines - 1) {
      if (current) lines.push(current);
      current = word;
    } else {
      truncated = true;
      break;
    }
  }

  if (current) {
    lines.push(current);
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1];
    if (last.length > maxCharsPerLine - 1) {
      last = last.slice(0, maxCharsPerLine - 1).trimEnd();
    }
    lines[lines.length - 1] = `${last.replace(/[.,;:\-–—]+$/, '')}…`;
  }

  return lines;
}

export async function renderOgPng(data: OgCardData): Promise<Uint8Array> {
  const accent = ACCENTS[data.accent ?? 'cobalt'];
  const titleSize = data.title.length > 52 ? 46 : data.title.length > 34 ? 52 : 60;
  const titleMaxChars = data.title.length > 52 ? 38 : data.title.length > 34 ? 32 : 28;
  const titleLineHeight = Math.round(titleSize * 1.18);

  const titleLines = wrapText(data.title, titleMaxChars, 3);
  const subtitleMaxLines = titleLines.length <= 2 ? 3 : 2;
  const subtitleLines = wrapText(data.subtitle, 74, subtitleMaxLines);

  const titleStartY = titleLines.length === 1 ? 248 : 228;
  const subtitleStartY = titleStartY + titleLines.length * titleLineHeight + 28;

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="96" y="${titleStartY + idx * titleLineHeight}" font-family="'Space Grotesk', 'DejaVu Sans', 'Liberation Sans', sans-serif" font-size="${titleSize}" font-weight="700" fill="#15171a" letter-spacing="-0.8">${escapeXml(line)}</text>`,
    )
    .join('\n    ');

  const subtitleSvg = subtitleLines
    .map(
      (line, idx) =>
        `<text x="96" y="${subtitleStartY + idx * 34}" font-family="'IBM Plex Sans', 'DejaVu Sans', 'Liberation Sans', sans-serif" font-size="24" font-weight="400" fill="#525866">${escapeXml(line)}</text>`,
    )
    .join('\n    ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
      <path d="M 28 0 L 0 0 0 28" fill="none" stroke="rgba(27,79,216,0.085)" stroke-width="1"/>
    </pattern>
  </defs>

  <!-- Warm drafting paper background -->
  <rect width="1200" height="630" fill="#f5f2e9"/>
  <rect width="1200" height="630" fill="url(#grid)"/>

  <!-- Hard architectural drop shadow -->
  <rect x="64" y="64" width="1088" height="518" fill="#15171a"/>

  <!-- Main drafting sheet plate -->
  <rect x="52" y="52" width="1088" height="518" fill="#fcfbf7" stroke="#15171a" stroke-width="2.5"/>

  <!-- Corner registration marks -->
  <text x="34" y="52" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="20" fill="#1b4fd8">+</text>
  <text x="1146" y="52" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="20" fill="#1b4fd8">+</text>
  <text x="34" y="586" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="20" fill="#1b4fd8">+</text>
  <text x="1146" y="586" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="20" fill="#1b4fd8">+</text>

  <!-- Top specification header strip -->
  <rect x="53.25" y="53.25" width="1085.5" height="64" fill="#f5f2e9"/>
  <line x1="52" y1="117" x2="1140" y2="117" stroke="#d6cfbe" stroke-width="1.5"/>

  <!-- Brand monogram box -->
  <rect x="96" y="69" width="34" height="34" fill="#fcfbf7" stroke="#15171a" stroke-width="1.5"/>
  <text x="105" y="93" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="18" font-weight="700" fill="#1b4fd8">T</text>
  <text x="117" y="93" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="18" font-weight="700" fill="#d9481c">.</text>
  <text x="144" y="92" font-family="'Space Grotesk', 'DejaVu Sans', sans-serif" font-size="20" font-weight="700" fill="#15171a">${escapeXml(SITE.name)}</text>

  <!-- Right kicker -->
  <text x="1096" y="91" text-anchor="end" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="16" font-weight="600" fill="${accent}" letter-spacing="1.4">● ${escapeXml(data.kicker.toUpperCase())}</text>

  <!-- Left accent bar -->
  <rect x="53.25" y="117" width="8" height="378" fill="${accent}"/>

  <!-- Title & subtitle -->
  ${titleSvg}
  ${subtitleSvg}

  <!-- Bottom specification strip -->
  <line x1="52" y1="495" x2="1140" y2="495" stroke="#d6cfbe" stroke-width="1.5"/>
  <rect x="53.25" y="496" width="1085.5" height="72.75" fill="#f5f2e9"/>
  <text x="96" y="540" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="16" font-weight="500" fill="#525866">${escapeXml(data.footerLeft)}</text>
  <text x="1096" y="540" text-anchor="end" font-family="'JetBrains Mono', 'DejaVu Sans Mono', monospace" font-size="15" font-weight="600" fill="#7c8290" letter-spacing="1.2">DYNAMICS 365 · .NET · AI AGENTS</text>
</svg>`;

  const buffer = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  return new Uint8Array(buffer);
}
