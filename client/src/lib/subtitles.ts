export function srtToVtt(rawSrt: string): string {
  const withoutBom = rawSrt.replace(/^\uFEFF/, '');
  const normalized = withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) {
    return 'WEBVTT\n\n';
  }

  const convertedLines = normalized.split('\n').map((line) =>
    line.replace(
      /^(\d{2}:\d{2}:\d{2}),(\d{3})(\s*-->\s*)(\d{2}:\d{2}:\d{2}),(\d{3})(.*)$/,
      '$1.$2$3$4.$5$6',
    ),
  );

  return `WEBVTT\n\n${convertedLines.join('\n')}\n`;
}

export function normalizeVtt(rawVtt: string): string {
  const withoutBom = rawVtt.replace(/^\uFEFF/, '');
  const normalized = withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (/^WEBVTT\b/.test(normalized)) {
    return `${normalized}\n`;
  }
  return `WEBVTT\n\n${normalized}\n`;
}

export async function createSubtitleObjectUrl(
  file: File,
): Promise<{ url: string; label: string }> {
  const lowerName = file.name.toLowerCase();
  const text = await file.text();

  let vttContent: string;
  if (lowerName.endsWith('.srt')) {
    vttContent = srtToVtt(text);
  } else if (lowerName.endsWith('.vtt')) {
    vttContent = normalizeVtt(text);
  } else {
    throw new Error('Unsupported subtitle format. Choose a .vtt or .srt file.');
  }

  const blob = new Blob([vttContent], { type: 'text/vtt;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const label = file.name.replace(/\.(srt|vtt)$/i, '') || 'Subtitles';
  return { url, label };
}
