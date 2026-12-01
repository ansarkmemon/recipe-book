import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { createUpload, listUploads, retryUpload } from '../api/endpoints';
import type { Page, UploadView } from '../api/types';
import { recipeKeys, uploadKeys } from './keys';

export const UPLOAD_POLL_MS = 3000;

export const isActive = (u: UploadView) => u.status === 'pending' || u.status === 'processing';

function activeIds(data: InfiniteData<Page<UploadView>> | undefined): Set<string> {
  return new Set((data?.pages ?? []).flatMap((p) => p.items).filter(isActive).map((u) => u.id));
}

export function useUploads() {
  const qc = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: uploadKeys.list(),
    queryFn: ({ pageParam }) => listUploads({ cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (q) => (activeIds(q.state.data).size > 0 ? UPLOAD_POLL_MS : false),
  });

  // When an upload stops being active, its recipes now exist: refresh recipe lists.
  const prevActive = useRef<Set<string> | null>(null);
  useEffect(() => {
    const now = activeIds(query.data);
    const prev = prevActive.current;
    if (prev && [...prev].some((id) => !now.has(id))) {
      void qc.invalidateQueries({ queryKey: recipeKeys.lists() });
    }
    if (query.data) prevActive.current = now;
  }, [query.data, qc]);

  return query;
}

export function useHasActiveUploads(): boolean {
  const { data } = useUploads();
  return activeIds(data).size > 0;
}

export function useActiveUploadCount(): number {
  const { data } = useUploads();
  return activeIds(data).size;
}

export function useCreateUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (files: File[]) => createUpload(files),
    onSuccess: () => qc.invalidateQueries({ queryKey: uploadKeys.list() }),
  });
}

export function useRetryUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => retryUpload(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: uploadKeys.list() }),
  });
}
