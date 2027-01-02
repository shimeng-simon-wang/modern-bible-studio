import type {
  BookListItem,
  CalvinChapterResponse,
  ChapterResponse,
  DramaticScriptResponse,
  InstitutesChapterDetail,
  InstitutesListResponse,
  InterlinearResponse,
  LexiconEntry,
  SearchResponse,
  TopicDetail,
  TopicsListResponse,
  TtsConfigResponse,
  ZhScript,
} from './types';

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let message = errText;
    try {
      const parsed = JSON.parse(errText);
      if (parsed && typeof parsed.error === 'string') message = parsed.error;
    } catch {
      // plain-text or HTML body
    }
    if (!message || /^\s*</.test(message)) message = `Request failed (${res.status})`;
    throw new Error(message);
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

export async function fetchDramaticScript(
  bookId: string,
  chapter: number,
  lang: 'zh' | 'zh-Hant' | 'en' = 'zh',
  script: ZhScript = 'cmncbs',
): Promise<DramaticScriptResponse> {
  const params = new URLSearchParams({ lang, script });
  return getJson<DramaticScriptResponse>(
    `/api/chapters/${encodeURIComponent(bookId)}/${chapter}/dramatic-script?${params.toString()}`,
  );
}

export async function searchBible(
  q: string,
  mode: 'fts' | 'hybrid' | 'semantic' | 'calvin' = 'fts',
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q, mode });
  return getJson<SearchResponse>(`/api/search?${params.toString()}`);
}

export async function fetchInterlinear(bookId: string, chapter: number): Promise<InterlinearResponse> {
  return getJson<InterlinearResponse>(`/api/interlinear/${encodeURIComponent(bookId)}/${chapter}`);
}

export async function fetchCalvinCommentary(
  bookId: string,
  chapter: number,
): Promise<CalvinChapterResponse> {
  return getJson<CalvinChapterResponse>(`/api/commentary/calvin/${encodeURIComponent(bookId)}/${chapter}`);
}

export async function fetchInstitutesList(): Promise<InstitutesListResponse> {
  return getJson<InstitutesListResponse>('/api/institutes');
}

export async function fetchInstitutesChapter(book: number, chapter: number): Promise<InstitutesChapterDetail> {
  return getJson<InstitutesChapterDetail>(`/api/institutes/${book}/${chapter}`);
}

export async function fetchTopics(): Promise<TopicsListResponse> {
  return getJson<TopicsListResponse>('/api/topics');
}

export async function fetchTopicDetail(slug: string): Promise<TopicDetail> {
  return getJson<TopicDetail>(`/api/topics/${encodeURIComponent(slug)}`);
}

export async function fetchTtsConfig(refresh = false): Promise<TtsConfigResponse> {
  return getJson<TtsConfigResponse>(refresh ? '/api/tts/config?refresh=1' : '/api/tts/config');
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
