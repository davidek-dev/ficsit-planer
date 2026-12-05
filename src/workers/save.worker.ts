/// <reference lib="webworker" />
/**
 * Liest die .sav-Datei im Browser und baut den Snapshot. Die Datei verlässt das Gerät nicht,
 * hochgeladen wird nur der kompakte Snapshot.
 */
import { Parser } from '@etothepii/satisfactory-file-parser';
import { extractSnapshot } from '../save/extract';
import { extractMap } from '../save/geometry';

self.onmessage = async (e: MessageEvent<{ file: File; uploadedBy: string }>) => {
  const { file, uploadedBy } = e.data;
  try {
    const buf = await file.arrayBuffer();
    self.postMessage({ type: 'progress', value: 0.05, step: 'Spielstand gelesen' });
    const save = Parser.ParseSave(file.name.replace(/\.sav$/i, ''), buf, {
      throwErrors: false,
      onProgressCallback: (p: number) => self.postMessage({ type: 'progress', value: 0.05 + p * 0.85, step: 'Spielstand wird ausgewertet' }),
    });
    self.postMessage({ type: 'progress', value: 0.92, step: 'Fabriken werden zusammengefasst' });
    const snapshot = extractSnapshot(save, { fileName: file.name, uploadedBy });
    const map = extractMap(save);
    self.postMessage({ type: 'done', snapshot, map });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
