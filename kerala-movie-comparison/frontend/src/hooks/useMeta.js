import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

let cached = null;
let pending = null;

export function clearMetaCache() {
  cached = null;
  pending = null;
}

export function useMeta() {
  const [meta, setMeta] = useState(cached);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (cached) return undefined;
    if (!pending) {
      pending = api.meta().then((data) => {
        cached = data;
        return data;
      });
      pending.catch(() => {
        pending = null;
      });
    }
    let active = true;
    pending
      .then((data) => {
        if (active) setMeta(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError);
      });
    return () => {
      active = false;
    };
  }, []);

  return { meta, error, loading: !meta && !error };
}

export default useMeta;
