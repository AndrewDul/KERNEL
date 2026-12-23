import type { Report } from './benchmark.js';

const KEY = 'kernel-3d-studio-wyniki';
/** Tyle ostatnich wyników pamięta przeglądarka. */
const LIMIT = 6;

export function loadReports(): Report[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? (saved as Report[]) : [];
  } catch {
    return [];
  }
}

export function saveReport(report: Report): void {
  try {
    const all = [...loadReports(), report].slice(-LIMIT);
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Bez miejsca w pamięci wynik zostaje tylko na ekranie i w pliku.
  }
}

const cell = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined ? 'brak' : value.toFixed(digits);

/** Tabela wyniku jako zwykły tekst, czytelna też po wklejeniu do wiadomości. */
export function describeReport({ device, image, rows, memory, notes }: Report): string {
  const lines = [
    `Profil: ${image.profile}, automat ${image.adaptive ? 'włączony' : 'wyłączony'}`,
    `Obraz świata ${image.world}, płótno ${image.canvas}, MSAA ${String(image.samples)}`,
    `Najniższy stopień automatu: ${String(image.lowestStep)}`,
    `Karta: ${device.renderer}`,
    `Tekstury: około ${String(memory.texturesMB)} MB`,
    '',
  ];
  for (const { name, frame, gpu, shaders } of rows) {
    lines.push(
      name,
      `  ${cell(frame?.fps, 0)} kl./s, mediana ${cell(frame?.median)} ms, ` +
        `P95 ${cell(frame?.p95)}, P99 ${cell(frame?.p99)}, najdłuższa ${cell(frame?.longest)}`,
      `  GPU ${cell(gpu?.median)} ms, ponad 33/50/100 ms: ${String(frame?.over33 ?? 0)}/` +
        `${String(frame?.over50 ?? 0)}/${String(frame?.over100 ?? 0)}, nowe shadery ${String(shaders)}`,
    );
  }
  return [...lines, '', ...notes].join('\n');
}

/** Różnice drugiego wyniku względem pierwszego, dla tych samych punktów pomiaru. */
export function compareReports(before: Report, after: Report): string {
  const lines = [
    `${before.date.slice(0, 16)} (${before.image.profile}) i ${after.date.slice(0, 16)} (${after.image.profile})`,
  ];
  for (const row of after.rows) {
    const old = before.rows.find(({ name }) => name === row.name);
    if (old === undefined) {
      continue;
    }
    lines.push(
      row.name,
      `  mediana ${cell(old.frame?.median)} → ${cell(row.frame?.median)} ms, ` +
        `P99 ${cell(old.frame?.p99)} → ${cell(row.frame?.p99)}, ` +
        `najdłuższa ${cell(old.frame?.longest)} → ${cell(row.frame?.longest)}, ` +
        `GPU ${cell(old.gpu?.median)} → ${cell(row.gpu?.median)}`,
    );
  }
  return lines.join('\n');
}

/** Wysyła raport na komputer, z którego telefon wczytał grę. Działa tylko w `npm run bench`. */
export async function sendReport(report: Report): Promise<string | undefined> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}pomiar`, {
      method: 'POST',
      body: JSON.stringify(report),
    });
    return response.ok ? await response.text() : undefined;
  } catch {
    return undefined;
  }
}

/** Zapisuje plik. Na telefonie otwiera systemowe udostępnianie, bo pobrany plik trudno znaleźć. */
export async function exportFile(name: string, content: Blob): Promise<void> {
  const file = new File([content], name, { type: content.type });
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  if (isTouch && 'canShare' in navigator && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 10_000);
}
