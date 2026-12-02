import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Filter state lives in the URL so links, refresh and the back button all work.
 */
export function useFilters(defaults = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultsKey = JSON.stringify(defaults);

  const filters = useMemo(() => {
    const base = JSON.parse(defaultsKey);
    const result = { ...base };
    for (const [key, value] of searchParams.entries()) result[key] = value;
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, defaultsKey]);

  const update = useCallback(
    (patch, { resetPage = true } = {}) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined || value === null || value === '' || value === 'all') next.delete(key);
            else next.set(key, String(value));
          }
          if (resetPage && !('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const reset = useCallback(() => setSearchParams({}, { replace: true }), [setSearchParams]);

  /** Query params sent to the API (page/pageSize included). */
  const queryParams = useMemo(() => {
    const { ...rest } = filters;
    return rest;
  }, [filters]);

  return { filters, update, reset, queryParams };
}

export default useFilters;
