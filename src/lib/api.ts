import type {
  BookListItem,
  ChapterResponse,
  InterlinearResponse,
  LexiconEntry,
  SearchResponse,
  TtsConfigResponse,
} from './types';

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export async function fetchBooks(): Promise<BookListItem[]> {
  const data = await getJson<{ books: BookListItem[] }>('/api/books');
  return data.books;
}

export async function fetchChapter(bookId: string, chapter: number): Promise<ChapterResponse> {
  return getJson<ChapterResponse>(`/api/chapters/${encodeURIComponent(bookId)}/${chapter}`);
}

export async function searchBible(
  q: string,
  mode: 'fts' | 'hybrid' | 'semantic' = 'fts',
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q, mode });
  return getJson<SearchResponse>(`/api/search?${params.toString()}`);
}

export async function fetchInterlinear(bookId: string, chapter: number): Promise<InterlinearResponse> {
  return getJson<InterlinearResponse>(`/api/interlinear/${encodeURIComponent(bookId)}/${chapter}`);
}

export async function fetchTtsConfig(): Promise<TtsConfigResponse> {
  return getJson<TtsConfigResponse>('/api/tts/config');
}

export async function fetchLexicon(): Promise<{ version: number; description: string; entries: LexiconEntry[] }> {
  return getJson('/api/lexicon');
}

export async function saveLexiconEntry(payload: {
  source: string;
  spoken: string;
  lang: string;
  notes: string;
}): Promise<{ entry: LexiconEntry; lexicon: { entries: LexiconEntry[] } }> {
  return getJson('/api/lexicon', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function removeLexiconEntry(id: string): Promise<{ deleted: boolean; lexicon: { entries: LexiconEntry[] } }> {
  return getJson(`/api/lexicon/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
